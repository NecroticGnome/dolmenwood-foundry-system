// Steps of the combat phase bar's tour (see phase-tour.js). `fight` is the point the example fight is at, and
// `alsoLit` a second part of the bar to light up: the phase, when a step is the first about it.
import { GROUPS } from './combatant.js'

const step = (id, key, fight, target, alsoLit) => ({
	id,
	title: `DOLMEN.Combat.Phases.Tour.${key}Title`,
	content: `DOLMEN.Combat.Phases.Tour.${key}`,
	fight,
	alsoLit,
	...(target && { selector: `#dolmen-phase-bar ${target}`, tooltipDirection: 'DOWN' })
})

export const GM_TOUR_STEPS = [
	step('welcome', 'Welcome', 'before', '.phase-bar'),
	step('checks', 'Checks', 'before', '.phase-checks'),
	step('surprise', 'Surprise', 'before', '.phase-surprise'),
	step('declarations', 'Declarations', 'declarations', '.phase-declarations', '#phase-card-declarations'),
	step('initiative', 'Initiative', 'initiative', '.phase-controls', '#phase-card-initiative'),
	step('acting', 'Acting', 'acting', '.phase-track'),
	step('stepping', 'Stepping', 'acting', '.phase-steps'),
	step('portraits', 'Portraits', 'acting', '.phase-faces'),
	step('declared', 'Declared', 'acting', '.phase-reminders'),
	step('morale', 'Morale', 'morale', '.phase-morale', '#phase-card-morale'),
	step('hidden', 'Hidden', 'acting'),
	step('move', 'Move', 'acting', '.phase-handle'),
	step('collapse', 'Collapse', 'acting', '.phase-collapse'),
	step('end', 'End', 'acting')
]

export const PLAYER_TOUR_STEPS = [
	step('welcome', 'PlayerWelcome', 'declarations', '.phase-bar'),
	step('declare', 'PlayerDeclare', 'declarations', '.phase-declarations', '#phase-card-declarations'),
	step('roll', 'PlayerRoll', 'initiative', '.phase-status', '#phase-card-initiative'),
	step('act', 'PlayerAct', 'acting', '.phase-bar'),
	step('move', 'Move', 'acting', '.phase-handle'),
	step('collapse', 'PlayerCollapse', 'acting', '.phase-collapse'),
	step('end', 'PlayerEnd', 'acting')
]

const { FRIENDLY: PARTY, GROUP_A, GROUP_D } = GROUPS

const FOES = { [GROUP_A]: 3, [GROUP_D]: 2 }

/** The step of the round, and each side's initiative, at each point of the fight */
const FIGHTS = {
	before: {},
	declarations: { phase: 'declarations' },
	initiative: { phase: 'initiative', initiative: FOES },
	acting: { phase: `movement:${PARTY}`, initiative: { [PARTY]: 5, ...FOES } },
	morale: { phase: 'morale', initiative: { [PARTY]: 5, ...FOES }, casualty: true }
}

/**
 * The example fight at one point: as much of a Combat as the bar reads, and never saved.
 * @param {string} at - A key of FIGHTS
 * @param {boolean} isGM - Is it for the GM, or a player who owns the first adventurer?
 * @param {(key: string) => string} localize
 */
export function exampleFight(at, isGM, localize) {
	const { phase, initiative = {}, casualty } = FIGHTS[at]
	const name = (key, n = '') => `${localize(`DOLMEN.Combat.Phases.Tour.Example.${key}`)} ${n}`.trim()
	const flags = {
		phase: { round: 1, key: phase },
		checks: { surprise: true },
		surprised: {}
	}
	const combat = {
		id: 'example',
		round: phase ? 1 : 0,
		started: !!phase,
		showsDeclarations: at === 'declarations',
		getFlag: (scope, key) => flags[key]
	}
	const member = (id, label, group, { declaration = null, hidden = false, isDefeated = false } = {}) => {
		const inParty = group === PARTY
		const isOwner = isGM || id === 'hero'
		return {
			id, name: label, img: 'systems/dolmenwood/assets/token_default.webp', combat, hidden, isDefeated, isOwner, declaration,
			visible: isOwner || !hidden,
			dispositionGroup: group,
			initiative: initiative[group] ?? null,
			actor: { hasPlayerOwner: inParty, system: { hp: { value: 4, max: 4 }, morale: inParty ? undefined : 7 } },
			getFlag: () => undefined
		}
	}
	const members = [
		member('hero', name('Adventurer', 1), PARTY),
		member('friend', name('Adventurer', 2), PARTY, { declaration: 'magic' }),
		member('ally', name('Adventurer', 3), PARTY, { declaration: 'flee' }),
		member('foe', name('Creature', 1), GROUP_A),
		member('foe2', name('Creature', 2), GROUP_A, { isDefeated: casualty }),
		member('lurker', name('Hidden'), GROUP_D, { hidden: true })
	]
	combat.combatants = Object.assign([...members], { contents: members })
	return combat
}
