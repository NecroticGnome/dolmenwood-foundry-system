/* global game */
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.CONST = { TOKEN_DISPOSITIONS: { FRIENDLY: 1, NEUTRAL: 0, HOSTILE: -1, SECRET: -2 } }
globalThis.Combatant = class {}
let enabled = true
globalThis.game = { user: { isGM: true }, settings: { get: () => enabled } }
const { readRound, recordSurprise, recordMorale, recordCheck, followTurn, forgetRound, rollsAtRoundStart } = await import('../module/combat/combat-phases.js')

const PARTY = 0
const A = -2
const D = -1

function member(dispositionGroup, data = {}) {
	return {
		dispositionGroup, initiative: null, isDefeated: false, visible: true, isOwner: true, declaration: null,
		actor: { system: { morale: dispositionGroup === PARTY ? undefined : 7, hp: { value: 4, max: 4 } } },
		getFlag: () => undefined, ...data
	}
}

function makeCombat(members, flags = {}, round = 1) {
	const combatants = [...members]
	combatants.contents = members
	return {
		round, combatants, updates: [],
		getFlag: (_scope, key) => flags[key],
		update(data) {
			this.updates.push(data.flags.dolmenwood)
		}
	}
}

const down = { isDefeated: true }

test('nothing is recorded with the setting off, or by a player', async () => {
	const combat = makeCombat([member(PARTY), member(A), member(A, down)])
	const recordAll = async () => {
		await recordCheck(combat, 'distance')
		await recordSurprise(combat, { friendly: { surprised: true }, hostile: { surprised: true } })
		await recordMorale(combat, true, { groupId: A })
	}
	enabled = false
	await recordAll()
	enabled = true
	game.user.isGM = false
	await recordAll()
	game.user.isGM = true
	assert.deepEqual(combat.updates, [])
	await recordAll()
	assert.equal(combat.updates.length, 3)
})

test('Group A\'s surprise roll is for the only group facing the party', async () => {
	const result = { friendly: { surprised: false }, hostile: { surprised: true } }
	const two = makeCombat([member(PARTY), member(D)])
	await recordSurprise(two, result)
	assert.deepEqual(two.updates[0].surprised, { [PARTY]: false, [D]: true })
	const three = makeCombat([member(PARTY), member(D), member(A)])
	await recordSurprise(three, result)
	assert.deepEqual(three.updates[0].surprised, { [PARTY]: false, [A]: true })
})

test('surprise lasts for the first round only', () => {
	const members = [member(PARTY), member(A)]
	const surprised = round => readRound(makeCombat(members, { surprised: { [A]: true, [PARTY]: false } }, round)).sides.find(s => s.id === A).surprised
	assert.equal(surprised(1), true)
	assert.equal(surprised(2), false)
})

test('a surprised side has nothing to declare', () => {
	const members = [member(PARTY), member(A)]
	assert.deepEqual(readRound(makeCombat(members, { surprised: { [A]: true, [PARTY]: false } })).declarers, [members[0]])
})

test('a side is hidden from players until one of its members can be seen', () => {
	const sides = members => readRound(makeCombat(members)).sides.find(s => s.id === A).visible
	assert.equal(sides([member(PARTY), member(A, { visible: false })]), false)
	assert.equal(sides([member(PARTY), member(A, { visible: false }), member(A)]), true)
})

test('a morale check is recorded for the side that needed it', async () => {
	const members = [member(PARTY), member(A), member(A), member(A, down), member(D), member(D)]
	const combat = makeCombat(members, { morale: { [A]: { level: 0, passed: 1 } } })
	assert.deepEqual(readRound(combat).due.map(s => s.id), [A])
	await recordMorale(combat, true, { morale: 7 })
	assert.deepEqual(combat.updates, [{ morale: { [A]: { level: 1, passed: 2 } } }])
	await recordMorale(combat, false, { groupId: D })
	assert.deepEqual(combat.updates[1], { morale: { [D]: { level: 0, passed: 0 } } })
})

test('the party never checks morale', () => {
	assert.deepEqual(readRound(makeCombat([member(PARTY), member(PARTY, down), member(A)])).due, [])
})

/** A combat where the turn has just passed from one member to another. */
function turnPassed(from, to, flags = {}) {
	const members = [member(A, { initiative: 5 }), member(A, { initiative: 5 }), member(PARTY, { initiative: 2 })]
	const combat = makeCombat(members, flags)
	combat.combatants.get = i => members[i]
	combat.previous = { combatantId: from }
	combat.combatant = members[to]
	return combat
}

test('the bar follows the tracker to another side, once, from the active GM', async () => {
	game.user.isActiveGM = true
	const phase = key => ({ phase: { round: 1, key, index: 2 } })
	const follow = async (combat, changed = { turn: 1 }, options = { direction: 1 }) => {
		await followTurn(combat, changed, options)
		return combat.updates[0]?.phase.key
	}
	assert.equal(await follow(turnPassed(1, 2, phase('missile:-2'))), 'movement:0')
	assert.equal(await follow(turnPassed(2, 1, phase('magic:0')), { turn: 1 }, { direction: -1 }), 'melee:-2')
	assert.equal(await follow(turnPassed(0, 1, phase('missile:-2'))), undefined, 'same side')
	assert.equal(await follow(turnPassed(1, 2, phase('missile:-2')), { turn: 0 }, {}), undefined, 'the bar, or a roll')
	assert.equal(await follow(turnPassed(1, 2, phase('missile:-2')), { turn: 0, round: 2 }), undefined, 'new round')
	enabled = false
	assert.equal(await follow(turnPassed(1, 2, phase('missile:-2'))), undefined, 'setting off')
	enabled = true
	game.user.isActiveGM = false
	assert.equal(await follow(turnPassed(1, 2, phase('missile:-2'))), undefined, 'another client')
})

test('initiative rolls at the start of a round only with the bar off', () => {
	enabled = false
	assert.deepEqual(['keep', 'reset', 'reroll'].map(rollsAtRoundStart), [false, false, true])
	enabled = true
	assert.equal(rollsAtRoundStart('reroll'), false)
})

test('starting a round again begins at declarations; a round not seen before writes nothing', async () => {
	const cleared = []
	const again = round => {
		const combat = makeCombat([member(A), member(PARTY)], { phase: { round, key: 'morale', index: 9 } })
		combat.updateEmbeddedDocuments = async (type, updates) => cleared.push(...updates)
		return combat
	}
	const fresh = again(0)
	await forgetRound(fresh)
	assert.deepEqual([fresh.updates.length, cleared.length], [0, 0])
	const seen = again(1)
	await forgetRound(seen)
	assert.deepEqual(seen.updates, [{ phase: null }])
	assert.deepEqual(cleared.map(u => u.flags.dolmenwood.declaredRound), [null, null])
})
