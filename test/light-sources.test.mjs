import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIGHTS, findLightItems, getLight, getSpentFuel, pickLight } from '../module/dungeon-tracker/light-sources.js'

const item = (name, quantity = 1, type = 'Item') => ({ name, type, system: { quantity } })

test('light items are matched by name', () => {
	for (const name of ['Torch', 'Torch (3)', 'torches']) assert.equal(findLightItems('torch', [item(name)]).length, 1, name)
	const lanterns = ['Lantern', 'Lantern (Hooded)', 'Lantern (Bullseye)'].map(name => item(name))
	assert.deepEqual(findLightItems('lantern', [...lanterns, item('Oil Flask')]), lanterns)
	assert.deepEqual(findLightItems('torch', [item('Torch (Flaming)'), item('Torch', 1, 'Weapon'), item('Lantern')]), [])
	assert.deepEqual(findLightItems('lantern', [item('Boggle Lantern'), item('Oil Flask'), item('Torch')]), [])
})

test('the lantern lit decides the shape', () => {
	const round = { dim: 30, bright: 30, angle: 360 }
	assert.deepEqual(getLight('torch', item('Lantern (Bullseye)')), round)
	assert.deepEqual(getLight('lantern'), round)
	assert.deepEqual(getLight('lantern', item('Lantern (Hooded)')), round)
	assert.deepEqual(getLight('lantern', item('Lantern (Bullseye)')), { dim: 60, bright: 60, angle: 19 })
})

test('one torch or oil flask is spent, from the smallest stack', () => {
	const few = item('Torch', 2)
	assert.deepEqual(getSpentFuel('torch', [item('Torch (3)', 3), few]), { item: few, left: 1 })
	const oil = item('Oil Flask')
	assert.deepEqual(getSpentFuel('lantern', [item('Lantern (Hooded)'), item('Oil Flask (Burning)'), oil]), { item: oil, left: 0 })
})

test('nothing is spent without fuel', () => {
	assert.equal(getSpentFuel('lantern', [item('Lantern (Hooded)'), item('Torch')]), null)
	assert.equal(getSpentFuel('torch', []), null)
})

test('consumable oil flasks are fuel, empty stacks are not', () => {
	const oil = item('Oil Flask', 1, 'Consumable')
	assert.deepEqual(getSpentFuel('lantern', [item('Oil Flask', 0), oil]), { item: oil, left: 0 })
	assert.equal(getSpentFuel('torch', [item('Torch', 0)]), null)
	assert.deepEqual(findLightItems('torch', [item('Torch', 0)]), [])
})

test('candles are matched by name, magic ones are not', () => {
	const candles = ['Candle', 'Candle (10)', 'Candles', 'candles (10)'].map(name => item(name))
	candles.push({ ...item('Kerze (10)'), flags: { babele: { originalName: 'Candle (10)' } } })
	const others = [item('Grave Wax Candle', 1, 'Treasure'), item('Grave Wax Candle'), item('Candle', 1, 'Treasure'), item('Candle', 0), item('Torch')]
	assert.deepEqual(findLightItems('candle', [...candles, ...others]), candles)
	assert.deepEqual(findLightItems('torch', candles), [])
	assert.deepEqual(findLightItems('lantern', candles), [])
})

test('a candle casts dim light only', () => {
	assert.deepEqual(getLight('candle', item('Candle')), { dim: 5, bright: 0, angle: 360 })
})

test('lights last as long as the Player\'s Book says', () => {
	assert.deepEqual(Object.entries(LIGHTS).map(([type, { turns }]) => [type, turns]), [['torch', 6], ['lantern', 24], ['candle', 6]])
})

test('a burnt-out candle is taken from the smallest stack', () => {
	const one = item('Candle')
	const bundle = item('Candle (10)', 10)
	assert.deepEqual(getSpentFuel('candle', [bundle, item('Grave Wax Candle', 1, 'Treasure'), one]), { item: one, left: 0 })
	assert.deepEqual(getSpentFuel('candle', [bundle]), { item: bundle, left: 9 })
	assert.equal(getSpentFuel('candle', [item('Torch'), item('Oil Flask')]), null)
})

test('the last light lit shows on the token, but a candle never dims a torch or lantern', () => {
	const [torch, lantern, candle] = ['torch', 'lantern', 'candle'].map(type => ({ type }))
	assert.equal(pickLight([torch, lantern]), lantern)
	assert.equal(pickLight([lantern, torch, candle]), torch)
	assert.equal(pickLight([candle]), candle)
	assert.equal(pickLight([]), undefined)
})
