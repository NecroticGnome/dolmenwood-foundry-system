/* global game, ui, foundry, Actor, Hooks */
import { resolveActiveParty, keepActiveOnCreate, partyWrites, sortMembers, moveMember } from './party-rules.js'

// actor types that can join a party
export const MEMBER_TYPES = ['Adventurer', 'Creature', 'Horse']

/**
 * The active party: the world's only Party actor, else the one the GM chose.
 * @returns {Actor|null}
 */
export function getActiveParty() {
	const parties = game.actors?.filter(a => a.type === 'Party') ?? []
	return resolveActiveParty(parties, game.settings.get('dolmenwood', 'activeParty'))
}

/**
 * Make a party the active one (GM only).
 * @param {Actor} party
 */
export async function setActiveParty(party) {
	if (!game.user.isGM) return
	await game.settings.set('dolmenwood', 'activeParty', party?.id ?? '')
}

/** Keep the world's only party active when the GM creates a second one (call in init). */
export function registerActivePartyKeeper() {
	Hooks.on('preCreateActor', (actor) => {
		if (actor.type !== 'Party' || !game.user.isGM) return
		const id = keepActiveOnCreate(game.actors.filter(a => a.type === 'Party'), game.settings.get('dolmenwood', 'activeParty'))
		if (id) game.settings.set('dolmenwood', 'activeParty', id)
	})
}

/** Redraw the header of every open party sheet, which shows whether that party is the active one. */
export function refreshPartySheetHeaders() {
	for (const app of foundry.applications.instances.values()) app.refreshHeader?.()
}

/** Keep the member cards on open party sheets up to date (call in init). */
export function registerPartySheetRefresh() {
	const refresh = () => {
		for (const app of foundry.applications.instances.values()) app.refreshMembers?.()
	}
	// a party made or deleted can change which one is active
	for (const hook of ['createActor', 'deleteActor']) {
		Hooks.on(hook, actor => {
			if (actor.type === 'Party') refreshPartySheetHeaders()
		})
	}
	// any actor, not only members: a horse's speed depends on its rider's gear
	for (const hook of ['updateActor', 'deleteActor']) Hooks.on(hook, refresh)
	for (const hook of ['createItem', 'updateItem', 'deleteItem']) {
		Hooks.on(hook, item => {
			if (item.isEmbedded) refresh()
		})
	}
}

/** The ids stored in a party's roster (the source data, not the resolved actors). */
function memberIds(party) {
	return party?._source.system.members ?? []
}

/**
 * A party's member actors that still exist, in the GM's order once they've dragged one, else sorted by name.
 * The tour's example party isn't in the world, and carries its own (see party-tour.js).
 * @param {Actor|null} party
 * @returns {Actor[]}
 */
export function memberActors(party) {
	const members = party?.exampleMembers ?? memberIds(party).map(id => game.actors.get(id)).filter(Boolean)
	return party?._source.system.manualOrder ? members : sortMembers(members, game.i18n.lang)
}

/**
 * Put a member before or after another (GM only). The party then keeps the GM's order.
 * @param {Actor} party
 * @param {string} actorId
 * @param {string|null} targetId - null for the end of the list
 * @param {boolean} after
 */
export async function reorderMember(party, actorId, targetId, after) {
	if (!game.user.isGM || !party) return
	const ids = memberActors(party).map(a => a.id)
	const moved = moveMember(ids, actorId, targetId, after)
	if (moved.every((id, i) => id === ids[i])) return
	await party.update({ 'system.members': moved, 'system.manualOrder': true })
}

/** Go back to sorting a party's members by name (GM only). */
export async function sortMembersByName(party) {
	if (!game.user.isGM || !party) return
	await party.update({ 'system.manualOrder': false })
}

/**
 * Whether a change to an actor can show on a party's member cards: it's a member, or it rides a
 * member horse (a horse's speed depends on its rider's gear).
 * @param {Actor|null} party
 * @param {Actor} actor
 * @returns {boolean}
 */
export function affectsParty(party, actor) {
	return memberIds(party).some(id => {
		if (id === actor.id) return true
		const member = game.actors.get(id)
		return member?.type === 'Horse' && member.system.riderType === 'actor' && member.system.riderActorId === actor.id
	})
}

/**
 * Add actors to a party (GM only). A linked token adds its world actor; an unlinked token (or its
 * synthetic actor) is skipped, since a member is a world actor.
 * @param {Actor} party
 * @param {(Actor|TokenDocument)[]} sources - Actors, or token documents
 * @returns {Promise<number>} How many were added
 */
export async function addMembers(party, sources) {
	if (!game.user.isGM || !party) return 0
	const ids = new Set(memberIds(party))
	let wrongType = false
	let unlinked = false
	let already = false
	const added = []
	for (const source of sources) {
		const token = source instanceof Actor ? (source.isToken ? source.token : null) : source
		const type = token ? token.actor?.type : source.type
		if (!MEMBER_TYPES.includes(type)) {
			wrongType = true
			continue
		}
		if (token && !token.actorLink) {
			unlinked = true
			continue
		}
		const actor = token ? game.actors.get(token.actorId) : source
		if (!actor || actor.pack) continue
		if (ids.has(actor.id)) {
			already = true
			continue
		}
		ids.add(actor.id)
		added.push(actor.id)
	}
	if (wrongType) ui.notifications.warn('DOLMEN.Party.NotMemberType', { localize: true })
	if (unlinked) ui.notifications.warn('DOLMEN.Party.LinkFirst', { localize: true })
	if (already && !added.length) ui.notifications.info('DOLMEN.PartyViewer.AlreadyInParty', { localize: true })
	if (added.length) await party.update({ 'system.members': [...memberIds(party), ...added] })
	return added.length
}

/**
 * Remove one member from a party (GM only).
 * @param {Actor} party
 * @param {string} actorId
 */
export async function removeMember(party, actorId) {
	if (!game.user.isGM || !party) return
	await party.update({ 'system.members': memberIds(party).filter(id => id !== actorId) })
}

/**
 * Remove one member from a party, after asking (GM only).
 * @param {Actor} party
 * @param {Actor} actor
 */
export async function confirmRemoveMember(party, actor) {
	const escape = foundry.utils.escapeHTML
	const confirmed = await foundry.applications.api.DialogV2.confirm({
		window: { title: game.i18n.localize('DOLMEN.PartyViewer.Remove') },
		content: `<p>${game.i18n.format('DOLMEN.Party.RemoveConfirm', { name: escape(actor.name), party: escape(party.name) })}</p>`,
		rejectClose: false
	})
	if (confirmed) await removeMember(party, actor.id)
}

/**
 * Remove every member from a party (GM only).
 * @param {Actor} party
 */
export async function clearMembers(party) {
	if (!game.user.isGM || !party) return
	await party.update({ 'system.members': [], 'system.manualOrder': false })
}

/**
 * Add a defeated creature's XP to a party's pool (GM only).
 * @param {Actor} party
 * @param {Actor} creature
 * @returns {Promise<number>} The XP added
 */
export async function addCreatureXP(party, creature) {
	if (!game.user.isGM || !party || creature?.type !== 'Creature') return 0
	const xp = creature.system.xpAward || 0
	if (xp > 0) await partyWrites(() => party.update({ 'system.xpPool': (party.system.xpPool || 0) + xp }))
	return xp
}

/**
 * The automated kill log: a defeated creature's XP goes into the active party's pool.
 * Callers make sure only one GM client records each kill.
 * @param {Actor} creature
 */
export async function recordDefeatedCreature(creature) {
	if (!creature || !game.user.isGM) return
	const party = getActiveParty()
	if (!party) {
		ui.notifications.warn('DOLMEN.Party.NoActiveParty', { localize: true })
		return
	}
	const xp = await addCreatureXP(party, creature)
	ui.notifications.info(game.i18n.format('DOLMEN.Party.KillRecorded', { name: creature.name, xp, party: party.name }))
}

/**
 * Migration: a world whose party viewer had members gets one Party actor holding the actors behind
 * those tokens, with the old kill log's XP in its pool.
 */
export const partyMigration = {
	id: 'party-actor-from-viewer',
	package: 'dolmenwood',
	version: '2.7.0',
	async run() {
		const entries = game.settings.get('dolmenwood', 'partyMembers') ?? []
		if (!entries.length) return
		const tokens = entries.map(({ sceneId, tokenId }) => game.scenes.get(sceneId)?.tokens.get(tokenId)).filter(Boolean)
		const creatures = game.settings.get('dolmenwood', 'defeatedCreatures') ?? []
		const xpPool = creatures.reduce((sum, c) => sum + (c.xp || 0) * (c.qty || 1), 0)
		const party = await Actor.implementation.create({
			name: game.i18n.localize('DOLMEN.Party.DefaultName'),
			type: 'Party',
			system: { xpPool }
		})
		// unlinked tokens are skipped, as when they're added by hand
		await addMembers(party, tokens)
		await game.settings.set('dolmenwood', 'defeatedCreatures', [])
	}
}

/**
 * The active party's members' tokens on a scene (linked tokens only: they are the members).
 * @param {Scene|null} scene
 * @returns {TokenDocument[]}
 */
export function partyTokensOnScene(scene) {
	const ids = new Set(getActiveParty()?._source.system.members ?? [])
	if (!scene || !ids.size) return []
	return scene.tokens.filter(t => t.actorLink && ids.has(t.actorId))
}
