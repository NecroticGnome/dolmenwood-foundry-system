import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findLightItems, getLight, getSpentFuel } from '../module/dungeon-tracker/light-sources.js'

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
