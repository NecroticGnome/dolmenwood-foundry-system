/* global game */
import test from 'node:test'
import assert from 'node:assert/strict'
import { sortMembers, moveMember } from '../module/party/party-rules.js'
import { memberActors, reorderMember, sortMembersByName, confirmRemoveMember } from '../module/party/party.js'

const actor = (id, type = 'Adventurer', retainer = false) => ({ id, name: id, type, system: { retainer } })
const all = [actor('Goblin', 'Creature'), actor('Dun', 'Horse'), actor('cob', 'Adventurer', true), actor('Bryony'), actor('ash'), actor('Wren', 'Adventurer', true)]

function makeParty(manualOrder = false) {
	const party = {
		name: 'The Party',
		_source: { system: { members: [...all.map(a => a.id), 'deleted'], manualOrder } },
		async update(changes) {
			for (const [key, value] of Object.entries(changes)) this._source.system[key.replace('system.', '')] = value
		}
	}
	globalThis.game = {
		actors: new Map(all.map(a => [a.id, a])),
		user: { isGM: true },
		i18n: { lang: 'en', localize: k => k, format: k => k }
	}
	return party
}
const order = party => memberActors(party).map(a => a.id).join(' ')

test('members sort by name: players, then retainers, then mounts, then creatures', () => {
	assert.deepEqual(sortMembers(all, 'en').map(a => a.id), ['ash', 'Bryony', 'cob', 'Wren', 'Dun', 'Goblin'])
	assert.equal(all[0].id, 'Goblin') // the list given isn't changed
	assert.equal(order(makeParty()), 'ash Bryony cob Wren Dun Goblin')
})

test('a member moves to either side of another', () => {
	const ids = ['a', 'b', 'c', 'd']
	assert.deepEqual(moveMember(ids, 'a', 'c', true), ['b', 'c', 'a', 'd'])
	assert.deepEqual(moveMember(ids, 'a', 'c', false), ['b', 'a', 'c', 'd'])
	assert.deepEqual(moveMember(ids, 'd', 'a', false), ['d', 'a', 'b', 'c'])
	assert.deepEqual(moveMember(ids, 'b', null, true), ['a', 'c', 'd', 'b']) // empty space: to the end
	assert.deepEqual(moveMember(ids, 'a', 'a', true), ids)
	assert.deepEqual(moveMember(ids, 'nobody', 'a', true), ids)
})

test('dragging keeps the GM\'s order until it is sorted again', async () => {
	const party = makeParty()
	await reorderMember(party, 'ash', 'ash', true)
	assert.equal(party._source.system.manualOrder, false) // dropped where it was: nothing to keep
	await reorderMember(party, 'Dun', 'ash', false)
	assert.equal(order(party), 'Dun ash Bryony cob Wren Goblin')
	await sortMembersByName(party)
	assert.equal(order(party), 'ash Bryony cob Wren Dun Goblin')
	game.user.isGM = false
	await reorderMember(party, 'Dun', 'ash', false)
	assert.equal(order(party), 'ash Bryony cob Wren Dun Goblin')
})

test('a member is removed only when the GM confirms', async () => {
	const party = makeParty()
	let answer = false
	globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { DialogV2: { confirm: async () => answer } } } }
	await confirmRemoveMember(party, all[4])
	assert.match(order(party), /ash/)
	answer = true
	await confirmRemoveMember(party, all[4])
	assert.doesNotMatch(order(party), /ash/)
})
