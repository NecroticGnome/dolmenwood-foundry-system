import test from 'node:test'
import assert from 'node:assert/strict'

// any class or namespace the modules read from foundry while loading
const stub = new Proxy(class {}, { get: (target, key) => key === 'prototype' ? target.prototype : stub })
let dieResult = 1
let setting = true
globalThis.foundry = stub
globalThis.Actor = class {
	async update(data) {
		Object.assign(this.changes, data) 
	}
	async createEmbeddedDocuments() {}
}
globalThis.Roll = class {
	async evaluate() {
		this.total = dieResult; return this 
	}
	async toAnchor() {
		return { outerHTML: '' } 
	}
}
globalThis.CONST = { CHAT_MESSAGE_STYLES: {} }
globalThis.ChatMessage = { getSpeaker: () => ({}), applyRollMode() {}, create: async () => {} }
globalThis.game = {
	i18n: { localize: k => k, format: k => k },
	settings: { settings: new Map(), get: (_scope, key) => key === 'autoRollCharacter' ? setting : 'publicroll' },
	packs: new Map([['dolmenwood.kindreds', {
		getIndex: async () => [{ _id: 'x', system: { kindredId: 'human' } }],
		getDocument: async () => ({ system: {}, toObject: () => ({}) })
	}]])
}
const { default: DolmenActor } = await import('../module/dolmen-actor.js')

const makeActor = ({ level = 1, con = 0, bonus = 0, cls = true } = {}) => Object.assign(new DolmenActor(), {
	changes: {},
	system: {
		level, hp: { value: 10, max: 10 }, abilities: { constitution: { mod: con } },
		final: { hp: { max: 10 + bonus }, abilities: { constitution: { mod: con } } }
	},
	getClassItem: () => cls ? { system: { hitDice: { die: '1d6' } } } : null,
	getKindredItem: () => null
})

test('level 1 hit points are the hit die + CON, minimum 1', async () => {
	dieResult = 5
	const actor = makeActor({ con: 2 })
	assert.deepEqual(await actor.rollHitPoints(), { hp: 7, die: 5 })
	assert.deepEqual(actor.changes, { 'system.hp.max': 7, 'system.hp.value': 7 })
	dieResult = 3
	assert.deepEqual(await makeActor({ con: -3 }).rollHitPoints(), { hp: 1, die: 3 })
})

test('current hit points include a bonus to the maximum', async () => {
	dieResult = 4
	const actor = makeActor({ bonus: 2 })
	await actor.rollHitPoints()
	assert.deepEqual(actor.changes, { 'system.hp.max': 4, 'system.hp.value': 6 })
})

test('no hit point roll above level 1 or without a class', async () => {
	for (const options of [{ level: 2 }, { cls: false }]) {
		const actor = makeActor(options)
		assert.equal(await actor.rollHitPoints(), null)
		assert.deepEqual(actor.changes, {})
	}
})

test('setKindred rolls details with the setting on, unless autoRoll is false', async () => {
	const rolls = async (on, options) => {
		setting = on
		let count = 0
		const actor = Object.assign(makeActor(), { rollCharacteristics: async () => {
			count++ 
		} })
		await actor.setKindred('human', options)
		return count
	}
	assert.equal(await rolls(true), 1)
	assert.equal(await rolls(true, { autoRoll: false }), 0)
	assert.equal(await rolls(false), 0)
})
