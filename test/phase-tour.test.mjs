import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

globalThis.CONST = { TOKEN_DISPOSITIONS: { FRIENDLY: 1, NEUTRAL: 0, HOSTILE: -1, SECRET: -2 } }
globalThis.Combatant = class {}
globalThis.game = { user: { isGM: true }, settings: { get: () => true } }
const { GM_TOUR_STEPS, PLAYER_TOUR_STEPS, exampleFight } = await import('../module/combat/phase-tour-steps.js')
const { readRound } = await import('../module/combat/combat-phases.js')

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url)))
const template = readFileSync(new URL('../templates/combat/phase-bar.html', import.meta.url), 'utf8')
const text = key => key.split('.').reduce((o, k) => o?.[k], lang)
const localize = key => {
	assert.equal(typeof text(key), 'string', key)
	return text(key)
}

for (const [who, steps, isGM] of [['Referee', GM_TOUR_STEPS, true], ['player', PLAYER_TOUR_STEPS, false]]) {
	test(`the ${who}'s steps have their text, a part of the bar, and a fight at the right point`, () => {
		const phases = { declarations: 'declarations', initiative: 'initiative', acting: 'movement', morale: 'morale' }
		assert.equal(new Set(steps.map(s => s.id)).size, steps.length)
		for (const { id, title, content, selector, fight, alsoLit } of steps) {
			if (alsoLit) assert.equal(alsoLit, `#phase-card-${phases[fight]}`, id)
			localize(title)
			localize(content)
			if (selector) assert.ok(template.includes(selector.split('.').at(-1)), selector)
			const combat = exampleFight(fight, isGM, localize)
			assert.equal(combat.started, fight !== 'before', id)
			if (combat.started) assert.equal(readRound(combat).step.phase, phases[fight], id)
		}
	})
}

test('the Referee sees a side still to roll, a Morale Check that is due and the hidden side', () => {
	const at = fight => readRound(exampleFight(fight, true, localize))
	assert.equal(at('initiative').rolled, false)
	assert.deepEqual(at('initiative').sides.filter(s => s.canRoll).map(s => s.id), [0])
	assert.deepEqual(at('morale').due.map(s => s.id), [-2])
	assert.ok(at('acting').sides.every(s => s.visible))
})

test('a player has one adventurer, still to declare', () => {
	const mine = exampleFight('declarations', false, localize).combatants.contents.filter(c => c.isOwner)
	assert.deepEqual(mine.map(c => c.declaration), [null])
})

test('a player rolls for the party only, and sees no hidden side', () => {
	const { sides } = readRound(exampleFight('initiative', false, localize))
	assert.deepEqual(sides.filter(s => s.canRoll).map(s => s.id), [0])
	assert.deepEqual(sides.filter(s => !s.visible).map(s => s.id), [-1])
})
