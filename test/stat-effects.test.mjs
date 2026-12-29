import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeStatEffects } from '../module/sheet/stat-effects.js'

const effect = data => ({ enabled: true, target: 'ac', value: 1, effectType: 'numeric', condition: 'whenEquipped', ...data })
const saved = [
	effect({ enabled: false }),
	effect({ target: 'magic.arcane', value: 0, effectType: 'boolean' }),
	effect({ target: 'damageType', subTarget: 'longsword' })
]
// what the form submits: no enabled or effectType, and no value for an on/off effect
const form = [
	{ target: 'ac', value: 1, condition: 'whenEquipped' },
	{ target: 'magic.arcane', condition: 'whenEquipped' },
	{ target: 'damageType', value: 1, condition: 'whenEquipped' }
]

test('saving the form unchanged keeps every field', () => {
	assert.deepEqual(mergeStatEffects(saved, { ...form }), saved)
})

test('editing one effect leaves the others alone', () => {
	const result = mergeStatEffects(saved, { ...form, 0: { ...form[0], value: 3 } })
	assert.deepEqual(result, [{ ...saved[0], value: 3 }, saved[1], saved[2]])
})

test('the effect type follows the target', () => {
	const result = mergeStatEffects(saved, { 0: { target: 'magic.holy' }, 1: { target: 'magic.arcaneSlots.rank1' } })
	assert.deepEqual(result.map(e => e.effectType), ['boolean', 'numeric', 'numeric'])
	assert.equal(result[0].enabled, false)
})
