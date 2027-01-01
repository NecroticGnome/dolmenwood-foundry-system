/**
 * The order of a combat round (Player's Book p164–169), without any Foundry calls:
 * declarations, initiative, each side's movement, missile, magic and melee, then morale.
 */

export const ACTION_PHASES = ['movement', 'missile', 'magic', 'melee']

// Declarations and initiative come before the sides act
const BEFORE_SIDES = 2

/** Can this side act this round? */
export const canAct = side => !side.out && !side.surprised

/**
 * The sides of a combat, in the order they act.
 * @param {{ side: number, initiative: number|null, defeated: boolean }[]} combatants
 * @param {number[]} [surprisedIds] - The sides surprised this round. When all of them are, none has an advantage.
 * @returns {{ id: number, initiative: number|null, out: boolean, surprised: boolean, tied: boolean }[]}
 */
export function sidesOf(combatants, surprisedIds = []) {
	const byId = new Map()
	for (const c of combatants) {
		const side = byId.get(c.side) ?? { id: c.side, initiative: null, out: true }
		// a late arrival has no roll of its own yet, so look past it for the side's
		side.initiative ??= c.initiative ?? null
		if (!c.defeated) side.out = false
		byId.set(c.side, side)
	}
	// ties in the same order as the turns (see DolmenCombat#_sortCombatants)
	const sides = [...byId.values()].sort((a, b) => {
		const ia = a.initiative ?? -Infinity
		const ib = b.initiative ?? -Infinity
		return ia === ib ? a.id - b.id : ib - ia
	})
	const allSurprised = sides.every(s => s.out || surprisedIds.includes(s.id))
	for (const s of sides) s.surprised = !allSurprised && surprisedIds.includes(s.id)
	for (const s of sides) {
		s.tied = canAct(s) && s.initiative !== null
			&& sides.some(o => o !== s && canAct(o) && o.initiative === s.initiative)
	}
	return sides
}

/** With only one side able to act, there is no order to roll for. */
export const needsInitiative = sides => sides.filter(canAct).length > 1

/** Has every side that has to roll initiative done so? */
export const allRolled = sides => !needsInitiative(sides) || sides.every(s => !canAct(s) || s.initiative !== null)

/**
 * The round's steps. The sides' steps are only known once initiative is rolled.
 * @param {object[]} sides - From sidesOf
 * @param {boolean} [moraleDue] - Does any side have to check morale?
 * @returns {{ key: string, phase: string, side?: number, out?: boolean }[]} `out` steps are passed over
 */
export function stepsOf(sides, moraleDue = false) {
	const steps = [
		{ key: 'declarations', phase: 'declarations' },
		{ key: 'initiative', phase: 'initiative', out: !needsInitiative(sides) }
	]
	if (!allRolled(sides)) return steps
	for (const s of sides) {
		for (const phase of ACTION_PHASES) steps.push({ key: `${phase}:${s.id}`, phase, side: s.id, out: !canAct(s) })
	}
	steps.push({ key: 'morale', phase: 'morale', out: !moraleDue })
	return steps
}

/**
 * The step a round is on.
 * @param {object[]} steps - From stepsOf
 * @param {{ round: number, key: string, index: number }} [saved] - The saved step, perhaps from another round
 * @param {number} round - The current round
 * @returns {number} Index into steps
 */
export function currentIndex(steps, saved, round) {
	if (saved?.round !== round) return 0
	const found = steps.findIndex(s => s.key === saved.key)
	if (found >= 0) return found
	// a side that joined mid-round still has to roll: back to initiative, then on from the saved step
	if (steps.length === BEFORE_SIDES) return 1
	// the acting side has left the combat: the start of the side that took its place
	const place = Math.floor((saved.index - BEFORE_SIDES) / ACTION_PHASES.length)
	return Math.min(BEFORE_SIDES + place * ACTION_PHASES.length, steps.length - 1)
}

/**
 * The next step in a direction, passing over the ones with nothing to do.
 * @param {object[]} steps - From stepsOf
 * @param {number} index - The current step
 * @param {number} direction - 1 or -1
 * @returns {number} Index into steps, or -1 if there is none
 */
export function moveIndex(steps, index, direction) {
	for (let i = index + direction; i >= 0 && i < steps.length; i += direction) {
		if (!steps[i].out) return i
	}
	return -1
}

/**
 * The step to go to when the tracker passes the turn from one side to another.
 * @param {{ steps: object[], sides: object[], step: object }} round - From readRound
 * @param {number} from - The side that had the turn
 * @param {number} to - The side that has it now
 * @param {number} direction - 1 or -1. Going back lands on the end of the side's actions.
 * @returns {number} Index into steps, or -1 to stay
 */
export function stepForTurn({ steps, sides, step }, from, to, direction) {
	if (from === to || step.side === to || !sides.some(s => s.id === to && canAct(s))) return -1
	return steps.findIndex(s => s.key === `${direction < 0 ? 'melee' : 'movement'}:${to}`)
}

/**
 * How badly a side is hurt. A morale check is due each time this rises.
 * @param {{ total: number, down: number, hp: number, max: number }} side - hp and max matter only for a lone creature
 * @returns {number} 1 for the first casualty, 2 for half the side. For a lone creature, 1 when first harmed, 2 at ¼ HP
 */
export function moraleLevel({ total, down, hp, max }) {
	if (down >= total) return 0
	if (total === 1) return !(hp < max) ? 0 : hp * 4 <= max ? 2 : 1
	if (!down) return 0
	return down * 2 >= total ? 2 : 1
}

/** A side stops checking after two successes, and Morale 12 never checks. */
export const moraleIsDue = ({ level, checked, passed, lowest }) => level > checked && passed < 2 && lowest < 12

/** May a user see what a combatant declared? Players see each other's declarations, not the Referee's. */
export const canSeeDeclaration = (combatant, isGM) =>
	isGM || combatant.isOwner || !!(combatant.visible && combatant.actor?.hasPlayerOwner)

/** Less room than this beside the sidebar isn't worth keeping to */
const MIN_ROOM = 480

/**
 * How wide the space left of the sidebar is, for the bar to center in.
 * @param {number} windowWidth
 * @param {number} [sidebarLeft] - Where the sidebar starts
 * @returns {number} The whole window's width if the sidebar leaves too little
 */
export const roomBeside = (windowWidth, sidebarLeft) => sidebarLeft >= MIN_ROOM ? Math.min(sidebarLeft, windowWidth) : windowWidth

const MAX_NAME = 24
const shorten = name => name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).trimEnd()}…` : name

/** Names for one line, with repeats counted and long ones cut short: "Crookhorn ×6, Knight". */
export function countNames(names) {
	const counts = new Map()
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
	return [...counts].map(([name, n]) => n > 1 ? `${shorten(name)} ×${n}` : shorten(name)).join(', ')
}
