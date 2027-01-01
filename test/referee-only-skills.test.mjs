import test from 'node:test'
import assert from 'node:assert/strict'

// any class or namespace the modules read from foundry while loading
const stub = new Proxy(class {}, { get: (target, key) => key === 'prototype' ? target.prototype : stub })
const settings = {}
let interactive, mode
globalThis.foundry = stub
globalThis.Roll = class {
	dice = [{ results: [{ result: 4 }] }]
	total = 4
	async evaluate(options) {
		interactive = options.allowInteractive
	}
	async toAnchor() {
		return { outerHTML: '' }
	}
}
globalThis.CONST = { CHAT_MESSAGE_STYLES: {} }
globalThis.CONFIG = { sounds: {} }
globalThis.ChatMessage = {
	getSpeaker: () => ({}),
	applyRollMode: (_data, rollMode) => {
		mode = rollMode
	},
	create: async () => {}
}
globalThis.game = {
	i18n: { localize: k => k, format: k => k },
	settings: { settings: new Map(), get: (_scope, key) => key === 'rollMode' ? 'publicroll' : settings[key] }
}
const { performSkillCheck } = await import('../module/sheet/roll-handlers.js')

const isBlind = async (skillKey, customName) => {
	await performSkillCheck({ system: { final: { skills: {} } } }, skillKey, 5, 0, null, customName)
	// a blind roll never offers manual dice entry
	assert.equal(interactive, mode !== 'blindroll')
	return mode === 'blindroll'
}

test('listed custom skills are blind, ignoring case and spaces', async () => {
	Object.assign(settings, { refereeOnlyChecks: true, refereeOnlyCustomSkills: 'Herbalism,  fortune telling , ' })
	assert.ok(await isBlind('custom_1', 'Herbalism'))
	assert.ok(await isBlind('custom_1', ' Fortune Telling '))
	assert.ok(await isBlind('listen', null))
	assert.ok(!await isBlind('custom_1', 'Cooking'))
	assert.ok(!await isBlind('survival', null))
	assert.ok(!await isBlind('survival', ''))
})

test('no check is blind while Referee-Only Checks is off', async () => {
	Object.assign(settings, { refereeOnlyChecks: false, refereeOnlyCustomSkills: 'Herbalism' })
	assert.ok(!await isBlind('custom_1', 'Herbalism'))
	assert.ok(!await isBlind('listen', null))
})

test('an empty list leaves custom skills as they were', async () => {
	Object.assign(settings, { refereeOnlyChecks: true, refereeOnlyCustomSkills: '' })
	assert.ok(!await isBlind('custom_1', 'Herbalism'))
	assert.ok(await isBlind('search', null))
})
