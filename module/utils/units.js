/* global canvas, CONFIG, foundry, game, Hooks */

const N = '\\d[\\d,]*(?:\\.\\d+)?[½¼¾]?|[½¼¾]'
// Left as written, because converting only part of the text would make it wrong: dice and their bonus (4d6+10 feet),
// fractions (1/2″), and a number in a list that names its unit once (5, 10 or 15 feet).
const NOT_AFTER = '[\\w.,½¼¾]|\\d/|d\\d+\\s*[+−-]\\s*|\\b\\d+(?:,|,?\\s+(?:[–—-]|and|or|to))\\s+'
const RANGE = `(${N})([–-]|\\s+(?:or|to)\\s+|(?<=\\bbetween\\s+(?:${N}))\\s+and\\s+)`
// A quote mark that closes a quotation ('Room 12') or starts a word (10’s) isn't feet.
const FOOT_MARK = '(?:′|(?<!‘[^’]*)’|(?<!(?:^|[\\s(])\'[^\']*)\')'
const NOT_BEFORE = '\\s*\\+\\s*\\d*d\\d|\\s*/\\s*\\d+ cm'
export const DISTANCE_PATTERN = new RegExp(`(?<!${NOT_AFTER})(?:${RANGE})?(${N})(?:${FOOT_MARK}(?:(${N})[″"](?!\\w)|(?!\\w))|(″)|([ -])(feet|foot|ft|miles?|yards?)\\b)(?!${NOT_BEFORE})`, 'gi')

const METRIC_N = '\\d(?:[\\d.,\\u00a0\\u202f]*\\d)?'
const METRIC_PATTERN = new RegExp(`(?<![\\w.,])(?:(${METRIC_N})[–-])?(${METRIC_N})(\\s*|-)(km|kilomet(?:re|er)s?|m|met(?:re|er)s?)\\b`, 'gi')

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75 }

let canSaveFeet = true

export function isMetric() {
	return canSaveFeet && game.settings.get('dolmenwood', 'metricUnits')
}

export function toMetres(feet) {
	return Math.round(feet * 3) / 10
}

export function toFeet(metres) {
	return Math.round(metres * 10 / 3)
}

function toKilometres(miles) {
	return Math.round(miles * 100 / 6) / 10
}

function toMiles(kilometres) {
	return Math.round(kilometres * 6) / 10
}

function format(value) {
	return value.toLocaleString(game.i18n.lang, { maximumFractionDigits: 1 })
}

function parseImperial(text) {
	const fraction = FRACTIONS[text.at(-1)] ?? 0
	return Number(text.replace(/[,½¼¾]/g, '')) + fraction
}

function parseMetric(text) {
	return Number(text.replace(/[.,\u00a0\u202f](?=\d{3}(?!\d))/g, '').replace(',', '.'))
}

export function metricMatch([, from, joiner, to, inches, inchMark, separator = ' ', word = '']) {
	let unit = 'm'
	let convert = toMetres
	if (inchMark) {
		unit = 'cm'
		convert = value => value * 2.5
	} else if (/^mile/i.test(word)) {
		unit = 'km'
		convert = toKilometres
	} else if (/^yard/i.test(word)) {
		convert = value => toMetres(value * 3)
	}
	const start = from ? `${format(convert(parseImperial(from)))}${joiner}` : ''
	const end = parseImperial(to) + (inches ? parseImperial(inches) / 12 : 0)
	return `${start}${format(convert(end))}${separator}${unit}`
}

export function metricText(text) {
	return text.replace(DISTANCE_PATTERN, (...match) => metricMatch(match))
}

export function imperialText(text) {
	return text.replace(METRIC_PATTERN, (match, from, to, separator, unit) => {
		const isMiles = /^k/i.test(unit)
		const convert = value => (isMiles ? toMiles : toFeet)(parseMetric(value))
		const start = from ? `${convert(from)}–` : ''
		const end = convert(to)
		if (!isMiles) return `${start}${end}′`
		return separator === '-' ? `${start}${end}-mile` : `${start}${end} ${end === 1 ? 'mile' : 'miles'}`
	})
}

export function distance(feet) {
	return isMetric() ? toMetres(feet) : feet
}

export function distanceText(feet) {
	return isMetric() ? `${format(toMetres(feet))} m` : `${feet}'`
}

export function displayText(text) {
	return text && isMetric() ? metricText(text) : text
}

export function distanceUnit() {
	return isMetric() ? ' (m)' : ''
}

export function distanceLabel(key) {
	return game.i18n.localize(isMetric() ? `${key}Metric` : key)
}

/* -------------------------------------------- */
/*  Scenes and rulers                           */
/* -------------------------------------------- */

export function sceneUnit(units) {
	const unit = units?.trim().toLowerCase().replace(/\.$/, '')
	if (['ft', 'feet'].includes(unit)) return 'ft'
	if (['mi', 'miles'].includes(unit)) return 'mi'
	if (['m', 'meters', 'metres'].includes(unit)) return 'm'
	return null
}

export function toSceneUnits(feet, units) {
	return sceneUnit(units) === 'm' ? Math.round(feet * 30) / 100 : feet
}

/** Rounded, so a range of exactly 9 m isn't measured as slightly over 30 feet. */
export function fromSceneUnits(value, units) {
	return sceneUnit(units) === 'm' ? Math.round(value * 1000 / 3) / 100 : value
}

/** What a scene's feet or miles are shown in. Other units have none. */
function metricUnit(units) {
	return {
		ft: { unit: 'm', convert: toMetres, restore: toFeet },
		mi: { unit: 'km', convert: toKilometres, restore: toMiles }
	}[sceneUnit(units)]
}

let hasWarned = false

/** Foundry's own label if it can't be converted, such as after a change in core. */
function orFeet(shown, convert) {
	try {
		return convert(shown)
	} catch (error) {
		if (!hasWarned) console.warn('Dolmenwood | Some distances were left in the scene\'s units:', error)
		hasWarned = true
		return shown
	}
}

function convertNumbers(shown, convert) {
	if (typeof shown === 'number') return convert(shown)
	return shown.replace(new RegExp(METRIC_N, 'g'), number => format(convert(parseMetric(number))))
}

/** Convert a waypoint label's context from feet or miles. Other units are left alone. */
export function metricRulerContext(context, units) {
	const metric = metricUnit(units)
	if (!metric || context?.units !== units) return context
	const part = ({ total, delta, ...rest }) => ({
		...rest,
		total: convertNumbers(total, metric.convert),
		...((delta ?? null) !== null && { delta: convertNumbers(delta, metric.convert) })
	})
	return {
		...context,
		units: metric.unit,
		distance: part(context.distance),
		...(context.cost && { cost: { ...part(context.cost), units: metric.unit } }),
		...(context.elevation && { elevation: part(context.elevation) })
	}
}

export const metricRuler = Base => class extends Base {
	_getWaypointLabelContext(...args) {
		return orFeet(super._getWaypointLabelContext(...args), context => metricRulerContext(context, canvas.grid.units))
	}
}

/** Convert a label Foundry wrote in the scene's units, such as "20 ft × 10 ft". */
export function metricLabel(text, units) {
	const metric = metricUnit(units)
	if (!metric || typeof text !== 'string' || !text.includes(units)) return text
	return convertNumbers(text.replaceAll(units, metric.unit), metric.convert)
}

const sceneLabel = text => orFeet(text, () => metricLabel(text, canvas.grid.units))

/** Template labels in v13, region, light and sound sizes in v14, and elevation. */
export const metricPlaceable = Base => class extends Base {
	_refreshRulerText(...args) {
		super._refreshRulerText(...args)
		if (this.ruler) this.ruler.text = sceneLabel(this.ruler.text)
	}

	_formatMeasuredDistance(...args) {
		return sceneLabel(super._formatMeasuredDistance(...args))
	}

	_getTooltipText(...args) {
		return sceneLabel(super._getTooltipText(...args))
	}
}

/**
 * Show the elevation box in a token, tile or drawing's right-click menu in metres.
 * It is turned back to feet in the box itself, so Foundry only ever reads feet from it.
 */
export function showMetricElevation(hud, html) {
	const metric = metricUnit(canvas?.grid?.units)
	const input = html?.querySelector?.('input[name="elevation"]')
	if (!metric || !input?.value || input.dataset.metric || !Number.isFinite(Number(input.value))) return
	// Match the token's own label if that couldn't be converted.
	const label = hud.object?.tooltip?.text
	if (label && !String(label).endsWith(` ${metric.unit}`)) return
	input.dataset.metric = true
	const feet = input.value
	const shown = String(metric.convert(Number(feet)))
	let given
	input.value = shown
	const giveFeet = () => {
		const [, sign, number] = input.value.trim().match(/^([=+-]*)(.*)$/)
		if (input.value === shown) input.value = feet
		else if (number && Number.isFinite(Number(number))) input.value = `${sign}${metric.restore(Number(number))}`
		given = input.value
		setTimeout(() => hud.render())
	}
	// Enter can submit the menu without a change, or just after one.
	input.submitFeet = () => input.value !== given && giveFeet()
	input.addEventListener('change', giveFeet, { capture: true })
	html.addEventListener('submit', submitElevation, { capture: true })
}

function submitElevation({ currentTarget }) {
	currentTarget.querySelector('input[name="elevation"]')?.submitFeet?.()
}

/* -------------------------------------------- */
/*  Editable fields                             */
/* -------------------------------------------- */

/** A number field's value in the unit it shows. Empty stays empty. */
export function shownNumber(feet) {
	return isMetric() && feet !== '' ? String(toMetres(Number(feet))) : feet
}

/**
 * Show a sheet's distance fields in metres, and save them in feet.
 * Safe to call after every render: a field that is already converted is skipped.
 */
export function showMetricFields(root) {
	if (!isMetric()) return
	for (const input of root.querySelectorAll('[data-feet]:not(.adjustable)')) {
		if (input.dataset.shown !== undefined) continue
		const isNumber = input.type === 'number'
		input.value = isNumber ? shownNumber(input.value) : metricText(input.value)
		input.dataset.shown = input.value
		if (isNumber) input.step = 'any'
	}
	root.addEventListener('formdata', saveFeet)
}

function saveFeet({ currentTarget, formData }) {
	for (const input of currentTarget.querySelectorAll('[data-feet]:not(.adjustable)')) {
		if (input.name && formData.has(input.name)) formData.set(input.name, feetValue(input))
	}
}

/** A distance field's value in feet. A field that wasn't edited gives back its original value. */
export function feetValue(input) {
	const { shown } = input.dataset
	const edited = shown !== undefined && input.value !== shown
	const value = shown === undefined || edited ? input.value : input.defaultValue
	if (input.type !== 'number') return edited ? imperialText(value) : value
	if (value === '') return null
	return edited ? toFeet(Number(value)) : Number(value)
}

/* -------------------------------------------- */
/*  Starting up                                 */
/* -------------------------------------------- */

/** Whether a field shown in metres is still saved in feet, which relies on an event sent by Foundry's forms. */
function savesFeet() {
	const form = document.createElement('form')
	form.innerHTML = '<input type="number" name="unedited" value="40" data-feet><input type="number" name="edited" value="40" data-feet>'
	showMetricFields(form)
	form.elements.edited.value = '9'
	const { unedited, edited } = new foundry.applications.ux.FormDataExtended(form).object
	return unedited === 40 && edited === 30
}

/**
 * Turn on metric units. A part of Foundry that has changed keeps its feet, without stopping the rest.
 * @returns {boolean} False if sheets couldn't save feet, in which case everything stays in feet.
 */
export function startMetric() {
	const attempt = (name, start) => {
		try {
			return start()
		} catch (error) {
			console.warn(`Dolmenwood | Metric units are unavailable for ${name}:`, error)
			return false
		}
	}

	canSaveFeet = true
	canSaveFeet = attempt('sheets, so everything stays in feet', () => {
		if (!savesFeet()) throw new Error('Edited distances would not be saved in feet.')
		return true
	})
	if (!canSaveFeet) return false

	attempt('text', () => CONFIG.TextEditor.enrichers.push({
		pattern: DISTANCE_PATTERN,
		enricher: match => document.createTextNode(orFeet(match[0], () => metricMatch(match)))
	}))
	for (const type of ['Canvas', 'Token']) {
		attempt(`${type} rulers`, () => {
			CONFIG[type].rulerClass = metricRuler(CONFIG[type].rulerClass)
		})
	}
	for (const type of ['Token', 'MeasuredTemplate', 'Region', 'AmbientLight', 'AmbientSound']) {
		attempt(`${type} labels`, () => {
			CONFIG[type].objectClass = metricPlaceable(CONFIG[type].objectClass)
		})
	}
	for (const type of ['Token', 'Tile', 'Drawing']) Hooks.on(`render${type}HUD`, showMetricElevation)
	attempt('new scenes', () => Object.assign(game.system.grid, { units: 'm', distance: 1.5 }))
	return true
}
