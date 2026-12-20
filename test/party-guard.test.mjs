/* global game */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerPartyGuard } from '../module/party/party-guard.js'

const hooks = {}
globalThis.Hooks = { on: (name, fn) => Object.assign(hooks, { [name]: fn }) }
globalThis.ui = { notifications: { warn() {} } }
globalThis.game = { user: { isGM: false } }
registerPartyGuard()

const party = { type: 'Party' }

test('players cannot add, change or delete stash items; GMs can', () => {
	for (const hook of ['preCreateItem', 'preUpdateItem', 'preDeleteItem']) {
		game.user.isGM = false
		assert.equal(hooks[hook]({ parent: party }), false, hook)
		assert.notEqual(hooks[hook]({ parent: { type: 'Adventurer' } }), false, hook)
		game.user.isGM = true
		assert.notEqual(hooks[hook]({ parent: party }), false, hook)
	}
})

test('players may write the notes but not the stash coins', () => {
	game.user.isGM = false
	assert.notEqual(hooks.preUpdateActor(party, { system: { description: 'Hi' } }), false)
	assert.equal(hooks.preUpdateActor(party, { system: { coins: { gold: 9 } } }), false)
})
