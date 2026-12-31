import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findBundle, matchesName, playerOptionPacks } from '../module/utils/original-names.js'
import { findLightItems, getLight, getSpentFuel } from '../module/dungeon-tracker/light-sources.js'
import { getAmmoType } from '../module/sheet/ammunition.js'

const item = (name, originalName, pack = null) => ({
	name, pack, type: 'Item', system: { quantity: 2 }, flags: originalName ? { babele: { originalName } } : {}
})

test('a name matches as it is or as it was before translation', () => {
	assert.ok(matchesName(item('Torch'), /^torch$/i))
	assert.ok(matchesName(item(' Torcia ', ' Torch '), /^torch$/i))
	assert.ok(!matchesName(item('Torcia'), /^torch$/i))
})

test('translated torches, lanterns and oil flasks still work', () => {
	const torch = item('Torcia', 'Torch (3)')
	const lantern = item('Lanterna cieca', 'Lantern (Bullseye)')
	const oil = item('Fiasca d\'olio', 'Oil Flask')
	assert.deepEqual(findLightItems('torch', [torch, lantern, oil]), [torch])
	assert.deepEqual(findLightItems('lantern', [torch, lantern, oil]), [lantern])
	assert.equal(getLight('lantern', lantern).angle, 19)
	assert.equal(getSpentFuel('lantern', [lantern, oil]).item, oil)
})

test('translated ammunition is known, by its current name first', () => {
	assert.equal(getAmmoType(item('Freccia', 'Arrow (20)')), 'arrow')
	assert.equal(getAmmoType(item('Dardo', 'Quarrel (20)')), 'quarrel')
	assert.equal(getAmmoType(item('Quarrel', 'Arrow (20)')), 'quarrel')
	assert.equal(getAmmoType(item('Corda', 'Rope')), null)
})

const COUNT = /\s*\((\d+)\)\s*$/
const BAG = /\s*\(Bag of (\d+)\)\s*$/i

test('bundles are split by name, or by original name from a compendium', () => {
	assert.deepEqual(findBundle(item('Arrow (20)'), COUNT), { count: 20, name: 'Arrow', originalName: undefined })
	assert.deepEqual(findBundle(item('Freccia (20)', 'Arrow (20)'), COUNT), { count: 20, name: 'Freccia', originalName: 'Arrow' })
	assert.deepEqual(findBundle(item('Triboli (Sacchetto da 20)', 'Caltrops (Bag of 20)', 'mod.items'), BAG),
		{ count: 20, name: 'Triboli', originalName: 'Caltrops' })
	assert.deepEqual(findBundle(item('Fascio di frecce', 'Arrow (20)', 'mod.items'), COUNT),
		{ count: 20, name: 'Fascio di frecce', originalName: 'Arrow' })
	assert.equal(findBundle(item('Triboli (Sacchetto da 20)', 'Caltrops (Bag of 20)', 'mod.items'), COUNT), null)
	assert.equal(findBundle(item('Rope'), COUNT), null)
})

test('an already split bundle is not split again', () => {
	assert.equal(findBundle(item('Freccia', 'Arrow (20)'), COUNT), null)
})

test('player option packs are found under a translated label', () => {
	const pack = (type, label, originalLabel) => ({ metadata: { type, label, originalLabel } })
	const packs = [pack('Item', 'New Player Options'), pack('Item', 'Nuove opzioni', 'New Player Options')]
	globalThis.game = { packs: [...packs, pack('Actor', 'New Player Options'), pack('Item', 'Items')] }
	assert.deepEqual(playerOptionPacks(), packs)
})
