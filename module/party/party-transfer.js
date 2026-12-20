/* global game, ui, foundry, ChatMessage */
import { transferItem, GEAR_TYPES } from '../sheet/inventory-actions.js'
import { promptItemQuantity } from '../sheet/quantity-dialog.js'
import { validateTake, carryBanked, mergeTarget, formatCoins, DENOM_ORDER, partyWrites } from './party-rules.js'

/**
 * Moving gear and coins into and out of a party. Only GMs write to a party, so a player's move is
 * sent to the active GM, who checks it and carries it out. Every move posts a chat card, and
 * consecutive moves of the same kind by the same user for the same party share one card.
 */

const SOCKET = 'system.dolmenwood'
const esc = value => foundry.utils.escapeHTML(String(value ?? ''))

/** Send a move to the active GM, or carry it out here when this user is the GM. */
function dispatch(action, payload, perform) {
	if (game.user.isGM) return partyWrites(() => perform({ user: game.user, ...payload }))
	if (!game.users.activeGM) {
		ui.notifications.warn('DOLMEN.Party.NoGM', { localize: true })
		return null
	}
	const { party, other, ...rest } = payload
	game.socket.emit(SOCKET, { action, ...rest, partyUuid: party.uuid, otherUuid: other.uuid })
	return null
}

/**
 * Ask to move gear between a party and another actor: how many of a stack, then the GM moves it.
 * @param {object} args
 * @param {Actor} args.party - The party
 * @param {Actor} args.other - The actor on the other side
 * @param {Item} args.item - The item being moved (on the party for a take, on `other` for a deposit)
 * @param {'take'|'deposit'} args.direction
 * @param {{equipped?: boolean, containerId?: string}} [args.placement] - Where it goes on the receiving sheet
 */
export async function requestPartyItemMove({ party, other, item, direction, placement = {} }) {
	if (!GEAR_TYPES.includes(item.type)) {
		ui.notifications.warn('DOLMEN.Party.NotGear', { localize: true })
		return
	}
	if (direction === 'take' && !game.user.isGM && !party.system.playersMayTake) {
		ui.notifications.warn('DOLMEN.Party.TakeDisabled', { localize: true })
		return
	}
	const available = item.system.quantity || 1
	const quantity = available > 1 ? await promptItemQuantity(item, available) : 1
	if (!quantity) return
	await dispatch('partyItemMove', { party, other, itemId: item.id, direction, quantity, placement }, performItemMove)
}

/**
 * Ask to move coins between a party and another actor.
 * @param {object} args
 * @param {Actor} args.party
 * @param {Actor} args.other
 * @param {object} args.coins - {copper, silver, gold, pellucidium}
 * @param {'take'|'deposit'} args.direction
 */
export async function requestPartyCoinMove({ party, other, coins, direction }) {
	await dispatch('partyCoinMove', { party, other, coins, direction }, performCoinMove)
}

/** Tell the requesting user why their move was refused (or warn locally for the GM's own). */
function refuse(user, key) {
	if (user.isSelf) ui.notifications.warn(key, { localize: true })
	else game.socket.emit(SOCKET, { action: 'partyRefused', key }, { recipients: [user.id] })
	return key
}

/**
 * Carry out a gear move (GM only). Everything is re-read now, so a move that raced another one is
 * refused rather than duplicating or losing gear.
 * @returns {Promise<string|null>} The refusal key, or null when it moved
 */
export async function performItemMove({ user, party, other, itemId, direction, quantity, placement = {} }) {
	if (!game.user.isGM || !party || !other || party.type !== 'Party') return null
	const source = direction === 'take' ? party : other
	const target = direction === 'take' ? other : party
	const item = source.items.get(itemId)
	if (!item || !GEAR_TYPES.includes(item.type)) return refuse(user, 'DOLMEN.Party.NotEnough')
	const available = item.system.quantity || 1
	const owns = other.testUserPermission(user, 'OWNER')
	const key = direction === 'take'
		? validateTake({ playersMayTake: party.system.playersMayTake, isGM: user.isGM, ownsTarget: owns, available, requested: quantity })
		: (!owns ? 'DOLMEN.Party.NotYourActor' : !(quantity > 0) || quantity > available ? 'DOLMEN.Party.NotEnough' : null)
	if (key) return refuse(user, key)

	const what = `${quantity > 1 ? `${quantity}× ` : ''}${item.name}`
	const moved = await transferItem(source, target, item, { quantity, ...(direction === 'take' ? placement : {}) })
	if (!moved) return null
	await postMoveCard({ kind: direction, user, party, other, what })
	return null
}

/**
 * Carry out a coin move (GM only). Banked treasure value travels with the coins.
 * @returns {Promise<string|null>} The refusal key, or null when it moved
 */
export async function performCoinMove({ user, party, other, coins, direction }) {
	if (!game.user.isGM || !party || !other || party.type !== 'Party' || !other.system.coins) return null
	const source = direction === 'take' ? party : other
	const target = direction === 'take' ? other : party
	const moved = {}
	for (const { key } of DENOM_ORDER) moved[key] = Math.max(0, Math.floor(Number(coins?.[key]) || 0))
	const any = DENOM_ORDER.some(({ key }) => moved[key] > 0)
	const enough = any && DENOM_ORDER.every(({ key }) => moved[key] <= (source.system.coins[key] || 0))
	const owns = other.testUserPermission(user, 'OWNER')
	// coins are checked as a whole: there are enough (1 of 1) or not (1 of 0)
	const key = direction === 'take'
		? validateTake({ playersMayTake: party.system.playersMayTake, isGM: user.isGM, ownsTarget: owns, available: enough ? 1 : 0, requested: 1 })
		: (!owns ? 'DOLMEN.Party.NotYourActor' : !enough ? 'DOLMEN.Party.NotEnough' : null)
	if (key) return refuse(user, key)

	const banked = carryBanked({ sourceCoins: source.system.coins, sourceBanked: source.system.bankedGold ?? 0, moved })
	const sourceUpdate = {}
	const targetUpdate = {}
	for (const { key: k } of DENOM_ORDER) {
		if (!moved[k]) continue
		sourceUpdate[`system.coins.${k}`] = source.system.coins[k] - moved[k]
		targetUpdate[`system.coins.${k}`] = (target.system.coins[k] || 0) + moved[k]
	}
	// only adventurers and parties keep a banked figure: banked value moved onto anything else is dropped
	if ('bankedGold' in source.system) sourceUpdate['system.bankedGold'] = Math.max(0, (source.system.bankedGold || 0) - banked)
	if ('bankedGold' in target.system) targetUpdate['system.bankedGold'] = (target.system.bankedGold || 0) + banked
	await source.update(sourceUpdate)
	await target.update(targetUpdate)
	await postMoveCard({ kind: direction, user, party, other, what: formatCoins(moved) })
	return null
}

/**
 * Post a move line, or add it to the newest chat message when that is a card of the same kind,
 * user and party.
 * @param {object} args
 * @param {'take'|'deposit'} args.kind
 * @param {User} args.user - Who moved it
 * @param {Actor} args.party
 * @param {Actor} args.other - The actor it went onto (take) or came from (deposit)
 * @param {string} args.what - "2× Rope" or "5 gp"
 */
export async function postMoveCard({ kind, user, party, other, what }) {
	const lineKey = kind === 'take' ? 'DOLMEN.Party.CardTook' : 'DOLMEN.Party.CardAdded'
	const line = game.i18n.format(lineKey, { user: esc(user.name), what: esc(what), actor: esc(other.name) })
	const last = game.messages.contents.at(-1)
	if (mergeTarget(last, { kind, userId: user.id, partyId: party.id })) {
		const lines = [...(last.flags.dolmenwood.partyMove.lines ?? []), line]
		await last.update({ content: moveCardHtml(kind, party, lines), 'flags.dolmenwood.partyMove.lines': lines })
		return
	}
	const lines = [line]
	await ChatMessage.create({
		content: moveCardHtml(kind, party, lines),
		speaker: { alias: party.name },
		flags: { dolmenwood: { partyMove: { kind, userId: user.id, partyId: party.id, lines } } }
	})
}

/** A move card's HTML. Lines are already escaped. */
function moveCardHtml(kind, party, lines) {
	const titleKey = kind === 'take' ? 'DOLMEN.Party.CardTitleTake' : 'DOLMEN.Party.CardTitleDeposit'
	const icon = kind === 'take' ? 'fa-hand-holding' : 'fa-box-open'
	return `<div class="dolmen encounter-roll party-move-card">
		<div class="roll-header">
			<i class="fa-solid ${icon}"></i>
			<div class="roll-info"><h3>${game.i18n.format(titleKey, { party: esc(party.name) })}</h3></div>
		</div>
		<div class="roll-body"><ul class="party-move-lines">${lines.map(l => `<li>${l}</li>`).join('')}</ul></div>
	</div>`
}

/**
 * Socket handler. The active GM carries out players' moves; the server tells us who sent each
 * message (the handler's second argument, on v13 and v14), so the payload's word isn't trusted.
 * @param {object} data
 * @param {string} senderId
 */
export async function handlePartySocket(data, senderId) {
	if (data?.action === 'partyRefused') {
		ui.notifications.warn(data.key, { localize: true })
		return
	}
	if (data?.action !== 'partyItemMove' && data?.action !== 'partyCoinMove') return
	if (game.user !== game.users.activeGM) return
	const user = game.users.get(senderId)
	const party = foundry.utils.fromUuidSync(data.partyUuid)
	const other = foundry.utils.fromUuidSync(data.otherUuid)
	if (!user || !party || !other) return
	// one move at a time: each re-reads the stash only after the last has finished writing
	await partyWrites(() => (data.action === 'partyItemMove'
		? performItemMove({ user, party, other, itemId: data.itemId, direction: data.direction, quantity: data.quantity, placement: data.placement })
		: performCoinMove({ user, party, other, coins: data.coins, direction: data.direction })))
}
