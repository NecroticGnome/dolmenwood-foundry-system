import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createChatMessage } from '../module/sheet/chat-helpers.js'

/** Fake the v13 or v14 chat API and return the mode a message was posted with. */
async function postedMode(version, userMode, options, data = {}) {
	const [settingKey, applyKey] = version === 14 ? ['messageMode', 'applyMode'] : ['rollMode', 'applyRollMode']
	let applied
	globalThis.game = {
		settings: {
			settings: new Map([[`core.${settingKey}`, {}]]),
			get: (scope, key) => key === settingKey ? userMode : undefined
		}
	}
	globalThis.ChatMessage = {
		[applyKey]: (data, mode) => {
			applied = mode
		},
		create: async data => data
	}
	await createChatMessage(data, options)
	return applied
}

test('messages follow the user\'s roll mode', async () => {
	assert.equal(await postedMode(13, 'publicroll'), 'publicroll')
	assert.equal(await postedMode(14, 'public'), 'public')
})

test('blind overrides the user\'s roll mode, with each version\'s name', async () => {
	assert.equal(await postedMode(13, 'publicroll', { blind: true }), 'blindroll')
	assert.equal(await postedMode(14, 'self', { blind: true }), 'blind')
})

test('only public messages keep their style', async () => {
	for (const [version, mode, kept] of [[13, 'publicroll', true], [13, 'gmroll', false], [14, 'public', true], [14, 'ic', true], [14, 'gm', false]]) {
		const data = { style: 1 }
		await postedMode(version, mode, {}, data)
		assert.equal('style' in data, kept, `v${version} ${mode}`)
	}
})

test('GM-only hides a public roll, but keeps a more private mode', async () => {
	assert.equal(await postedMode(13, 'publicroll', { gmOnly: true }), 'gmroll')
	assert.equal(await postedMode(14, 'public', { gmOnly: true }), 'gm')
	assert.equal(await postedMode(14, 'self', { gmOnly: true }), 'self')
	assert.equal(await postedMode(14, 'public', { gmOnly: false }), 'public')
})
