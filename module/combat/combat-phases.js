/* global game */

/**
 * Reads where a combat round stands, and records what the combat phase bar has to remember, as flags
 * on the Combat. Nothing is recorded while the bar is turned off.
 */

import { GROUPS } from './combatant.js'
import { groupCombatants } from './combat-data.js'
import { sidesOf, canAct, allRolled, stepsOf, currentIndex, stepForTurn, moraleLevel, moraleIsDue } from './phase-rules.js'

export const phaseBarEnabled = () => game.settings.get('dolmenwood', 'combatPhaseBar')

/** Are Reaction Rolls and Morale Checks shown to the GMs only? */
export const privateChecks = () => phaseBarEnabled() && game.settings.get('dolmenwood', 'combatPhaseBarPrivate')

/** The groups marked as surprised, which only matters in the first round. */
export function markedSurprised(combat) {
	if (combat.round > 1) return []
	return Object.entries(combat.getFlag('dolmenwood', 'surprised') ?? {}).filter(([, on]) => on).map(([id]) => Number(id))
}

/** Has a combatant declared this round, even if only that they have nothing to declare? */
export const hasDeclared = combatant =>
	!!combatant.declaration || combatant.getFlag('dolmenwood', 'declaredRound') === combatant.combat.round

/**
 * How each side but the party stands on morale. The players decide for the party.
 * @param {Combat} combat
 * @returns {object[]} See moraleIsDue
 */
export function moraleSides(combat) {
	const recorded = combat.getFlag('dolmenwood', 'morale') ?? {}
	return [...groupCombatants(combat.combatants)]
		.filter(([id]) => id !== GROUPS.FRIENDLY)
		.map(([id, members]) => {
			const up = members.filter(c => !c.isDefeated)
			const hp = members[0].actor?.system.hp
			const scores = up.map(c => c.actor?.system.morale ?? 12)
			return {
				id,
				scores,
				lowest: Math.min(12, ...scores),
				level: moraleLevel({ total: members.length, down: members.length - up.length, hp: hp?.value, max: hp?.max }),
				checked: recorded[id]?.level ?? 0,
				passed: recorded[id]?.passed ?? 0
			}
		})
}

/**
 * Where the round stands.
 * @param {Combat} combat
 */
export function readRound(combat) {
	const all = combat.combatants.contents
	const sides = sidesOf(
		all.map(c => ({ side: c.dispositionGroup, initiative: c.initiative, defeated: c.isDefeated })),
		markedSurprised(combat)
	)
	for (const side of sides) {
		side.members = all.filter(c => c.dispositionGroup === side.id && !c.isDefeated)
		side.visible = all.some(c => c.dispositionGroup === side.id && c.visible)
		side.canRoll = side.initiative === null && canAct(side) && side.members.some(c => c.isOwner)
	}
	const due = moraleSides(combat).filter(moraleIsDue)
	const steps = stepsOf(sides, due.length > 0)
	const index = currentIndex(steps, combat.getFlag('dolmenwood', 'phase'), combat.round)
	// a surprised side can't act, so it has nothing to declare
	const declarers = sides.filter(canAct).flatMap(s => s.members)
	return { combat, sides, steps, index, step: steps[index], rolled: allRolled(sides), due, declarers }
}

async function record(combat, flags) {
	if (!combat || !game.user.isGM || !phaseBarEnabled()) return
	await combat.update({ flags: { dolmenwood: flags } })
}

/** Tick off one of the rolls before combat. */
export const recordCheck = (combat, name) => record(combat, { checks: { [name]: true } })

/**
 * Record who is surprised. The system rolls for the party and Group A, so when a single other group
 * faces the party, Group A's roll is that group's.
 * @param {Combat} combat
 * @param {{ friendly: { surprised: boolean }, hostile: { surprised: boolean } }} result - From rollSurprise
 */
export async function recordSurprise(combat, { friendly, hostile }) {
	if (!combat) return
	const others = [...groupCombatants(combat.combatants).keys()].filter(id => id !== GROUPS.FRIENDLY)
	const surprised = {
		[GROUPS.FRIENDLY]: friendly.surprised,
		[others.length === 1 ? others[0] : GROUPS.GROUP_A]: hostile.surprised
	}
	await record(combat, { surprised, checks: { surprise: true } })
}

/**
 * Record a morale check, so the same casualty doesn't ask for another.
 * @param {Combat} combat
 * @param {boolean} passed
 * @param {{ groupId?: number, morale?: number }} who - The group that checked, or else the Morale score rolled against
 */
export async function recordMorale(combat, passed, { groupId, morale }) {
	if (!combat) return
	let sides = moraleSides(combat)
	if (groupId !== undefined) sides = sides.filter(s => s.id === groupId)
	else {
		sides = sides.filter(s => s.scores.includes(morale))
		const due = sides.filter(moraleIsDue)
		if (due.length) sides = due
		else if (sides.length > 1) return
	}
	if (!sides.length) return
	await record(combat, {
		morale: Object.fromEntries(sides.map(s => [s.id, {
			level: Math.max(s.level, s.checked),
			passed: s.passed + (passed ? 1 : 0)
		}]))
	})
}

/** Save the step the round is on, with any other changes to the combat. */
export const saveStep = (combat, steps, index, changes = {}) => combat.update({
	...changes,
	flags: { dolmenwood: { phase: { round: combat.round, key: steps[index].key, index } } }
})

/**
 * Bring the bar along when the tracker's Next or Previous Turn passes the turn to another side.
 * Only those set a direction: the bar's own steps, initiative rolls and new combatants also move the
 * turn, but don't. The active GM saves it, as players may end their own turn but not set flags.
 * @param {Combat} combat
 * @param {object} changed - From the updateCombat hook
 * @param {{ direction?: number }} options - From the updateCombat hook
 */
export async function followTurn(combat, changed, { direction }) {
	if (!direction || !('turn' in changed) || 'round' in changed) return
	if (!game.user.isActiveGM || !phaseBarEnabled()) return
	const from = combat.combatants.get(combat.previous?.combatantId)?.dispositionGroup
	const round = readRound(combat)
	const index = stepForTurn(round, from, combat.combatant?.dispositionGroup, direction)
	if (index >= 0) await saveStep(combat, round.steps, index)
}

/** Drop what was saved for this round if the GM went back and is now starting it again. */
export async function forgetRound(combat) {
	if (combat.getFlag('dolmenwood', 'phase')?.round !== combat.round) return
	await combat.updateEmbeddedDocuments('Combatant', combat.combatants.map(c => ({
		_id: c.id,
		flags: { dolmenwood: { declaredRound: null } }
	})), { turnEvents: false })
	await combat.update({ flags: { dolmenwood: { phase: null } } }, { turnEvents: false })
}

/** With the bar on, initiative waits for its step, as declarations come first. */
export const rollsAtRoundStart = mode => mode === 'reroll' && !phaseBarEnabled()
