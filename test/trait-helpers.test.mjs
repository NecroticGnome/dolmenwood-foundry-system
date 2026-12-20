import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeTraitAdjustments, getAllActiveTraits, isWearingHeavyArmor } from '../module/sheet/trait-helpers.js'

// Breggle Fur (https://www.dolmenwood.necroticgnome.com/rules/doku.php?id=breggle):
// +1 AC "when unarmoured or wearing Light armour". Armour bulk is stored as a word.

const armour = (bulk, { equipped = true, armorType = 'armor' } = {}) => ({ type: 'Armor', system: { bulk, equipped, armorType } })
const actor = (...items) => ({ items })

test('no armour, or light armour, is not medium or heavy', () => {
	assert.equal(isWearingHeavyArmor(actor()), false)
	assert.equal(isWearingHeavyArmor(actor(armour('none'))), false)
	assert.equal(isWearingHeavyArmor(actor(armour('light'))), false)
})

test('equipped medium or heavy armour counts', () => {
	assert.equal(isWearingHeavyArmor(actor(armour('medium'))), true)
	assert.equal(isWearingHeavyArmor(actor(armour('heavy'))), true)
})

test('unequipped armour does not count', () => {
	assert.equal(isWearingHeavyArmor(actor(armour('heavy', { equipped: false }))), false)
})

test('a shield equipped first does not hide the body armour', () => {
	assert.equal(isWearingHeavyArmor(actor(armour('none', { armorType: 'shield' }), armour('heavy'))), true)
	assert.equal(isWearingHeavyArmor(actor(armour('none', { armorType: 'shield' }), armour('light'))), false)
})

test('other item types are ignored', () => {
	assert.equal(isWearingHeavyArmor(actor({ type: 'Item', system: { bulk: 'heavy', equipped: true } })), false)
})

// Player's Book p183: a kindred-class has only its own traits, not its Kindred's.

const pack = path => JSON.parse(readFileSync(new URL(`../packs/${path}.json`, import.meta.url)))
const character = (...paths) => ({ items: paths.map(pack), system: { level: 1 } })
const elf = 'kindreds/src/Elf_a7b6b0db63831921'

test('a kindred-class ignores the traits of its kindred', () => {
	const elfClass = character(elf, 'classes/src/Elf_ce8d7dd968db07b9')
	assert.equal(computeTraitAdjustments(elfClass).magicResistance, undefined)
	assert.ok(getAllActiveTraits(elfClass).some(t => t.id === 'unearthlyBeauty'))

	const mossling = character('kindreds/src/Mossling_1b9a34393fb9d1a0', 'classes/src/Mossling_e6f0fac4bfb5d2be')
	const ids = getAllActiveTraits(mossling).map(t => t.id)
	assert.ok(ids.includes('fungalResilience'))
	assert.ok(!ids.includes('resilience'))
})

test('an ordinary class keeps the traits of its kindred', () => {
	assert.equal(computeTraitAdjustments(character(elf, 'classes/src/Enchanter_9da58069c7b2c325')).magicResistance, 2)
	assert.equal(computeTraitAdjustments(character(elf)).magicResistance, 2)
})
