import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import * as units from '../module/utils/units.js'

let metric
globalThis.game = {
	settings: { get: () => metric },
	i18n: { lang: 'en', localize: key => key }
}
beforeEach(() => {
	metric = true
})

test('whole feet survive the trip through metres', () => {
	for (let ft = -2000; ft <= 2000; ft++) assert.equal(units.toFeet(units.toMetres(ft)), ft)
	assert.equal(units.toMetres(40), 12)
	assert.equal(units.toFeet(10), 33)
})

test('text is converted', () => {
	for (const [from, to] of [
		['within 30\'.', 'within 9 m.'], ['10–20′', '3–6 m'], ['20′/40′/60′', '6 m/12 m/18 m'],
		['7′6″ tall', '2.3 m tall'], ['6½’ tall', '2 m tall'], ['2½″ thick', '6.3 cm thick'],
		['1d10 × 10′', '1d10 × 3 m'], ['15′ square', '4.5 m square'], ['1,000′', '300 m'],
		['6-mile hex', '10-km hex'], ['300 yards', '270 m'], ['70 feet', '21 m'], ['5\'/Round', '1.5 m/Round']
	]) assert.equal(units.metricText(from), to)
})

test('text that is not a plain distance is left alone', () => {
	for (const text of ['9 m', '3,000 square feet', '4d6 miles', '2d6′', 'in 10’s', 'the 1970\'s',
		'friar’s feet', '5′4″ + 2d6″', '1/2″ thick', 'four miles']) assert.equal(units.metricText(text), text)
})

test('both ends of a range are converted, or neither', () => {
	for (const [from, to] of [
		['5 or 10 feet', '1.5 or 3 m'], ['10 to 30′', '3 to 9 m'], ['between 10 and 30 feet', 'between 3 and 9 m'],
		['120 - 180 feet', '120 - 180 feet'], ['5, 10 or 15 feet', '5, 10 or 15 feet'], ['1d6, 30′ line', '1d6, 9 m line'], ['10/20/30 feet', '10/20/30 feet']
	]) assert.equal(units.metricText(from), to)
})

test('dice with a bonus, quoted numbers and heights with a metric value are left alone', () => {
	for (const text of ['4d6+10 feet', '2d6-1 miles', '1d6 + 2 miles', '‘Room 12’', 'the \'Room 12\' door', '5\'4" / 163 cm']) {
		assert.equal(units.metricText(text), text)
	}
	assert.equal(units.metricText('the friar’s 30’ rope'), 'the friar’s 9 m rope')
})

test('an edited range keeps its form', () => {
	assert.equal(units.imperialText('10-km hex'), '6-mile hex')
	assert.equal(units.imperialText('1.7 km'), '1 mile')
})

test('an edited range goes back to feet', () => {
	assert.equal(units.imperialText('9 m per Level'), '30′ per Level')
	assert.equal(units.imperialText('4,5 m'), '15′')
	assert.equal(units.imperialText('1,000 m'), '3333′')
	assert.equal(units.imperialText('10 km'), '6 miles')
	assert.equal(units.imperialText('Touch'), 'Touch')
	assert.equal(units.imperialText('5 minutes'), '5 minutes')
})

test('distances follow the setting', () => {
	assert.equal(units.distance(40), 12)
	assert.equal(units.distanceText(40), '12 m')
	assert.equal(units.displayText('within 30′'), 'within 9 m')
	assert.equal(units.distanceUnit(), ' (m)')
	assert.equal(units.distanceLabel('Feet'), 'FeetMetric')
	metric = false
	assert.equal(units.distance(40), 40)
	assert.equal(units.distanceText(40), '40\'')
	assert.equal(units.displayText('within 30′'), 'within 30′')
	assert.equal(units.distanceUnit(), '')
	assert.equal(units.distanceLabel('Feet'), 'Feet')
})

test('text with no value stays as it is', () => {
	assert.equal(units.displayText(undefined), undefined)
	assert.equal(units.displayText(''), '')
})

const rulerContext = () => ({
	units: 'ft',
	distance: { total: '40', delta: '+20' },
	cost: { total: '40', units: 'ft', delta: '+20' },
	elevation: { total: '+10', delta: '−10' }
})

test('ruler labels in feet become metres', () => {
	const shown = units.metricRulerContext(rulerContext(), 'ft')
	assert.deepEqual([shown.units, shown.distance.total, shown.distance.delta], ['m', '12', '+6'])
	assert.deepEqual([shown.cost.units, shown.cost.total, shown.cost.delta], ['m', '12', '+6'])
	assert.deepEqual([shown.elevation.total, shown.elevation.delta], ['+3', '−3'])
})

test('ruler labels in miles become kilometres', () => {
	const context = { units: 'mi', distance: { total: '6' }, elevation: { total: 0 } }
	const shown = units.metricRulerContext(context, 'mi')
	assert.deepEqual([shown.units, shown.distance.total, shown.elevation.total], ['km', '10', 0])
})

test('ruler labels in other units are left alone', () => {
	for (const unit of ['m', 'km', '', undefined]) assert.deepEqual(units.metricRulerContext(rulerContext(), unit), rulerContext())
	assert.equal(units.metricRulerContext(undefined, 'ft'), undefined)
})

test('an unreachable cost stays infinite, and a plain number elevation converts', () => {
	const context = { ...rulerContext(), cost: { total: '∞', units: 'ft', delta: '∞' }, elevation: { total: -10 } }
	const shown = units.metricRulerContext(context, 'ft')
	assert.deepEqual([shown.cost.total, shown.cost.delta, shown.elevation.total], ['∞', '∞', -3])
})

test('scene units are recognised however they are written', () => {
	for (const [unit, written] of [['ft', ['ft', 'Ft.', 'feet']], ['mi', ['mi', 'Miles']], ['m', ['m', 'Meters', 'metres']], [null, ['km', '', undefined]]]) {
		for (const text of written) assert.equal(units.sceneUnit(text), unit)
	}
})

test('the ruler class converts with the setting', () => {
	globalThis.canvas = { grid: { units: 'ft' } }
	const Ruler = units.metricRuler(class {
		_getWaypointLabelContext() {
			return rulerContext()
		}
	})
	assert.equal(new Ruler()._getWaypointLabelContext({}, {}).distance.total, '12')
})

test('canvas labels in feet or miles become metric, and others are left alone', () => {
	assert.equal(units.metricLabel('20 ft', 'ft'), '6 m')
	assert.equal(units.metricLabel('20 ft × 32.5 ft', 'ft'), '6 m × 9.8 m')
	assert.equal(units.metricLabel('1,234.56 ft', 'ft'), `${(370.4).toLocaleString('en')} m`)
	assert.equal(units.metricLabel('1.234,56 ft', 'ft'), `${(370.4).toLocaleString('en')} m`)
	assert.equal(units.metricLabel('24 Miles', 'Miles'), '40 km')
	assert.equal(units.metricLabel('+10 ft', 'ft'), '+3 m')
	assert.equal(units.metricLabel('−10 ft', 'ft'), '−3 m')
	assert.equal(units.metricLabel('6 m', 'm'), '6 m')
	assert.equal(units.metricLabel('2 hexes', 'hexes'), '2 hexes')
	assert.equal(units.metricLabel('20', ''), '20')
	assert.equal(units.metricLabel('', 'ft'), '')
})

test('canvas objects convert their template, shape and elevation labels', () => {
	globalThis.canvas = { grid: { units: 'ft' } }
	const Placeable = units.metricPlaceable(class {
		ruler = { text: '' }
		_refreshRulerText() {
			this.ruler.text = '20 ft × 10 ft'
		}

		_formatMeasuredDistance(distance) {
			return `${distance} ft`
		}

		_getTooltipText() {
			return '+10 ft'
		}
	})
	const placeable = new Placeable()
	placeable._refreshRulerText()
	placeable._refreshRulerText()
	assert.equal(placeable.ruler.text, '6 m × 3 m')
	assert.equal(placeable._formatMeasuredDistance(30), '9 m')
	assert.equal(placeable._getTooltipText(), '+3 m')
})

const elevationBox = value => {
	const input = { value, dataset: {}, listeners: [], addEventListener: (type, listener) => input.listeners.push(listener) }
	const hud = { renders: 0, render: () => hud.renders++ }
	const submits = new Set()
	const html = { querySelector: () => input, addEventListener: (type, listener) => type === 'submit' && submits.add(listener) }
	const submit = () => {
		for (const listener of submits) listener({ currentTarget: html })
		return input.value
	}
	return { input, hud, html, submit, enter(text) {
		input.value = text
		for (const listener of input.listeners) listener()
		return input.value
	} }
}

test('pressing Enter in the elevation box without an edit keeps the exact elevation', () => {
	globalThis.canvas = { grid: { units: 'ft' } }
	for (const feet of ['10', '12.5', '-7']) {
		const box = elevationBox(feet)
		units.showMetricElevation(box.hud, box.html)
		assert.equal(box.submit(), feet)
		assert.equal(box.submit(), feet)
	}
	const box = elevationBox('10')
	units.showMetricElevation(box.hud, box.html)
	assert.deepEqual([box.enter('+3'), box.submit()], ['+10', '+10'])
})

test('the elevation box in the right-click menus shows metres and gives back feet', async () => {
	globalThis.canvas = { grid: { units: 'ft' } }
	const box = elevationBox('10')
	units.showMetricElevation(box.hud, box.html)
	units.showMetricElevation(box.hud, box.html)
	assert.equal(box.input.value, '3')
	assert.deepEqual(['6', '+3', '-6', '=-3', '0', '', '50%', 'high'].map(box.enter), ['20', '+10', '-20', '=-10', '0', '', '50%', 'high'])
	await new Promise(resolve => setTimeout(resolve, 5))
	assert.equal(box.hud.renders, 8)
	globalThis.canvas = { grid: { units: 'mi' } }
	const miles = elevationBox('6')
	units.showMetricElevation(miles.hud, miles.html)
	assert.deepEqual([miles.input.value, miles.enter('20'), miles.enter('+1')], ['10', '12', '+0.6'])
})

test('the elevation box is left alone when it is in metres, missing or not a number', () => {
	globalThis.canvas = { grid: { units: 'ft' } }
	for (const value of ['', 'ground']) {
		const box = elevationBox(value)
		units.showMetricElevation(box.hud, box.html)
		assert.deepEqual([box.input.value, box.input.listeners.length], [value, 0])
	}
	for (const [text, shown] of [['+10 ft', '10'], ['+10 feet', '10'], ['+3 m', '3'], ['', '3']]) {
		const box = elevationBox('10')
		units.showMetricElevation({ ...box.hud, object: { tooltip: { text } } }, box.html)
		assert.equal(box.input.value, shown)
	}
	for (const html of [undefined, {}, { querySelector: () => null }]) units.showMetricElevation({}, html)
	for (const canvas of [{ grid: { units: 'm' } }, { grid: null }, null]) {
		globalThis.canvas = canvas
		const box = elevationBox('10')
		units.showMetricElevation(box.hud, box.html)
		assert.deepEqual([box.input.value, box.input.listeners.length], ['10', 0])
	}
})

test('labels Foundry changes stay as Foundry wrote them', () => {
	globalThis.canvas = { grid: { units: 'ft' } }
	for (const label of [undefined, null, 20, { text: '20 ft' }, '6 m', '20 feet']) assert.deepEqual(units.metricLabel(label, 'ft'), label)
	const show = context => new (units.metricRuler(class {
		_getWaypointLabelContext() {
			return context
		}
	}))()._getWaypointLabelContext()
	for (const context of [
		{ units: 'm', distance: { total: '12' } }, { distance: { total: '40', units: 'ft' } }, { units: 'ft' },
		{ units: 'ft', distance: '40' }, { units: 'ft', distance: { total: '40', delta: {} } },
		{ units: 'ft', distance: { total: '40' }, elevation: { total: [10] } }
	]) {
		const before = structuredClone(context)
		assert.deepEqual(show(context), before)
	}
	const Placeable = units.metricPlaceable(class {
		_refreshRulerText() {
			this.drawn = true
		}
	})
	const placeable = new Placeable()
	placeable._refreshRulerText()
	assert.equal(placeable.drawn, true)
	globalThis.canvas = {}
	assert.equal(new (units.metricPlaceable(class {
		_getTooltipText() {
			return '+10 ft'
		}
	}))()._getTooltipText(), '+10 ft')
})

test('only scenes in metres need converting', () => {
	assert.deepEqual([units.toSceneUnits(30, 'm'), units.toSceneUnits(5, 'Meters')], [9, 1.5])
	for (const unit of ['ft', 'mi', 'km', '']) assert.equal(units.toSceneUnits(30, unit), 30)
	assert.equal(units.fromSceneUnits(9, 'm'), 30)
	assert.equal(units.fromSceneUnits(9.000000000001, 'm'), 30)
	assert.equal(units.fromSceneUnits(8.7, 'm'), 29)
	assert.equal(units.fromSceneUnits(30, 'ft'), 30)
})

class Field {
	constructor(type, value, name) {
		Object.assign(this, { type, value, name, defaultValue: value, dataset: { feet: '' } })
	}
}
const root = (...fields) => ({
	handlers: new Set(),
	querySelectorAll: () => fields,
	addEventListener(type, handler) {
		assert.equal(type, 'formdata')
		this.handlers.add(handler)
	}
})

test('fields show metres and give back feet', () => {
	const speed = new Field('number', '40')
	const range = new Field('text', '10′ / 360′')
	units.showMetricFields(root(speed, range))
	assert.deepEqual([speed.value, range.value], ['12', '3 m / 108 m'])
	assert.deepEqual([units.feetValue(speed), units.feetValue(range)], [40, '10′ / 360′'])
	speed.value = '9'
	range.value = '18 m'
	assert.deepEqual([units.feetValue(speed), units.feetValue(range)], [30, '60′'])
	speed.value = '-3'
	assert.equal(units.feetValue(speed), -10)
	speed.value = ''
	assert.equal(units.feetValue(speed), null)
})

test('redrawing part of a sheet converts a field once', () => {
	const speed = new Field('number', '40')
	const sheet = root(speed)
	units.showMetricFields(sheet)
	units.showMetricFields(sheet)
	assert.equal(speed.value, '12')
	assert.equal(sheet.handlers.size, 1)
})

test('an unedited field keeps its exact value', () => {
	const range = new Field('text', 'The caster’s feet, 60\' or 1/2 mile')
	const odd = new Field('number', '12.5')
	const empty = new Field('number', '')
	units.showMetricFields(root(range, odd, empty))
	assert.equal(empty.value, '')
	assert.deepEqual([range, odd, empty].map(units.feetValue), ['The caster’s feet, 60\' or 1/2 mile', 12.5, null])
})

test('submitting a form saves feet', () => {
	const speed = new Field('number', '40', 'system.speed')
	const disabled = new Field('number', '20', 'system.rangeShort')
	const sheet = root(speed, disabled)
	units.showMetricFields(sheet)
	speed.value = '9'
	const formData = new Map([['system.speed', 9], ['name', 'Horse']])
	for (const handler of sheet.handlers) handler.call(sheet, { currentTarget: sheet, formData })
	assert.deepEqual([...formData], [['system.speed', 30], ['name', 'Horse']])
})

test('fields stay as they are without the setting', () => {
	metric = false
	const speed = new Field('number', '40')
	const sheet = root(speed)
	units.showMetricFields(sheet)
	assert.deepEqual([speed.value, sheet.handlers.size, units.feetValue(speed)], ['40', 0, 40])
	speed.value = '30'
	assert.equal(units.feetValue(speed), 30)
})

test('effects on speed are listed in metres', async () => {
	const { getEffectListData } = await import('../module/effect-fields.js')
	const label = (target, value) => getEffectListData({ target, value, effectType: 'numeric' }).valueLabel
	assert.deepEqual([label('speed', 10), label('movement.exploring', -30), label('ac', 1)], ['+3 m', '-9 m', '+1'])
	metric = false
	assert.deepEqual([label('speed', 10), label('ac', 1)], ['+10', '+1'])
})

// Foundry's FormDataExtended, with and without the event that lets a system change what is saved
const formData = sendsEvent => class {
	constructor(form) {
		this.object = {}
		const data = { has: name => name in this.object, set: (name, value) => (this.object[name] = value) }
		for (const field of form.fields) this.object[field.name] = Number(field.value)
		if (sendsEvent) for (const handler of form.handlers) handler({ currentTarget: form, formData: data })
	}
}

function startUp(FormDataExtended, config = {}) {
	const warnings = []
	console.warn = text => warnings.push(text)
	globalThis.document = { createElement: () => {
		const fields = [new Field('number', '40', 'unedited'), new Field('number', '40', 'edited')]
		return Object.assign(root(...fields), { fields, elements: { edited: fields[1] }, set innerHTML(html) {} })
	} }
	globalThis.foundry = { applications: { ux: { FormDataExtended } } }
	globalThis.Hooks = { on() {} }
	globalThis.CONFIG = config
	globalThis.game.system = { grid: { distance: 5, units: 'ft' } }
	return { works: units.startMetric(), warnings }
}

test('metric units start when Foundry works as expected', () => {
	class Ruler {}
	const type = () => ({ objectClass: class {}, rulerClass: Ruler })
	const config = { TextEditor: { enrichers: [] }, Canvas: { rulerClass: Ruler }, Token: type(), MeasuredTemplate: type(), Region: type(), AmbientLight: type(), AmbientSound: type() }
	const { works, warnings } = startUp(formData(true), config)
	assert.deepEqual([works, warnings, units.isMetric()], [true, [], true])
	assert.deepEqual(globalThis.game.system.grid, { distance: 1.5, units: 'm' })
	assert.ok(config.Token.rulerClass.prototype instanceof Ruler)
})

test('a missing part of Foundry only loses its own labels', () => {
	const type = () => ({ objectClass: class {} })
	const config = { Token: type() }
	const { works, warnings } = startUp(formData(true), config)
	assert.equal(works, true)
	assert.ok(warnings.length >= 5)
	assert.deepEqual(globalThis.game.system.grid, { distance: 1.5, units: 'm' })
	assert.ok('_getTooltipText' in config.Token.objectClass.prototype)
})

test('everything stays in feet when sheets could not save feet', () => {
	for (const FormDataExtended of [formData(false), undefined, class {}]) {
		const { works, warnings } = startUp(FormDataExtended, {})
		assert.deepEqual([works, warnings.length, units.isMetric()], [false, 1, false])
		assert.deepEqual(globalThis.game.system.grid, { distance: 5, units: 'ft' })
		assert.deepEqual([units.distance(30), units.distanceUnit(), units.displayText('30′')], [30, '', '30′'])
		const speed = new Field('number', '40')
		units.showMetricFields(root(speed))
		assert.equal(speed.value, '40')
	}
	assert.equal(startUp(formData(true), {}).works, true)
})
