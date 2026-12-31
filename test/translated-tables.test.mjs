import test from 'node:test'
import assert from 'node:assert/strict'

const stub = new Proxy(class {}, { get: (target, key) => key === 'prototype' ? target.prototype : stub })
globalThis.foundry = stub
// just enough of a parser for the name tables' rows
globalThis.DOMParser = class {
	parseFromString(html) {
		const cell = (row, tag) => {
			const text = row.match(new RegExp(`<${tag}>(.*?)</${tag}>`))?.[1]
			return text === undefined ? null : { textContent: text }
		}
		const rows = (html.match(/<tr>.*?<\/tr>/g) ?? []).map(row => ({ querySelector: tag => cell(row, tag) }))
		return { querySelectorAll: () => rows }
	}
}

let warnings = []
globalThis.ui = { notifications: { warn: message => warnings.push(message) } }
const translated = (name, originalName) => ({ name, flags: { babele: { originalName } } })
const pack = (...entries) => ({
	documentName: 'RollTable',
	getIndex: async () => entries,
	getDocument: async id => entries.find(e => e._id === id)
})
function setup(tables, ...packs) {
	warnings = []
	globalThis.game = {
		i18n: { format: (key, { name }) => name },
		tables: Object.assign([...tables], { getName: name => tables.find(t => t.name === name) }),
		packs
	}
}

const { findRollTable, kindredTableNames, parseNameColumn } = await import('../module/utils/roll-tables.js')
const { weatherFromResult } = await import('../module/calendar/calendar-widget.js')

test('a table is found by its original name when translated', async () => {
	const world = translated('Meteo', 'Weather')
	setup([world])
	assert.equal(await findRollTable('Weather'), world)
	const entry = { _id: 'a', name: 'Meteo', originalName: 'Weather' }
	setup([], pack(entry))
	assert.equal(await findRollTable('Weather'), entry)
	assert.deepEqual(warnings, [])
})

test('a current name comes before an original name, in the world and across packs', async () => {
	const named = { name: 'Weather' }
	setup([translated('Renamed copy', 'Weather'), named])
	assert.equal(await findRollTable('Weather'), named)
	const entry = { _id: 'b', name: 'Weather' }
	setup([], pack({ _id: 'a', name: 'Meteo', originalName: 'Weather' }), pack(entry))
	assert.equal(await findRollTable('Weather'), entry)
})

test('a kindred uses its own tables, then its original name\'s, and warns once without either', async () => {
	assert.deepEqual(kindredTableNames({ name: 'Human' }, 'Names'), ['Human Names'])
	const names = kindredTableNames(translated('Goatfolk', 'Breggle'), 'Names')
	const breggle = { name: 'Breggle Names' }
	const goatfolk = { name: 'Goatfolk Names' }
	setup([breggle, goatfolk])
	assert.equal(await findRollTable(names), goatfolk)
	setup([breggle])
	assert.equal(await findRollTable(names), breggle)
	setup([])
	assert.equal(await findRollTable(names), null)
	assert.deepEqual(warnings, ['Goatfolk Names'])
	assert.equal(await findRollTable(names, { quiet: true }), null)
	assert.equal(warnings.length, 1)
})

const nameRows = (...rows) => `<table>${rows.map(([th, td]) => `<tr><th>${th}</th><td>${td}</td></tr>`).join('')}</table>`

test('a translated name column gives the translated value', () => {
	const original = nameRows(['Male', 'Aele'], ['Surname', 'Smith'])
	assert.equal(parseNameColumn(original, 'Surname'), 'Smith')
	assert.equal(parseNameColumn(nameRows(['Maschio', 'Aele'], ['Cognome', 'Fabbro']), 'Surname', original), 'Fabbro')
	assert.equal(parseNameColumn(nameRows(['Cognome', 'Fabbro']), 'Surname', original), 'Smith')
	assert.equal(parseNameColumn(original, 'Unisex', original), null)
})

test('translated weather keeps its effects and original text', () => {
	const flags = { babele: { originalPayload: { description: 'Heavy fog<br><b>Effect:</b> Poor visibility' } } }
	assert.deepEqual(weatherFromResult({ description: 'Nebbia fitta<br><b>Effetto:</b> Scarsa visibilità', flags }),
		{ text: 'Nebbia fitta', originalText: 'Heavy fog', effects: 'V' })
	assert.deepEqual(weatherFromResult({ description: 'Rain<br>Wet conditions' }),
		{ text: 'Rain', originalText: 'Rain', effects: 'W' })
	// an edited copy's own effects win
	assert.equal(weatherFromResult({ description: 'Fog<br>Travel impeded', flags }).effects, 'I')
})
