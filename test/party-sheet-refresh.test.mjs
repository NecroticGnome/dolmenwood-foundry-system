import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerPartySheetRefresh, refreshPartySheetHeaders } from '../module/party/party.js'

test('open party sheets redraw their member cards when an actor or its gear changes', () => {
	const hooks = {}
	let redraws = 0
	globalThis.Hooks = {
		on: (name, fn) => {
			const before = hooks[name]
			hooks[name] = (...args) => {
				before?.(...args)
				fn(...args)
			}
		}
	}
	// one open party sheet among other windows
	globalThis.foundry = { applications: { instances: new Map([
		['party', { refreshMembers: () => redraws++ }],
		['other', {}]
	]) } }
	registerPartySheetRefresh()

	for (const hook of ['updateActor', 'deleteActor']) hooks[hook]({})
	assert.equal(redraws, 2)
	for (const hook of ['createItem', 'updateItem', 'deleteItem']) hooks[hook]({ isEmbedded: true })
	assert.equal(redraws, 5)
	hooks.updateItem({ isEmbedded: false }) // a world item is nobody's gear
	assert.equal(redraws, 5)
})

test('every open party sheet redraws its header when the active party may have changed', () => {
	const hooks = {}
	const redrawn = []
	const sheet = name => ({ refreshMembers: () => {}, refreshHeader: () => redrawn.push(name) })
	globalThis.Hooks = {
		on: (name, fn) => {
			const before = hooks[name]
			hooks[name] = (...args) => {
				before?.(...args)
				fn(...args)
			}
		}
	}
	globalThis.foundry = { applications: { instances: new Map([['a', sheet('a')], ['b', sheet('b')], ['other', {}]]) } }
	refreshPartySheetHeaders()
	assert.deepEqual(redrawn, ['a', 'b'])

	registerPartySheetRefresh()
	redrawn.length = 0
	hooks.deleteActor({ type: 'Party' }) // the one left may now be the active one
	hooks.createActor({ type: 'Party' })
	assert.deepEqual(redrawn, ['a', 'b', 'a', 'b'])
	hooks.createActor({ type: 'Adventurer' })
	assert.equal(redrawn.length, 4)
})
