import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ITEM_SPELLS_TOUR_STEPS, exampleAdventurerData } from '../module/item-spells-tour-steps.js'

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url)))
const text = key => key.split('.').reduce((o, k) => o?.[k], lang)

test('the magic items tour has its text and example items', () => {
	for (const { title, content } of ITEM_SPELLS_TOUR_STEPS)
		for (const key of [title, content]) assert.equal(typeof text(key), 'string', key)
	exampleAdventurerData(key => assert.equal(typeof text(key), 'string', key))
})
