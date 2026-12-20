import { test } from 'node:test'
import assert from 'node:assert/strict'
import { affectsParty } from '../module/party/party.js'

test('a change matters to a party when it is to a member, or to a member horse\'s rider', () => {
	const ash = { id: 'ash', type: 'Adventurer', system: {} }
	const horse = { id: 'dun', type: 'Horse', system: { riderType: 'actor', riderActorId: 'wren' } }
	globalThis.game = { actors: new Map([['ash', ash], ['dun', horse]]) }
	const party = { _source: { system: { members: ['ash', 'dun', 'deleted'] } } }
	assert.equal(affectsParty(party, ash), true)
	assert.equal(affectsParty(party, { id: 'wren' }), true) // rides a member horse
	assert.equal(affectsParty(party, { id: 'goblin' }), false)
	assert.equal(affectsParty(party, { id: 'deleted' }), true) // just deleted, still in the roster
	horse.system.riderType = 'none' // the old rider's id is kept, but they no longer count
	assert.equal(affectsParty(party, { id: 'wren' }), false)
	assert.equal(affectsParty(null, ash), false)
})
