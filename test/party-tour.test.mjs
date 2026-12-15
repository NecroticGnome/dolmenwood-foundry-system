import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PARTY_TOUR_STEPS, examplePartyData } from '../module/party/party-tour-steps.js'

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url)))
const system = JSON.parse(readFileSync(new URL('../system.json', import.meta.url)))
const text = key => key.split('.').reduce((o, k) => o?.[k], lang)

test('every step of the party tour has its text, and a known tab', () => {
	assert.ok(PARTY_TOUR_STEPS.length)
	for (const step of PARTY_TOUR_STEPS) {
		assert.equal(typeof text(step.title), 'string', step.title)
		assert.equal(typeof text(step.content), 'string', step.content)
		assert.ok([undefined, 'members', 'stash', 'notes'].includes(step.tab), step.id)
	}
	assert.equal(new Set(PARTY_TOUR_STEPS.map(s => s.id)).size, PARTY_TOUR_STEPS.length)
})

test('the example party has named members of each kind, gear, coins and XP', () => {
	const { party, members } = examplePartyData(key => {
		assert.equal(typeof text(key), 'string', key)
		return text(key)
	})
	assert.deepEqual([...new Set(members.map(m => m.type))].sort(), ['Adventurer', 'Creature', 'Horse'])
	assert.ok(members.some(m => m.system.retainer))
	for (const { type } of [party, ...members]) assert.ok(system.documentTypes.Actor[type], type)
	for (const { type } of party.items) assert.ok(system.documentTypes.Item[type], type)
	assert.ok(party.system.xpPool > 0 && party.system.coins.gold > 0 && party.items.length)
})
