import test from 'node:test'
import assert from 'node:assert/strict'
import {
	sidesOf, needsInitiative, allRolled, stepsOf, currentIndex, moveIndex,
	moraleLevel, moraleIsDue, canSeeDeclaration, countNames, roomBeside
} from '../module/combat/phase-rules.js'

const PARTY = 0
const A = -2
const B = -3
const one = (side, initiative = null, defeated = false) => ({ side, initiative, defeated })
const walk = steps => {
	const keys = []
	for (let i = 0; i >= 0; i = moveIndex(steps, i, 1)) keys.push(steps[i].key)
	return keys
}

test('sides act highest first, whole sides at a time', () => {
	const sides = sidesOf([one(PARTY, 2), one(A, 5), one(B, 3)])
	assert.deepEqual(sides.map(s => s.id), [A, B, PARTY])
	assert.deepEqual(walk(stepsOf(sides)), ['declarations', 'initiative',
		...[A, B, PARTY].flatMap(id => ['movement', 'missile', 'magic', 'melee'].map(p => `${p}:${id}`))])
})

test('a late arrival shares its side\'s roll', () => {
	const sides = sidesOf([one(A), one(A, 4), one(PARTY, 2)])
	assert.equal(sides[0].initiative, 4)
	assert.equal(allRolled(sides), true)
})

test('only sides that can act are tied', () => {
	assert.deepEqual(sidesOf([one(PARTY, 3), one(A, 3), one(B, 5)]).map(s => s.tied), [false, true, true])
	assert.ok(sidesOf([one(PARTY, 3), one(A, 3)], [A]).every(s => !s.tied))
	assert.ok(sidesOf([one(PARTY, 3), one(A, 3, true)]).every(s => !s.tied))
})

test('a surprised side is passed over and needs no initiative', () => {
	const sides = sidesOf([one(PARTY), one(A)], [A])
	assert.equal(needsInitiative(sides), false)
	assert.deepEqual(walk(stepsOf(sides)),
		['declarations', 'movement:0', 'missile:0', 'magic:0', 'melee:0'])
})

test('when every side is surprised, none has an advantage', () => {
	const sides = sidesOf([one(PARTY), one(A), one(B, null, true)], [PARTY, A])
	assert.ok(sides.every(s => !s.surprised))
	assert.equal(needsInitiative(sides), true)
})

test('with more than two sides, the ones not surprised still roll', () => {
	const sides = sidesOf([one(PARTY), one(A), one(B)], [B])
	assert.equal(needsInitiative(sides), true)
	assert.equal(stepsOf(sides).length, 2)
})

test('a defeated side is passed over', () => {
	const sides = sidesOf([one(PARTY, 2), one(A, 5, true), one(B, 4)])
	assert.equal(walk(stepsOf(sides)).some(k => k.endsWith(`:${A}`)), false)
})

test('morale is a step only when due', () => {
	const sides = sidesOf([one(PARTY, 2), one(A, 5)])
	assert.equal(walk(stepsOf(sides)).at(-1), 'melee:0')
	assert.equal(walk(stepsOf(sides, true)).at(-1), 'morale')
})

test('a new round, or going back one, starts from declarations', () => {
	const steps = stepsOf(sidesOf([one(PARTY, 2), one(A, 5)]))
	const saved = { round: 2, key: 'magic:0', index: 8 }
	assert.equal(currentIndex(steps, saved, 2), 8)
	assert.equal(currentIndex(steps, saved, 3), 0)
	assert.equal(currentIndex(steps, saved, 1), 0)
	assert.equal(currentIndex(steps, undefined, 1), 0)
})

test('a side joining mid-round rolls, then the round carries on', () => {
	const saved = { round: 1, key: 'melee:-2', index: 5 }
	const before = stepsOf(sidesOf([one(PARTY, 2), one(A, 5), one(B)]))
	assert.equal(before[currentIndex(before, saved, 1)].key, 'initiative')
	const after = stepsOf(sidesOf([one(PARTY, 2), one(A, 5), one(B, 3)]))
	assert.equal(after[currentIndex(after, saved, 1)].key, 'melee:-2')
})

test('when the acting side leaves, the next side starts', () => {
	const saved = { round: 1, key: 'magic:-2', index: 4 }
	const steps = stepsOf(sidesOf([one(PARTY, 2), one(B, 3)]))
	assert.equal(steps[currentIndex(steps, saved, 1)].key, 'movement:-3')
	const last = stepsOf(sidesOf([one(A, 5)]))
	assert.equal(last[currentIndex(last, { round: 1, key: 'magic:0', index: 8 }, 1)].key, 'morale')
})

test('going back stops at declarations', () => {
	const steps = stepsOf(sidesOf([one(PARTY), one(A)], [A]))
	assert.equal(moveIndex(steps, 2, -1), 0)
	assert.equal(moveIndex(steps, 0, -1), -1)
})

test('morale: first casualty and half down for a side', () => {
	const level = down => moraleLevel({ total: 6, down })
	assert.deepEqual([0, 1, 2, 3, 5, 6].map(level), [0, 1, 1, 2, 2, 0])
	assert.equal(moraleLevel({ total: 2, down: 1 }), 2)
})

test('morale: first harmed and a quarter HP for a lone creature', () => {
	const level = hp => moraleLevel({ total: 1, down: 0, hp, max: 16 })
	assert.deepEqual([16, 15, 5, 4, 1].map(level), [0, 1, 1, 2, 2])
	assert.equal(moraleLevel({ total: 1, down: 0 }), 0)
})

test('morale: once per trigger, never after two successes or for Morale 12', () => {
	const due = { level: 1, checked: 0, passed: 0, lowest: 7 }
	assert.equal(moraleIsDue(due), true)
	assert.equal(moraleIsDue({ ...due, checked: 1 }), false)
	assert.equal(moraleIsDue({ ...due, level: 2, checked: 1 }), true)
	assert.equal(moraleIsDue({ ...due, passed: 2 }), false)
	assert.equal(moraleIsDue({ ...due, lowest: 12 }), false)
})

test('players see each other\'s declarations, not the creatures\' or hidden combatants\'', () => {
	const pc = { visible: true, actor: { hasPlayerOwner: true } }
	const creature = { visible: true, actor: { hasPlayerOwner: false } }
	assert.equal(canSeeDeclaration(pc, false), true)
	assert.equal(canSeeDeclaration({ ...pc, visible: false }, false), false)
	assert.equal(canSeeDeclaration(creature, false), false)
	assert.equal(canSeeDeclaration({ visible: true, actor: null }, false), false)
	assert.equal(canSeeDeclaration({ ...creature, isOwner: true }, false), true)
	assert.equal(canSeeDeclaration(creature, true), true)
})

test('repeated names are counted', () => {
	assert.equal(countNames(['Crookhorn', 'Knight', 'Crookhorn']), 'Crookhorn ×2, Knight')
})

test('long names are cut short after counting, so different ones stay apart', () => {
	const long = 'Lady Wilhelmina Hollyhock-Thistlewaite'
	assert.equal(countNames([`${long} I`, `${long} II`, 'Sigrid', 'Sigrid']),
		'Lady Wilhelmina Hollyho…, Lady Wilhelmina Hollyho…, Sigrid ×2')
})

test('the bar centers beside the sidebar, unless that leaves too little room', () => {
	assert.equal(roomBeside(1600, 1252), 1252)
	assert.equal(roomBeside(700, 350), 700)
	assert.equal(roomBeside(1600, undefined), 1600)
})
