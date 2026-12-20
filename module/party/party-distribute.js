/* global game, foundry, ui, Hooks, ChatMessage */
import { computeXPModifier } from '../sheet/data-context.js'
import { memberActors } from './party.js'
import { DENOM_ORDER, computeCoinShares, capToStash, xpShares, carryBanked, coinsGold, newTreasure, formatCoins, partyWrites } from './party-rules.js'

/**
 * The GM hands out what a party holds: its coins (Divide Coins) and its XP pool (Divide XP), and
 * fills the pool from the party's new treasure (Convert Treasure to XP). Each action posts one chat card.
 */

const { DialogV2 } = foundry.applications.api
const esc = value => foundry.utils.escapeHTML(String(value ?? ''))

const SHARE_VALUES = {
	none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5,
	'3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1
}
const shareWeight = key => SHARE_VALUES[key] ?? 1
// PCs always get a full share; retainers use their configured shares
const treasureShare = actor => (actor.system.retainer ? shareWeight(actor.system.lootShare) : 1)
const xpShare = actor => (actor.system.retainer ? shareWeight(actor.system.xpShare) : 1)
const shareTag = actor => (actor.system.retainer ? ` <span class="xp-retainer-tag">(${Math.round(treasureShare(actor) * 100)}%)</span>` : '')

/** The party's adventurers (they receive coins and XP), warning when there are none. */
function recipients(party) {
	const members = memberActors(party).filter(a => a.type === 'Adventurer')
	if (!members.length) ui.notifications.warn('DOLMEN.Party.NoMembers', { localize: true })
	return members
}

/** One distribution chat card. */
async function postCard({ icon, title, subtitle = '', rows, footer = '' }) {
	const rowHtml = rows.map(([name, value]) => `<div class="coin-summary-row"><span class="coin-summary-name">${esc(name)}</span> <span class="coin-summary-coins">${esc(value)}</span></div>`).join('')
	await ChatMessage.create({
		content: `<div class="dolmen encounter-roll">
			<div class="roll-header">
				<i class="fa-solid ${icon}"></i>
				<div class="roll-info"><h3>${esc(title)}</h3>${subtitle ? `<span class="roll-type">${esc(subtitle)}</span>` : ''}</div>
			</div>
			<div class="roll-body"><div class="roll-section coin-summary">${rowHtml}</div>${footer ? `<div class="roll-section">${esc(footer)}</div>` : ''}</div>
		</div>`,
		speaker: { alias: title }
	})
}

/** Read coin inputs from a form. */
function readCoins(form) {
	const out = {}
	for (const { key } of DENOM_ORDER) out[key] = parseInt(form.elements[key]?.value) || 0
	return out
}

/**
 * Divide the party's coins between its adventurers by loot share. Coins that can't be split stay in
 * the stash, and banked treasure value travels with the coins.
 * @param {Actor} party
 */
export async function divideCoins(party) {
	if (!game.user.isGM || !party) return
	const members = recipients(party)
	if (!members.length) return
	const weights = members.map(treasureShare)
	const stash = party.system.coins

	const coinInputs = [...DENOM_ORDER].reverse().map(d => {
		const label = game.i18n.localize(`DOLMEN.Coins.${d.key.charAt(0).toUpperCase() + d.key.slice(1)}`)
		return `<div class="party-coin-cell">
				<label data-tooltip="${label}"><i class="fa-duotone fa-light fa-coin coin-icon ${d.icon}"></i></label>
				<input type="number" name="${d.key}" value="${stash[d.key] || 0}" min="0" max="${stash[d.key] || 0}">
			</div>`
	}).join('')
	const previewRows = members.map((a, i) => `<div class="preview-row" data-index="${i}">
			<span class="preview-name">${esc(a.name)}${shareTag(a)}</span>
			<span class="preview-coins"></span>
		</div>`).join('')

	const hookId = Hooks.once('renderDialogV2', (dialog) => {
		const el = dialog.element
		const update = () => {
			const form = el.querySelector('form')
			const offered = capToStash(readCoins(form), stash)
			const { grants, extras } = computeCoinShares(offered, weights, form.elements.denominate?.checked ?? false)
			const rows = el.querySelectorAll('.preview-row')
			members.forEach((a, i) => {
				const coinsEl = rows[i]?.querySelector('.preview-coins')
				if (coinsEl) coinsEl.textContent = formatCoins(grants[i])
			})
			const remainderEl = el.querySelector('.preview-remainder')
			const left = {}
			for (const { key } of DENOM_ORDER) left[key] = (stash[key] || 0) - offered[key] + extras[key]
			remainderEl.textContent = game.i18n.format('DOLMEN.Party.CardRemaining', { coins: formatCoins(left) })
		}
		for (const input of el.querySelectorAll('input')) {
			input.addEventListener('input', update)
			input.addEventListener('change', update)
		}
		update()
	})

	const result = await DialogV2.prompt({
		window: { title: game.i18n.localize('DOLMEN.PartyViewer.DivideCoins') },
		content: `
			<div class="party-coins-row">${coinInputs}</div>
			<div class="party-denominate">
				<label data-tooltip="DOLMEN.Party.BreakCoinsHint"><input type="checkbox" name="denominate"> ${game.i18n.localize('DOLMEN.PartyViewer.DenominateSpare')} <i class="fa-solid fa-circle-question"></i></label>
			</div>
			<div class="distribute-preview">${previewRows}</div>
			<div class="preview-remainder"></div>`,
		ok: {
			label: game.i18n.localize('DOLMEN.PartyViewer.DivideCoins'),
			icon: 'fa-solid fa-coins',
			callback: (event, button) => ({ totals: readCoins(button.form), denominate: button.form.elements.denominate?.checked ?? false })
		},
		rejectClose: false
	})
	Hooks.off('renderDialogV2', hookId)
	if (!result) return

	return partyWrites(() => applyCoinDivide(party, members, weights, result))
}

/** Hand out the coins chosen in Divide Coins (queued with the party's other writes). */
async function applyCoinDivide(party, members, weights, result) {
	// the stash may have changed while the dialog was open
	const before = { ...party.system.coins }
	const totals = capToStash(result.totals, before)
	if (!DENOM_ORDER.some(({ key }) => totals[key] > 0)) return
	const { grants, extras } = computeCoinShares(totals, weights, result.denominate)

	const given = { copper: 0, silver: 0, gold: 0, pellucidium: 0 }
	let bankedGiven = 0
	for (let i = 0; i < members.length; i++) {
		const actor = members[i]
		const grant = grants[i]
		if (!DENOM_ORDER.some(({ key }) => grant[key] > 0)) continue
		const banked = carryBanked({ sourceCoins: before, sourceBanked: party.system.bankedGold, moved: grant })
		const update = { 'system.bankedGold': (actor.system.bankedGold || 0) + banked }
		for (const { key } of DENOM_ORDER) {
			if (!grant[key]) continue
			update[`system.coins.${key}`] = (actor.system.coins[key] || 0) + grant[key]
			given[key] += grant[key]
		}
		bankedGiven += banked
		await actor.update(update)
	}
	// the offered coins all leave the stash; what couldn't be shared (in change, if spare coins were denominated) goes back
	const partyUpdate = { 'system.bankedGold': Math.max(0, (party.system.bankedGold || 0) - bankedGiven) }
	for (const { key } of DENOM_ORDER) partyUpdate[`system.coins.${key}`] = (before[key] || 0) - totals[key] + extras[key]
	await party.update(partyUpdate)

	const left = {}
	for (const { key } of DENOM_ORDER) left[key] = partyUpdate[`system.coins.${key}`]
	await postCard({
		icon: 'fa-coins',
		title: game.i18n.format('DOLMEN.Party.CardDivideCoins', { party: party.name }),
		subtitle: formatCoins(given),
		rows: members.map((a, i) => [a.name, formatCoins(grants[i])]),
		footer: game.i18n.format('DOLMEN.Party.CardRemaining', { coins: formatCoins(left) })
	})
}

/**
 * Divide the party's XP pool between its adventurers by XP share and their XP bonus. The amount
 * starts at the pool and can't go over it; the pool goes down by what was divided.
 * @param {Actor} party
 */
export async function divideXP(party) {
	if (!game.user.isGM || !party) return
	const actors = recipients(party)
	if (!actors.length) return
	const members = actors.map(a => {
		const adjusted = a.system.final
		return { actor: a, basePct: xpShare(a) * 100, bonusPct: computeXPModifier(a, adjusted.abilities) + (adjusted.xpModifier || 0) }
	})
	const pool = party.system.xpPool || 0

	const previewRows = members.map((m, i) => {
		const pct = m.basePct * (100 + m.bonusPct) / 100
		return `<div class="preview-row" data-index="${i}">
				<span class="preview-name">${esc(m.actor.name)} <span class="xp-retainer-tag">(${pct % 1 === 0 ? pct : pct.toFixed(1)}%)</span></span>
				<span class="preview-amount"></span>
			</div>`
	}).join('')

	const hookId = Hooks.once('renderDialogV2', (dialog) => {
		const el = dialog.element
		const input = el.querySelector('input[name="amount"]')
		const update = () => {
			const { distributed, shares } = xpShares({ amount: parseInt(input.value) || 0, pool, members })
			el.querySelectorAll('.preview-row').forEach((row, i) => {
				row.querySelector('.preview-amount').textContent = shares[i]
			})
			el.querySelector('.preview-remainder').textContent = game.i18n.format('DOLMEN.Party.CardPoolLeft', { xp: pool - distributed })
		}
		input.addEventListener('input', update)
		update()
	})

	const result = await DialogV2.prompt({
		window: { title: game.i18n.localize('DOLMEN.PartyViewer.DivideXP') },
		content: `
			<div style="display: flex; align-items: center; gap: 0.5rem">
				<label style="white-space: nowrap">${game.i18n.localize('DOLMEN.PartyViewer.XPAmount')}</label>
				<input type="number" name="amount" value="${pool}" min="0" max="${pool}" autofocus style="flex: 1">
			</div>
			<div class="distribute-preview">${previewRows}</div>
			<div class="preview-remainder"></div>`,
		ok: {
			label: game.i18n.localize('DOLMEN.PartyViewer.DivideXP'),
			icon: 'fa-solid fa-star',
			callback: (event, button) => parseInt(button.form.elements.amount.value) || 0
		},
		rejectClose: false
	})
	Hooks.off('renderDialogV2', hookId)
	if (!result) return

	return partyWrites(() => applyXPDivide(party, members, result))
}

/** Hand out the XP chosen in Divide XP (queued with the party's other writes). */
async function applyXPDivide(party, members, result) {
	// the pool may have changed while the dialog was open
	const { distributed, shares } = xpShares({ amount: result, pool: party.system.xpPool || 0, members })
	if (distributed <= 0) {
		ui.notifications.warn('DOLMEN.Party.TooLittleXP', { localize: true })
		return
	}
	for (let i = 0; i < members.length; i++) {
		if (shares[i] > 0) await members[i].actor.update({ 'system.xp.value': members[i].actor.system.xp.value + shares[i] })
	}
	const left = (party.system.xpPool || 0) - distributed
	await party.update({ 'system.xpPool': left })
	await postCard({
		icon: 'fa-star',
		title: game.i18n.format('DOLMEN.Party.CardDivideXP', { party: party.name }),
		subtitle: `${distributed} XP`,
		rows: members.map((m, i) => [m.actor.name, `${shares[i]} XP`]),
		footer: game.i18n.format('DOLMEN.Party.CardPoolLeft', { xp: left })
	})
}

/** An actor's (or party's) treasure that hasn't been counted for XP yet (see newTreasure). */
const treasureOf = actor => newTreasure({ coins: actor.system.coins, bankedGold: actor.system.bankedGold, items: actor.items.contents })

/** A gold value with up to two decimals: "18.5 gp". */
const formatGold = value => `${parseFloat(value.toFixed(2))} gp`

/** The party and its adventurers that hold new treasure, and the XP it's worth (1 XP per 1 gp). */
function findNewTreasure(party) {
	const holders = [party, ...memberActors(party).filter(a => a.type === 'Adventurer')]
		.map(actor => ({ actor, name: actor === party ? game.i18n.localize('DOLMEN.Party.Stash') : actor.name, found: treasureOf(actor) }))
		.filter(h => h.found.total > 0)
	return { holders, xp: Math.floor(holders.reduce((sum, h) => sum + h.found.total, 0)) }
}

/**
 * Mark an actor's (or party's) treasure items banked and snapshot its coin value.
 * @param {Actor} actor
 */
export async function bankAllTreasure(actor) {
	const updates = actor.items.contents
		.filter(i => i.type === 'Treasure' && !i.system.banked)
		.map(i => ({ _id: i.id, 'system.banked': true }))
	if (updates.length) await actor.updateEmbeddedDocuments('Item', updates)
	await actor.update({ 'system.bankedGold': coinsGold(actor.system.coins) })
}

/**
 * Show the party's new treasure (its stash and its adventurers') and what it's worth, then, if the GM
 * agrees, add it to the XP pool and mark it all as counted.
 * @param {Actor} party
 * @returns {Promise<number>} The XP added
 */
export async function addTreasureXP(party) {
	if (!game.user.isGM || !party) return 0
	const { holders, xp } = findNewTreasure(party)
	if (xp <= 0) {
		ui.notifications.info('DOLMEN.Party.TreasureNone', { localize: true })
		return 0
	}
	const rows = holders.map(({ name, found }) => {
		const parts = found.items.filter(i => i.gold > 0).map(i => `${i.name} (${formatGold(i.gold)})`)
		if (found.coins > 0) parts.unshift(game.i18n.format('DOLMEN.Party.TreasureCoins', { value: formatGold(found.coins) }))
		return `<div class="preview-row">
				<span class="preview-name">${esc(name)}</span>
				<span class="preview-amount">${formatGold(found.total)}</span>
			</div>
			<div class="preview-detail">${esc(parts.join(', '))}</div>`
	}).join('')
	const confirmed = await DialogV2.confirm({
		window: { title: game.i18n.localize('DOLMEN.Party.AddTreasureXP') },
		position: { width: 400 },
		content: `
			<p>${game.i18n.localize('DOLMEN.Party.TreasureExplain')}</p>
			<div class="distribute-preview">${rows}</div>
			<p>${game.i18n.format('DOLMEN.Party.TreasureAfter', { xp, pool: party.system.xpPool || 0, total: (party.system.xpPool || 0) + xp })}</p>`,
		yes: { label: game.i18n.format('DOLMEN.Party.TreasureConfirm', { xp }), icon: 'fa-solid fa-gem' },
		no: { label: game.i18n.localize('DOLMEN.Cancel'), icon: 'fa-solid fa-times' },
		rejectClose: false
	})
	if (!confirmed) return 0
	return partyWrites(() => applyTreasureXP(party))
}

/** Convert Treasure to XP's work, queued with the party's other writes. */
async function applyTreasureXP(party) {
	// the treasure may have changed while the dialog was open
	const { holders, xp } = findNewTreasure(party)
	if (xp <= 0) return 0
	await party.update({ 'system.xpPool': (party.system.xpPool || 0) + xp })
	for (const { actor } of holders) await bankAllTreasure(actor)
	await postCard({
		icon: 'fa-gem',
		title: game.i18n.format('DOLMEN.Party.CardTreasureXP', { party: party.name }),
		subtitle: game.i18n.format('DOLMEN.Party.CardTreasureTotal', { xp }),
		rows: holders.map(h => [h.name, formatGold(h.found.total)])
	})
	return xp
}
