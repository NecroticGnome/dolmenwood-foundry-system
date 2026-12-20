import { test } from 'node:test'
import assert from 'node:assert/strict'
import { castItemSpell, itemSpellsUpdate, spendCharge, useItem } from '../module/sheet/item-spells.js'

test('a scroll has a charge for each spell, unless its charges were changed', () => {
	const update = (type, max, value, before, after) =>
		itemSpellsUpdate({ type, system: { charges: { max, value }, spells: Array(before).fill({}) } }, Array(after).fill({}))['system.charges']
	assert.deepEqual(update('Consumable', 0, 0, 0, 1), { max: 1, value: 0 })
	assert.deepEqual(update('Consumable', null, 3, 0, 1), { max: 1, value: 0 })
	assert.deepEqual(update('Consumable', 1, 0, 1, 2), { max: 2, value: 0 })
	assert.deepEqual(update('Consumable', 2, 2, 2, 1), { max: 1, value: 1 })
	assert.equal(update('Consumable', 10, 0, 1, 2), undefined)
	assert.equal(update('Consumable', 0, 0, 1, 2), undefined)
	assert.equal(update('Treasure', 0, 0, 0, 1), undefined)
})

test('a double-click casts once', async () => {
	let cards = 0
	globalThis.game = {
		i18n: { localize: k => k, format: k => k },
		settings: { settings: new Map(), get: () => 'publicroll' }
	}
	globalThis.CONST = { CHAT_MESSAGE_STYLES: {} }
	globalThis.ChatMessage = { getSpeaker: () => ({}), applyRollMode: () => {}, create: async () => {
		cards++
	} }
	const item = {
		uuid: 'Item.wand',
		system: { charges: { max: 3, value: 0 }, spells: [{ type: 'Spell', system: {} }] },
		update: async data => {
			item.system.charges.value = data['system.charges.value']
		}
	}
	const cast = () => castItemSpell({ system: {} }, item, 0)

	await Promise.all([cast(), cast()])
	assert.deepEqual([cards, item.system.charges.value], [1, 1])

	await cast()
	assert.deepEqual([cards, item.system.charges.value], [2, 2])
})

test('the last charge empties or removes only one of a stack', async () => {
	const calls = []
	const spend = system => spendCharge({
		system,
		toObject: () => structuredClone({ _id: 'x', system }),
		actor: { createEmbeddedDocuments: async (_, [data]) => calls.push(data) },
		delete: async () => calls.push('delete'),
		update: async data => calls.push(data)
	})
	const charges = { max: 3, value: 2 }
	const next = { 'system.quantity': 2, 'system.charges.value': 0 }
	await spend({ quantity: 1, charges, removeWhenEmpty: true })
	await spend({ quantity: 3, charges, removeWhenEmpty: true })
	await spend({ quantity: 3, charges })
	await spend({ quantity: 3, charges: { max: 3, value: 1 } })
	assert.deepEqual(calls, ['delete', next, next, { system: { quantity: 1, charges: { max: 3, value: 3 } } }, { 'system.charges.value': 2 }])
})

test('an item without charges casts without limit', async () => {
	let cards = 0
	globalThis.ChatMessage.create = async () => {
		cards++
	}
	const item = { uuid: 'Item.ring', system: { charges: { max: 0, value: 0 }, spells: [{ type: 'Spell', system: {} }] } }
	await castItemSpell({ system: {} }, item, 0)
	await castItemSpell({ system: {} }, item, 0)
	assert.equal(cards, 2)
})

test('only the last charge removes an item, and only when it is set to', async () => {
	const calls = []
	const cast = (value, removeWhenEmpty) => castItemSpell({ system: {} }, {
		uuid: 'Item.rod',
		system: { charges: { max: 3, value }, spells: [{ type: 'Spell', system: {} }], removeWhenEmpty },
		delete: async () => calls.push('delete'),
		update: async data => calls.push(data['system.charges.value'])
	}, 0)
	await cast(1, true)
	await cast(2, true)
	await cast(2, false)
	assert.deepEqual(calls, [2, 'delete', 3])
})

test('using an item posts it, and uses a charge only if it has charges', async () => {
	let cards = 0
	const warnings = []
	globalThis.game = { i18n: { localize: k => k, format: k => k }, settings: { settings: new Map(), get: () => 'publicroll' } }
	globalThis.ui = { notifications: { warn: m => warnings.push(m) } }
	globalThis.CONST = { CHAT_MESSAGE_STYLES: {} }
	globalThis.ChatMessage = { getSpeaker: () => ({}), applyRollMode: () => {}, create: async () => {
		cards++
	} }
	const calls = []
	const item = (charges, quantity = 1) => ({
		name: 'Potion',
		system: { charges, quantity, effects: '' },
		update: async data => calls.push(data),
		delete: async () => calls.push('delete')
	})
	await useItem({}, item({ max: null, value: 0 }))
	await useItem({}, item({ max: 2, value: 0 }))
	await useItem({}, item({ max: 2, value: 2 }))
	assert.deepEqual([cards, calls, warnings], [2, [{ 'system.charges.value': 1 }], ['DOLMEN.Magic.Items.NoCharges']])
})
