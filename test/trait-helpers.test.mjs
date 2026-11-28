import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isWearingHeavyArmor } from '../module/sheet/trait-helpers.js'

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
