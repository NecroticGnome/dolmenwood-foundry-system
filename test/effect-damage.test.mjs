import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getEffectDamage, getEffectFieldsForActor, getEffectListData } from '../module/effect-fields.js'
import { tickRoundEffects } from '../module/combat/round-effects.js'

globalThis.Roll = { validate: f => /^[\d d+-]+$/.test(f) }
globalThis.game = { i18n: { localize: k => k } }

test('effect damage adds flat bonuses and the dice that fit the attack', () => {
	const final = {
		damage: 1, damageMelee: 2, damageMissile: -4, weaponTypeDamage: { longsword: 1 },
		damageDice: [
			{ target: 'damage', dice: '1d4' },
			{ target: 'damageMelee', dice: '-1d6' },
			{ target: 'damageMissile', dice: '1d8' },
			{ target: 'damageType', subTarget: 'longsword', dice: '2d6' },
			{ target: 'damage', dice: 'fire' }
		]
	}
	assert.equal(getEffectDamage(final, 'melee', 'longsword'), ' + 4 + 1d4 - 1d6 + 2d6')
	assert.equal(getEffectDamage(final, 'missile', 'longbow'), ' - 3 + 1d4 + 1d8')
	assert.equal(getEffectDamage({ damage: 0, damageDice: [{ target: 'damage', dice: '2d6' }] }), ' + 2d6')
	assert.equal(getEffectDamage(undefined), '')
})

test('the effects list shows dice', () => {
	const label = (value, dice) => getEffectListData({ target: 'damage', value, dice, effectType: 'numeric' }).valueLabel
	assert.equal(label(0, '2d6'), '+2d6')
	assert.equal(label(1, '2d6'), '+1 +2d6')
	assert.equal(label(-1, ''), '-1')
})

test('round effects count down once per actor, expire, and count back up', async () => {
	const effect = (id, durationValue, extra) => ({ id, type: 'Effect', system: { enabled: true, duration: 'rounds', durationValue, ...extra } })
	const calls = []
	const actor = {
		items: [effect('a', 3), effect('b', 1), effect('off', 3, { enabled: false }), effect('t', 3, { duration: 'turns' })],
		updateEmbeddedDocuments: (_, u) => calls.push(u), deleteEmbeddedDocuments: (_, ids) => calls.push(ids)
	}
	const combatants = [{ actor }, { actor }, { actor: null }]
	await tickRoundEffects(combatants, 1)
	assert.deepEqual(calls.splice(0), [[{ _id: 'a', 'system.durationValue': 2 }], ['b']])
	await tickRoundEffects(combatants, -1)
	assert.deepEqual(calls, [[{ _id: 'a', 'system.durationValue': 4 }, { _id: 'b', 'system.durationValue': 2 }]])
})

test('creatures are not offered weapon-type effects, which their attacks can\'t use', () => {
	const fields = Object.keys(getEffectFieldsForActor('Creature').combat.fields)
	assert.deepEqual(fields, ['hp.max', 'ac', 'attack', 'damage'])
})
