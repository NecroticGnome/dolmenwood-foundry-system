/* global game, Roll, CONFIG, ui */
import { createChatMessage } from '../sheet/chat-helpers.js'
import { distance, distanceLabel, distanceText } from '../utils/units.js'

/**
 * Combat Roll Functions
 * All encounter-related dice rolls with chat output.
 * Each function posts results to chat with dice sound.
 */

import { GROUPS } from './combatant.js'
import { GROUP_CONFIG, getReactionCategory } from './combat-data.js'

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

/**
 * Check if all disposition groups in a combat have rolled initiative.
 * Groups with only defeated combatants aren't rolled for, so they're ignored here.
 * @param {Combat} combat - The active combat encounter
 * @returns {boolean} True if every group has at least one undefeated combatant with initiative
 */
export function allGroupsRolled(combat) {
	if (!combat || !combat.combatants.size) return false
	const groups = new Map()
	for (const c of combat.combatants) {
		if (c.isDefeated) continue
		const g = c.dispositionGroup
		if (!groups.has(g)) groups.set(g, false)
		if (c.initiative !== null) groups.set(g, true)
	}
	return [...groups.values()].every(v => v)
}

/**
 * The turn to start a round from: the top of the order, or with the core "Skip Defeated" setting
 * on, the first undefeated combatant (as core's nextRound does).
 * @param {Combat} combat - The active combat encounter
 * @returns {number} The turn index
 */
export function firstTurn(combat) {
	if (!combat.settings.skipDefeated) return 0
	return Math.max(0, combat.turns.findIndex(t => !t.isDefeated))
}

/* -------------------------------------------- */
/*  Group Initiative                            */
/* -------------------------------------------- */

/**
 * Roll 1d6 group initiative for each group in the combat.
 * All combatants in a group share the same initiative value, defeated ones included so they keep
 * their place in the order.
 * @param {Combat} combat - The active combat encounter
 * @param {object} [options] - Update options
 * @returns {Promise<object>} Map of groupId → roll result
 */
export async function rollGroupInitiativeForCombat(combat, options = {}) {
	const groups = new Map()
	for (const c of combat.combatants) {
		if (!groups.has(c.dispositionGroup)) groups.set(c.dispositionGroup, [])
		groups.get(c.dispositionGroup).push(c)
	}

	const results = {}
	const updates = []
	const chatParts = []
	const allRolls = []

	for (const [groupId, combatants] of groups) {
		if (combatants.every(c => c.isDefeated)) continue
		const roll = new Roll('1d6')
		await roll.evaluate()
		allRolls.push(roll)
		results[groupId] = roll.total

		const config = GROUP_CONFIG[groupId]
		const label = game.i18n.localize(config?.labelKey || 'DOLMEN.Combat.Group.GroupA')
		chatParts.push(`<div class="group-row" style="border-left: 3px solid ${config?.color || '#999'};"><strong>${label}:</strong> ${roll.total}</div>`)

		for (const c of combatants) {
			updates.push({ _id: c.id, initiative: roll.total })
		}
	}

	if (updates.length) {
		await combat.updateEmbeddedDocuments('Combatant', updates, { ...options })
	}

	// Start from the top so the highest-initiative combatant becomes active
	if (combat.round >= 1) {
		await combat.update({ turn: firstTurn(combat) }, { ...options })
	}

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-solid fa-dice-d6"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Combat.GroupInitiative')}</h3>
				</div>
			</div>
			<div class="roll-body">
				${chatParts.join('')}
			</div>
		</div>`,
		rolls: allRolls,
		sound: CONFIG.sounds.dice,
		speaker: { alias: game.i18n.localize('DOLMEN.Combat.Encounter') }
	})

	return results
}

/**
 * Roll 1d6 initiative for a single group in the combat.
 * @param {Combat} combat - The active combat encounter
 * @param {number} groupId - The group constant to roll for
 * @returns {Promise<number>} The roll result
 */
export async function rollInitiativeForGroup(combat, groupId) {
	const combatants = combat.combatants.filter(c => c.dispositionGroup === groupId)
	if (!combatants.length) return null

	const roll = new Roll('1d6')
	await roll.evaluate()

	await applyOrAskGM(combat, groupId, roll.total)

	const config = GROUP_CONFIG[groupId]
	const label = game.i18n.localize(config?.labelKey || 'DOLMEN.Combat.Group.GroupA')

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-solid fa-dice-d6"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Combat.GroupInitiative')}</h3>
				</div>
			</div>
			<div class="roll-body">
				<div class="group-row" style="border-left: 3px solid ${config?.color || '#999'};"><strong>${label}:</strong> ${roll.total}</div>
			</div>
		</div>`,
		rolls: [roll],
		sound: CONFIG.sounds.dice,
		speaker: { alias: label }
	})

	return roll.total
}

/**
 * Manually set a group's initiative to a fixed value (for players who roll
 * in real life). Mirrors rollInitiativeForGroup but takes a value instead of
 * rolling, reusing the same GM/socket delegation so non-GM players can set
 * their own group's initiative.
 * @param {Combat} combat - The active combat encounter
 * @param {number} groupId - The disposition group id
 * @param {number} value - The initiative value to assign
 * @returns {Promise<number|null>} The value set, or null if no combatants
 */
export async function setGroupInitiative(combat, groupId, value) {
	const combatants = combat.combatants.filter(c => c.dispositionGroup === groupId)
	if (!combatants.length) return null

	await applyOrAskGM(combat, groupId, value)

	const config = GROUP_CONFIG[groupId]
	const label = game.i18n.localize(config?.labelKey || 'DOLMEN.Combat.Group.GroupA')

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-solid fa-pen-to-square"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Combat.GroupInitiative')}</h3>
				</div>
			</div>
			<div class="roll-body">
				<div class="group-row" style="border-left: 3px solid ${config?.color || '#999'};"><strong>${label}:</strong> ${value} <em>(${game.i18n.localize('DOLMEN.Combat.ManualEntry')})</em></div>
			</div>
		</div>`,
		speaker: { alias: label }
	})

	return value
}

/* -------------------------------------------- */
/*  Morale Check                                */
/* -------------------------------------------- */

/**
 * Roll a morale check (2d6) against a morale score.
 * Morale breaks if roll exceeds the morale score.
 * @param {number} morale - The morale score to check against
 * @returns {Promise<object>} { roll, morale, passed }
 */
export async function rollMoraleCheck(morale) {
	const roll = new Roll('2d6')
	await roll.evaluate()

	const passed = roll.total <= morale
	const resultClass = passed ? 'success' : 'failure'
	const resultLabel = game.i18n.localize(passed ? 'DOLMEN.Creature.MoraleHolds' : 'DOLMEN.Creature.MoraleFlees')

	const anchor = await roll.toAnchor({ classes: ['morale-inline-roll', 'inline-dsn-hidden'] })

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-solid fa-flag"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Creature.MoraleCheck')}</h3>
				</div>
			</div>
			<div class="roll-body">
				<div class="roll-section ${resultClass}">
					<div class="roll-result">
						${anchor.outerHTML}
					</div>
					<span class="roll-target">${game.i18n.localize('DOLMEN.Creature.Morale')}: ${morale}</span>
					<span class="roll-label ${resultClass}">${resultLabel}</span>
				</div>
			</div>
		</div>`,
		rolls: [roll],
		sound: CONFIG.sounds.dice,
		speaker: { alias: game.i18n.localize('DOLMEN.Combat.Encounter') }
	})

	return { roll, morale, passed }
}
/* -------------------------------------------- */
/*  Reaction Roll                               */
/* -------------------------------------------- */

/**
 * Roll a reaction check (2d6 + CHA modifier).
 * @param {number} [chaMod=0] - CHA modifier to apply
 * @returns {Promise<object>} { roll, total, category }
 */
export async function rollReaction(chaMod = 0) {
	const formula = chaMod !== 0 ? `2d6 + ${chaMod}` : '2d6'
	const roll = new Roll(formula)
	await roll.evaluate()

	const category = getReactionCategory(roll.total)
	const anchor = await roll.toAnchor({ classes: ['reaction-inline-roll', 'inline-dsn-hidden'] })
	const breakdown = chaMod !== 0 ? `2d6 ${chaMod >= 0 ? '+' : ''}${chaMod}` : '2d6'

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-duotone fa-solid fa-masks-theater"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Combat.ReactionRoll')}</h3>
				</div>
			</div>
			<div class="roll-body">
				<div class="roll-section reaction-${category.key}">
					<div class="roll-result">
						${anchor.outerHTML}
					</div>
					<span class="roll-breakdown">${breakdown}</span>
					<span class="roll-label reaction-${category.key}">${game.i18n.localize(category.labelKey)}</span>
				</div>
			</div>
		</div>`,
		rolls: [roll],
		sound: CONFIG.sounds.dice,
		speaker: { alias: game.i18n.localize('DOLMEN.Combat.Encounter') }
	})

	return { roll, total: roll.total, category }
}

/* -------------------------------------------- */
/*  Surprise                                    */
/* -------------------------------------------- */

/**
 * Roll surprise for each side (1d6, surprised on 1-2).
 * @returns {Promise<object>} { friendly: {roll, surprised}, hostile: {roll, surprised} }
 */
export async function rollSurprise() {
	const friendlyRoll = new Roll('1d6')
	const hostileRoll = new Roll('1d6')
	await friendlyRoll.evaluate()
	await hostileRoll.evaluate()

	const friendlySurprised = friendlyRoll.total <= 2
	const hostileSurprised = hostileRoll.total <= 2

	const friendlyLabel = game.i18n.localize(GROUP_CONFIG[GROUPS.FRIENDLY].labelKey)
	const hostileLabel = game.i18n.localize(GROUP_CONFIG[GROUPS.GROUP_A].labelKey)
	const surprisedText = game.i18n.localize('DOLMEN.Combat.Surprised')
	const notSurprisedText = game.i18n.localize('DOLMEN.Combat.NotSurprised')

	const friendlyAnchor = await friendlyRoll.toAnchor({ classes: ['surprise-inline-roll', 'inline-dsn-hidden'] })
	const hostileAnchor = await hostileRoll.toAnchor({ classes: ['surprise-inline-roll', 'inline-dsn-hidden'] })

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-sharp fa-solid fa-seal-exclamation"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Combat.SurpriseRoll')}</h3>
				</div>
			</div>
			<div class="roll-body">
				<div class="group-row" style="border-left: 3px solid ${GROUP_CONFIG[GROUPS.FRIENDLY].color};">
					<strong>${friendlyLabel}:</strong> <span class="force-d6-icon">${friendlyAnchor.outerHTML}</span>
					— <span class="roll-label ${friendlySurprised ? 'failure' : 'success'}">${friendlySurprised ? surprisedText : notSurprisedText}</span>
				</div>
				<div class="group-row" style="border-left: 3px solid ${GROUP_CONFIG[GROUPS.GROUP_A].color};">
					<strong>${hostileLabel}:</strong> <span class="force-d6-icon">${hostileAnchor.outerHTML}</span>
					— <span class="roll-label ${hostileSurprised ? 'failure' : 'success'}">${hostileSurprised ? surprisedText : notSurprisedText}</span>
				</div>
			</div>
		</div>`,
		rolls: [friendlyRoll, hostileRoll],
		sound: CONFIG.sounds.dice,
		speaker: { alias: game.i18n.localize('DOLMEN.Combat.Encounter') }
	})

	return {
		friendly: { roll: friendlyRoll, surprised: friendlySurprised },
		hostile: { roll: hostileRoll, surprised: hostileSurprised }
	}
}

/* -------------------------------------------- */
/*  Encounter Distance                          */
/* -------------------------------------------- */

/**
 * Roll encounter distance (2d6 × multiplier, 1d4 when both sides are surprised).
 * Dungeon = 2d6×10 feet, Outdoors = 2d6×30 feet.
 * @param {string} [environment='dungeon'] - 'dungeon' or 'outdoors'
 * @param {boolean} [bothSurprised=false] - Both sides are surprised
 * @returns {Promise<object>} { roll, multiplier, distance }
 */
export async function rollEncounterDistance(environment = 'dungeon', bothSurprised = false) {
	const roll = new Roll(bothSurprised ? '1d4' : '2d6')
	await roll.evaluate()
	const multiplier = environment === 'outdoors' ? 30 : 10
	const feet = roll.total * multiplier

	const envLabel = game.i18n.localize(
		environment === 'outdoors'
			? 'DOLMEN.Combat.Distance.Outdoors'
			: 'DOLMEN.Combat.Distance.Dungeon'
	) + (bothSurprised ? ` (${game.i18n.localize('DOLMEN.Combat.Distance.BothSurprised')})` : '')

	const anchor = await roll.toAnchor({ classes: ['distance-inline-roll', 'inline-dsn-hidden'] })

	await createChatMessage({
		content: `
		<div class="dolmen combat-roll">
			<div class="roll-header">
				<i class="fa-duotone fa-solid fa-people-arrows"></i>
				<div class="roll-info">
					<h3>${game.i18n.localize('DOLMEN.Combat.EncounterDistance')}</h3>
					<span class="roll-type">${envLabel}</span>
				</div>
			</div>
			<div class="roll-body">
				<div class="roll-section">
					<div class="roll-result">
						${anchor.outerHTML}
					</div>
					<span class="roll-breakdown">${roll.total} × ${distanceText(multiplier)}</span>
					<span class="roll-value">${distance(feet)} ${distanceLabel('DOLMEN.Combat.Distance.Feet')}</span>
				</div>
			</div>
		</div>`,
		rolls: [roll],
		sound: CONFIG.sounds.dice,
		speaker: { alias: game.i18n.localize('DOLMEN.Combat.Encounter') }
	})

	return { roll, multiplier, distance: feet }
}

/* -------------------------------------------- */
/*  Applying Group Initiative                   */
/* -------------------------------------------- */

/**
 * Set every combatant in a group to one initiative value, then start the round's turns from the
 * top once all groups have rolled. Only initiative is written, and only for that group.
 */
async function applyGroupInitiative(combat, groupId, value) {
	const updates = combat.combatants
		.filter(c => c.dispositionGroup === groupId)
		.map(c => ({ _id: c.id, initiative: value }))
	if (!updates.length) return
	await combat.updateEmbeddedDocuments('Combatant', updates)
	if (combat.round >= 1 && allGroupsRolled(combat)) {
		await combat.update({ turn: firstTurn(combat) })
	}
}

/**
 * Players can't update combatants they don't own, so they ask the active GM to apply the value.
 */
async function applyOrAskGM(combat, groupId, value) {
	if (game.user.isGM) return applyGroupInitiative(combat, groupId, value)
	const gm = game.users.activeGM
	if (!gm) return ui.notifications.warn('DOLMEN.Combat.NoActiveGM', { localize: true })
	try {
		return await gm.query(GROUP_INITIATIVE_QUERY, { combatId: combat.id, groupId, value })
	} catch (err) {
		// e.g. the GM removed the "Query Users" permission from players, or the GM disconnected
		console.error(err)
		ui.notifications.warn('DOLMEN.Combat.InitiativeQueryFailed', { localize: true })
	}
}

export const GROUP_INITIATIVE_QUERY = 'dolmenwood.setGroupInitiative'

/**
 * Handle a player's group initiative query (runs on the active GM).
 * @param {{ combatId: string, groupId: number, value: number }} data
 * @param {{ user?: User }} [context] - provided in v14 and higher
 */
export async function handleGroupInitiativeQuery({ combatId, groupId, value } = {}, { user } = {}) {
	const combat = game.combats.get(combatId)
	if (!combat || !Number.isFinite(value)) return false
	const group = combat.combatants.filter(c => c.dispositionGroup === groupId)
	if (user && !group.some(c => c.testUserPermission(user, 'OWNER'))) return false
	await applyGroupInitiative(combat, groupId, value)
	return true
}
