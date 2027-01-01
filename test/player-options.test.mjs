import test from 'node:test'
import assert from 'node:assert/strict'
import { buildKindredChoices, getPlayerOptions, playerOptionName } from '../module/utils/choices.js'

const translations = { 'DOLMEN.Kindreds.elf': 'Elf', 'DOLMEN.Classes.elf': 'Elf', 'DOLMEN.Classes.thief': 'Thief' }
const kindred = (kindredId, name) => ({ type: 'Kindred', name, system: { kindredId } })
const cls = (classId, name, requiredKindred = '') => ({ type: 'Class', name, system: { classId, requiredKindred } })
const pack = (index, label) => ({ metadata: { type: 'Item', label }, getIndex: async () => index })

const packs = new Map([
	['dolmenwood.kindreds', pack([kindred('elf', 'System Elf')], 'Kindreds')],
	['dolmenwood.classes', pack([cls('thief', 'Thief'), cls('elf', 'Elf', 'elf')], 'Classes')],
	['mod.options', pack([kindred('elf', 'Module Elf'), kindred('goblin', 'Goblin'), cls('witch', 'Witch')], 'New Player Options')],
	['mod.other', pack([kindred('hidden', 'Hidden')], 'Other Items')]
])
packs.filter = fn => [...packs.values()].filter(fn)
globalThis.game = {
	i18n: { localize: key => translations[key] ?? key },
	packs,
	items: [kindred('goblin', 'World Goblin'), kindred('bogling', 'Bogling'), kindred('', 'No id'), cls('goblin', 'Goblin', 'goblin')]
}

test('kindreds come from the system, then option packs, then the world', async () => {
	assert.deepEqual(await buildKindredChoices(), { bogling: 'Bogling', elf: 'Elf', goblin: 'Goblin' })
})

test('a kindred that is not found stays selectable', async () => {
	assert.equal((await buildKindredChoices('gone')).gone, 'gone')
	assert.equal((await buildKindredChoices('goblin')).goblin, 'Goblin')
	assert.ok(!('' in await buildKindredChoices('')))
})

test('classes know whether they are kindred-classes', async () => {
	assert.deepEqual((await getPlayerOptions('Class')).map(o => [o.id, o.label, o.isKindredClass]),
		[['elf', 'Elf', true], ['goblin', 'Goblin', true], ['thief', 'Thief', false], ['witch', 'Witch', false]])
})

test('custom kindreds and classes go by their own name, not a raw key', () => {
	assert.equal(playerOptionName('Kindred', 'elf', 'x'), 'Elf')
	assert.equal(playerOptionName('Class', 'witch', 'Witch'), 'Witch')
})
