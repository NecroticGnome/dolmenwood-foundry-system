import { test } from 'node:test'
import assert from 'node:assert/strict'

// just enough Foundry for the data models to load; the maths under test is the real code
class Field {}
const actors = new Map()
globalThis.foundry = {
	data: { fields: new Proxy({}, { get: () => Field }) },
	abstract: { TypeDataModel: class {
		prepareBaseData() {} prepareDerivedData() {} 
	} },
	documents: { BaseActor: class {} }
}
let method = 'weight'
globalThis.game = { settings: { get: () => method }, actors }
const { HorseDataModel } = await import('../module/data-models.mjs')

const coins = gold => ({ copper: 0, silver: 0, gold, pellucidium: 0 })

function horse({ gold = 0, effect = 0, ...system } = {}) {
	const source = {
		speed: 80, movement: { swim: 40 }, load: 3000, saddle: 'pack', barding: false, riderType: 'none', riderActorId: '',
		hp: { max: 10 }, ac: 12, saves: { doom: 10, ray: 10, hold: 10, blast: 10, spell: 10 }, coins: coins(gold), ...system
	}
	const model = Object.assign(new HorseDataModel(), structuredClone(source))
	const items = effect ? [{ type: 'Effect', system: { enabled: true, effects: [{ target: 'speed', value: effect }], target: 'speed', value: effect } }] : []
	items.filter = Array.prototype.filter
	model.parent = { items, _source: { system: source } }
	model.prepareDerivedData()
	return model
}

test('a horse\'s final speed follows its load, without its sheet being opened', () => {
	method = 'weight'
	assert.equal(horse().final.speed, 80)
	assert.equal(horse({ gold: 3000 }).final.speed, 40) // over its load: half
	assert.equal(horse({ gold: 6000 }).final.speed, 0) // over twice its load: can't move
})

test('load added after the data was prepared counts', () => {
	const h = horse()
	h.coins.gold = 3000
	assert.equal(h.final.speed, 40)
})

test('preparing a loaded horse again does not halve its speed twice', () => {
	const h = horse({ gold: 3000 })
	assert.equal(h.final.speed, 40)
	h.prepareDerivedData()
	assert.equal(h.final.speed, 40)
})

test('speed effects add to the loaded speed, but an immovable load stays immovable', () => {
	assert.equal(horse({ gold: 3000, effect: 10 }).final.speed, 50)
	assert.equal(horse({ gold: 6000, effect: 10 }).final.speed, 0)
})

test('a linked rider\'s gear counts, in weight and slots', () => {
	const rider = { type: 'Adventurer', system: { size: 'medium', encumbranceResult: { current: 1300 } } }
	actors.set('r', rider)
	const ridden = { riderType: 'actor', riderActorId: 'r' }
	method = 'weight' // saddle 150 + rider 1700 + gear 1300 = 3150 of 3000
	assert.equal(horse(ridden).final.speed, 40)
	method = 'slots' // saddle 1 + gear 30 = 31 of 30
	rider.system.encumbranceResult = { equipped: { current: 10 }, stowed: { current: 20 }, speed: 10 }
	assert.equal(horse(ridden).final.speed, 40)
	method = 'weight'
})
