/* global game, Hooks, CONFIG, foundry, ChatMessage, ui */

import {
	worldTimeToCalendar, calendarToWorldTime,
	getSeason, getDaylightHours, getMoonForDay,
	getCelestialPosition, ordinalDay, getDayName, getHoliday,
	getMoonChangesForMonth
} from './calendar-time.js'
import { applyNoteEdit } from './calendar-notes.js'
import { originalDescription, originalName } from '../utils/original-names.js'
import { drawFromTableRaw, findRollTable } from '../utils/roll-tables.js'
import { isDungeonTrackerAnimating } from '../dungeon-tracker/dungeon-tracker.js'
import { openTravelProcedureDialog } from '../travel/travel-procedure.js'

const { DialogV2 } = foundry.applications.api
const { escapeHTML } = foundry.utils

const ARC_WIDTH = 120
const ARC_HEIGHT = 62
const ARC_RADIUS = 42
const ARC_CX = ARC_WIDTH / 2
const ARC_CY = ARC_HEIGHT - 2

/**
 * Build the SVG arc with sun/moon positioned along it.
 */
function renderArc(position, isDay, phaseIcon) {
	const angle = position * Math.PI
	const cx = ARC_CX - ARC_RADIUS * Math.cos(angle)
	const cy = ARC_CY - ARC_RADIUS * Math.sin(angle)

	const arcStart = `${ARC_CX - ARC_RADIUS},${ARC_CY}`
	const arcEnd = `${ARC_CX + ARC_RADIUS},${ARC_CY}`

	const BODY_SIZE = 12
	let celestialBody
	if (isDay) {
		celestialBody = `
			<defs>
				<filter id="sun-glow">
					<feGaussianBlur stdDeviation="2" result="blur"/>
					<feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
				</filter>
			</defs>
			<circle cx="${cx}" cy="${cy}" r="6" fill="#FFD700" filter="url(#sun-glow)"/>
		`
	} else {
		celestialBody = `
			<image href="systems/dolmenwood/assets/calendar/${phaseIcon}.webp"
				x="${cx - BODY_SIZE / 2}" y="${cy - BODY_SIZE / 2}"
				width="${BODY_SIZE}" height="${BODY_SIZE}"/>
		`
	}

	return `
		<svg class="calendar-arc-svg" width="${ARC_WIDTH}" height="${ARC_HEIGHT}" viewBox="0 0 ${ARC_WIDTH} ${ARC_HEIGHT}">
			<path d="M ${arcStart} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${arcEnd}"
				fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="1.5" stroke-dasharray="3,3"/>
			${celestialBody}
		</svg>
	`
}

/**
 * Compute opacities for the 4 sky background layers.
 * Crossfades: night → sunrise → midday → evening → night
 * The "from" layer stays at 1 while the "to" layer fades in on top.
 */
function computeSkyOpacities(hour, sunrise, sunset) {
	const dayLen = sunset - sunrise
	const nightLen = 24 - dayLen

	// Daylight split 25/50/25: sunrise→midday fade | midday hold | midday→evening fade
	// Nighttime split 25/50/25: evening→night fade | night hold | night→sunrise fade
	const nightEnd = sunrise - 0.25 * nightLen
	const morningEnd = sunrise + 0.25 * dayLen
	const afternoonStart = sunset - 0.25 * dayLen
	const eveningEnd = sunset + 0.25 * nightLen

	const o = { night: 0, sunrise: 0, midday: 0, evening: 0 }

	if (hour < nightEnd) {
		// Night hold
		o.night = 1
	} else if (hour < sunrise) {
		// Night → Sunrise crossfade (night stays at 1, sunrise fades in on top)
		const p = (hour - nightEnd) / (sunrise - nightEnd)
		o.night = 1
		o.sunrise = p
	} else if (hour < morningEnd) {
		// Sunrise → Midday crossfade (sunrise stays at 1, midday fades in on top)
		const p = (hour - sunrise) / (morningEnd - sunrise)
		o.sunrise = 1
		o.midday = p
	} else if (hour < afternoonStart) {
		// Midday hold
		o.midday = 1
	} else if (hour < sunset) {
		// Midday → Evening crossfade (midday stays at 1, evening fades in on top)
		const p = (hour - afternoonStart) / (sunset - afternoonStart)
		o.midday = 1
		o.evening = p
	} else if (hour < eveningEnd) {
		// Evening → Night crossfade (night at 1 underneath, evening fades out)
		const p = (hour - sunset) / (eveningEnd - sunset)
		o.night = 1
		o.evening = 1 - p
	} else {
		// Night hold
		o.night = 1
	}

	return o
}

/**
 * Parse a weather table result description into text and effect flags.
 * Descriptions may contain: "weather text<br><b>Effect:</b> description"
 */
function parseWeatherDescription(desc) {
	if (!desc) return { text: '', effects: '' }
	// Split on the first <br> to separate weather text from effects
	const parts = desc.split(/<br\s*\/?>/i)
	const text = parts[0].replace(/<[^>]+>/g, '').trim()
	let effects = ''
	const rest = parts.slice(1).join(' ')
	if (/travel\s+impeded/i.test(rest)) effects += 'I'
	if (/poor\s+visibility/i.test(rest)) effects += 'V'
	if (/wet\s+conditions/i.test(rest)) effects += 'W'
	return { text, effects }
}

/**
 * Read a weather table result. The effects and icon keywords are English, so a translated result also
 * gives its original text, and its original effects when none are found in the translation.
 * @param {TableResult} result - The weather table result
 * @returns {{text: string, originalText: string, effects: string}}
 */
export function weatherFromResult(result) {
	const { text, effects } = parseWeatherDescription(result.description || result.text || '')
	const original = parseWeatherDescription(originalDescription(result))
	return { text, originalText: original.text || text, effects: effects || original.effects }
}

/**
 * Return a Font Awesome icon class based on weather description keywords.
 */
function getWeatherIcon(text) {
	const t = text.toLowerCase()
	if (/blizzard|snow/.test(t)) return 'fa-snowflake'
	if (/storm|thunder/.test(t)) return 'fa-cloud-bolt'
	if (/rain|drizzle|downpour|torrential/.test(t)) return 'fa-cloud-rain'
	if (/fog|mist/.test(t)) return 'fa-smog'
	if (/wind|blustery|bracing/.test(t)) return 'fa-wind'
	if (/sun|sunny|clear|bright/.test(t)) return 'fa-sun'
	if (/cloud|overcast|gloomy|brooding/.test(t)) return 'fa-cloud'
	if (/hot|humid|sweltering|baking|balmy/.test(t)) return 'fa-temperature-high'
	if (/cold|frigid|freezing|icy|frost|chill|bitter/.test(t)) return 'fa-temperature-low'
	if (/dew|damp/.test(t)) return 'fa-droplet'
	return 'fa-cloud-sun'
}

/**
 * The weather table for today: the season's, or the active unseason's.
 * @returns {string|undefined} The table name
 */
function currentWeatherTableName() {
	const cal = worldTimeToCalendar(game.time.worldTime)
	const activeUnseason = game.settings.get('dolmenwood', 'activeUnseason')
	const tableKey = CONFIG.DOLMENWOOD.unseasonWeatherTable[activeUnseason] ?? getSeason(cal.monthKey)
	return CONFIG.DOLMENWOOD.weatherTableNames[tableKey]
}

/**
 * Make a weather table result the current weather.
 * @param {TableResult} result - The weather table result
 * @param {number} roll - The roll it came from
 * @returns {Promise<{text: string, originalText: string, effects: string}>}
 */
async function setWeather(result, roll) {
	const weather = weatherFromResult(result)
	await game.settings.set('dolmenwood', 'currentWeather', { ...weather, roll })
	return weather
}

/**
 * A weather table drawn from the sidebar or a journal sets the weather (the draw posts its own chat).
 * @param {ChatMessage} message - A new chat message
 */
async function onWeatherTableDraw(message) {
	if (game.user !== game.users.activeGM) return
	const id = message.getFlag('core', 'RollTable')
	const total = message.rolls[0]?.total
	if (!id || total === undefined) return
	const names = Object.values(CONFIG.DOLMENWOOD.weatherTableNames)
	const isWeather = doc => names.includes(doc.name) || names.includes(originalName(doc))
	let table = game.tables.get(id)
	if (!table) {
		for (const pack of game.packs.filter(p => p.documentName === 'RollTable')) {
			const entry = (await pack.getIndex()).get(id)
			if (entry && isWeather(entry)) table = await pack.getDocument(id)
			if (entry) break
		}
	}
	if (!table || !isWeather(table)) return
	const [result] = table.getResultsForRoll(total)
	if (result) await setWeather(result, total)
}

/**
 * Pick today's weather from the current weather table (GM only).
 */
async function openSetWeatherDialog() {
	const tableName = currentWeatherTableName()
	const table = tableName ? await findRollTable(tableName) : null
	if (!table) return
	const current = game.settings.get('dolmenwood', 'currentWeather')?.text
	const options = table.results.contents
		.sort((a, b) => a.range[0] - b.range[0])
		.map(r => {
			const { text, originalText } = weatherFromResult(r)
			const checked = text === current ? ' checked' : ''
			return `<label class="calendar-unseason-option">
				<input type="radio" name="weather" value="${r.id}"${checked}>
				<span>${r.range[0]}${r.range[1] > r.range[0] ? `–${r.range[1]}` : ''}</span>
				<i class="fa-solid ${getWeatherIcon(originalText)}"></i>
				<span>${text}</span>
			</label>`
		}).join('')

	const id = await DialogV2.wait({
		window: { title: table.name },
		content: `<div class="calendar-unseason-form">${options}</div>`,
		buttons: [
			{
				action: 'set',
				label: game.i18n.localize('DOLMEN.Calendar.SetTimeConfirm'),
				icon: 'fas fa-check',
				callback: (event, button) => button.form.elements.weather.value
			},
			{ action: 'cancel', label: game.i18n.localize('DOLMEN.Cancel'), icon: 'fas fa-times' }
		],
		rejectClose: false
	})
	const result = table.results.get(id)
	if (result) await setWeather(result, result.range[0])
}

/**
 * Roll weather from the appropriate season/unseason table (GM only).
 * Saves result to world setting and posts a chat message.
 */
let lastWeatherDay = null
async function rollWeather(autoRoll = false) {
	if (!game.user.isGM) return
	if (autoRoll) {
		const cal = worldTimeToCalendar(game.time.worldTime)
		const dayKey = getNoteKey(cal.year, cal.monthKey, cal.day)
		if (lastWeatherDay === dayKey) return
		lastWeatherDay = dayKey
	}

	const tableName = currentWeatherTableName()
	if (!tableName) return

	const draw = await drawFromTableRaw(tableName)
	if (!draw) return

	const roll = draw.roll.total
	const { text, originalText, effects } = await setWeather(draw.result, roll)

	// Build effect badges for chat
	const effectLabels = {
		I: game.i18n.localize('DOLMEN.Calendar.Weather.Impeded'),
		V: game.i18n.localize('DOLMEN.Calendar.Weather.Visibility'),
		W: game.i18n.localize('DOLMEN.Calendar.Weather.Wet')
	}
	let effectsHtml = ''
	for (const flag of effects) {
		if (effectLabels[flag]) {
			effectsHtml += `<div style="margin-top: 0.25rem; font-size: 0.6875rem; opacity: 0.85;">\u26a0 ${effectLabels[flag]}</div>`
		}
	}

	const icon = getWeatherIcon(originalText)
	const chatTitle = game.i18n.localize('DOLMEN.Calendar.Weather.ChatTitle')
	const content = `
		<div style="padding: 0.25rem 0;">
			<div style="font-weight: 700; margin-bottom: 0.25rem;">
				<i class="fa-solid ${icon}"></i> ${chatTitle}
			</div>
			<div>
				<strong>${roll}</strong> &mdash; ${text}
			</div>
			${effectsHtml}
		</div>
	`

	ChatMessage.create({
		content,
		speaker: { alias: chatTitle },
		sound: CONFIG.sounds.dice
	})
}

/**
 * Build the full widget HTML.
 */
function renderWidget() {
	const worldTime = game.time.worldTime
	const cal = worldTimeToCalendar(worldTime)
	const season = getSeason(cal.monthKey)
	const { sunrise, sunset } = getDaylightHours(cal.monthKey)
	const { moon, phase, phaseIcon } = getMoonForDay(cal.dayOfYear)
	const { position, isDay } = getCelestialPosition(cal.hour + cal.minute / 60, sunrise, sunset)

	const monthName = game.i18n.localize(`DOLMEN.Months.${cal.monthKey}`)
	const seasonName = game.i18n.localize(`DOLMEN.Calendar.Seasons.${season}`)
	const moonName = game.i18n.localize(`DOLMEN.MoonNames.${moon}`)
	const phaseName = game.i18n.localize(`DOLMEN.MoonPhases.${phase}`)
	const seasonData = CONFIG.DOLMENWOOD.seasons[season]
	const activeUnseason = game.settings.get('dolmenwood', 'activeUnseason')
	const timeStr = `${String(cal.hour).padStart(2, '0')}:${String(cal.minute).padStart(2, '0')}`
	const dateStr = game.i18n.format('DOLMEN.Calendar.DateFormat', { day: ordinalDay(cal.day), dayNum: cal.day, month: monthName, year: cal.year })

	// Day name (weekday or wysenday)
	const { name: dayNameKey, isWysenday } = getDayName(cal.monthKey, cal.day)
	const dayDisplayName = isWysenday
		? dayNameKey
		: game.i18n.localize(`DOLMEN.Calendar.WeekDays.${dayNameKey}`)

	// Holiday
	const holiday = getHoliday(cal.monthKey, cal.day)
	let holidayHtml = ''
	if (holiday) {
		const holidays = holiday.split(' & ')
		if (holidays.length > 1) {
			const tooltipLines = holidays.map(h => `<div class="calendar-holiday-line"><i class="fa-solid fa-star"></i><span>${h}</span></div>`).join('')
			holidayHtml = `<div class="calendar-holiday-stripe">
				<div class="calendar-holiday-line tooltip"><i class="fa-solid fa-star"></i><span>${game.i18n.localize('DOLMEN.Calendar.MultipleHolidays')}</span>
					<span class="tooltiptext calendar-holiday-tooltip">${tooltipLines}</span>
				</div>
			</div>`
		} else {
			holidayHtml = `<div class="calendar-holiday-stripe">
				<div class="calendar-holiday-line"><i class="fa-solid fa-star"></i><span>${holidays[0]}</span></div>
			</div>`
		}
	}

	const arcSvg = renderArc(position, isDay, phaseIcon)
	const sky = computeSkyOpacities(cal.hour + cal.minute / 60, sunrise, sunset)
	const arcBg = `
		<img class="calendar-arc-bg" src="systems/dolmenwood/assets/calendar/night.webp" alt="" style="opacity: ${sky.night}">
		<img class="calendar-arc-bg" src="systems/dolmenwood/assets/calendar/sunrise.webp" alt="" style="opacity: ${sky.sunrise}">
		<img class="calendar-arc-bg" src="systems/dolmenwood/assets/calendar/midday.webp" alt="" style="opacity: ${sky.midday}">
		<img class="calendar-arc-bg" src="systems/dolmenwood/assets/calendar/evening.webp" alt="" style="opacity: ${sky.evening}">
	`

	const isGM = game.user.isGM
	const gmControls = isGM ? `
		<div class="calendar-gm-controls">
			<button type="button" class="calendar-gm-btn" data-advance="600" data-tooltip="DOLMEN.Calendar.Advance10Min">+10m</button>
			<button type="button" class="calendar-gm-btn" data-advance="3600" data-tooltip="DOLMEN.Calendar.Advance1Hr">+1h</button>
			<button type="button" class="calendar-gm-btn" data-advance="28800" data-tooltip="DOLMEN.Calendar.Advance8Hr">+8h</button>
		</div>
	` : ''

	// Weather bar data
	const weather = game.settings.get('dolmenwood', 'currentWeather')
	const hasWeather = weather && weather.text
	let weatherBarHtml = ''
	const weatherTextAttrs = isGM
		? `class="calendar-weather-text gm-clickable" data-tooltip="DOLMEN.Calendar.Weather.SetWeather"`
		: 'class="calendar-weather-text"'
	const travelBtn = `<a class="calendar-travel-roll" data-tooltip="DOLMEN.Travel.Title" aria-label="${game.i18n.localize('DOLMEN.Travel.Title')}"><i class="fa-solid fa-route"></i></a>`
	if (hasWeather) {
		const wIcon = getWeatherIcon(weather.originalText ?? weather.text)
		let badges = ''
		const badgeInfo = {
			I: game.i18n.localize('DOLMEN.Calendar.Weather.Impeded'),
			V: game.i18n.localize('DOLMEN.Calendar.Weather.Visibility'),
			W: game.i18n.localize('DOLMEN.Calendar.Weather.Wet')
		}
		for (const flag of (weather.effects || '')) {
			if (badgeInfo[flag]) {
				badges += `<span class="weather-badge weather-badge-${flag}" data-tooltip-text="${badgeInfo[flag]}">${flag}</span>`
			}
		}
		const rollBtn = isGM
			? `<a class="calendar-weather-roll" data-tooltip="DOLMEN.Calendar.Weather.RollWeather" aria-label="${game.i18n.localize('DOLMEN.Calendar.Weather.RollWeather')}"><i class="fa-solid fa-dice"></i></a>${travelBtn}`
			: ''
		weatherBarHtml = `
			<div class="calendar-weather-bar">
				<i class="fa-solid ${wIcon}"></i>
				<span ${weatherTextAttrs}>${weather.text}</span>
				${badges}
				${rollBtn}
			</div>`
	} else if (isGM) {
		weatherBarHtml = `
			<div class="calendar-weather-bar">
				<span ${weatherTextAttrs}>${game.i18n.localize('DOLMEN.Calendar.Weather.NoWeather')}</span>
				<a class="calendar-weather-roll" data-tooltip="DOLMEN.Calendar.Weather.RollWeather" aria-label="${game.i18n.localize('DOLMEN.Calendar.Weather.RollWeather')}"><i class="fa-solid fa-dice"></i></a>
				${travelBtn}
			</div>`
	}

	return `
		<div class="calendar-arc-container">${arcBg}${arcSvg}</div>
		<div class="calendar-row">
			${weatherBarHtml}
			<div class="calendar-bar">
				<div class="calendar-section calendar-day-name${isWysenday ? ' wysenday' : ''}">
					<span>${dayDisplayName}</span>
				</div>
				<div class="calendar-divider"></div>
				<div class="calendar-section calendar-date clickable">
					${holidayHtml}
					<i class="fa-solid fa-calendar-day"></i>
					<span>${dateStr}</span>
				</div>
				<div class="calendar-divider"></div>
				<div class="calendar-section calendar-time${isGM ? ' gm-clickable' : ''}">
					${gmControls}
					<i class="fa-solid fa-angles-up"></i>
					<i class="fa-solid fa-clock"></i>
					<span>${timeStr}</span>
					<i class="fa-solid fa-angles-up"></i>
				</div>
				<div class="calendar-divider"></div>
				<div class="calendar-section calendar-season${isGM ? ' gm-clickable' : ''}">
					${activeUnseason ? `<div class="calendar-unseason-stripe">
						<i class="${CONFIG.DOLMENWOOD.unseasons[activeUnseason]?.icon ?? 'fa-solid fa-bolt'}"></i>
						<span>${game.i18n.localize(`DOLMEN.Calendar.Unseasons.${activeUnseason}`)}</span>
					</div>` : ''}
					<i class="${seasonData.icon}"></i>
					<span>${seasonName}</span>
				</div>
				<div class="calendar-divider"></div>
				<div class="calendar-section calendar-moon">
					<img class="calendar-moon-icon" src="systems/dolmenwood/assets/calendar/${phaseIcon}.webp" alt="${phaseName}">
					<span>${moonName} (${phaseName})</span>
				</div>
			</div>
			${isGM ? `<div class="calendar-settings-bar">
				<a class="calendar-settings-btn" data-tooltip="DOLMEN.Calendar.SetDateTitle" aria-label="${game.i18n.localize('DOLMEN.Calendar.SetDateTitle')}"><i class="fa-solid fa-gear"></i></a>
			</div>` : ''}
		</div>
	`
}

/**
 * Position the widget below the hotbar with the arc nestled in a gap between slots 5 and 6.
 */
function updateWidgetPosition(widget) {
	const hotbar = document.getElementById('hotbar')
	if (!hotbar) return

	// Shrink hotbar slots and prevent 2-row collapse
	hotbar.classList.add('dolmen-calendar-active')
	hotbar.style.setProperty('--hotbar-size', '50px')
	const slot6 = hotbar.querySelector('#action-bar .slot:nth-child(6)')
	if (slot6) slot6.style.marginLeft = `${ARC_WIDTH}px`

	// Push hotbar up above the calendar
	hotbar.style.marginBottom = '3rem'

	// Center widget on the action bar (macro slots), ignoring asymmetric control buttons
	const actionBar = hotbar.querySelector('#action-bar')
	if (!actionBar) return
	const actionRect = actionBar.getBoundingClientRect()
	const widgetRect = widget.getBoundingClientRect()
	widget.style.left = `${actionRect.left + actionRect.width / 2 - widgetRect.width / 2}px`
}

/**
 * Inject or update the widget in the DOM.
 */
function injectWidget() {
	let widget = document.getElementById('dolmen-calendar-widget')
	if (!widget) {
		widget = document.createElement('div')
		widget.id = 'dolmen-calendar-widget'
		widget.classList.add('dolmen')
		document.body.appendChild(widget)
	}
	widget.innerHTML = renderWidget()
	attachListeners(widget)
	requestAnimationFrame(() => updateWidgetPosition(widget))
}

/**
 * Attach click listeners to GM controls.
 */
function attachListeners(widget) {
	for (const btn of widget.querySelectorAll('.calendar-gm-btn[data-advance]')) {
		btn.addEventListener('click', (e) => {
			e.stopPropagation()
			if (isDungeonTrackerAnimating()) return
			widget.classList.add('controls-active')
			const seconds = parseInt(btn.dataset.advance)
			game.time.advance(seconds)
		})
	}
	const dateSection = widget.querySelector('.calendar-date.clickable')
	if (dateSection) {
		dateSection.addEventListener('click', openNotesDialog)
	}
	const settingsBtn = widget.querySelector('.calendar-settings-btn')
	if (settingsBtn) {
		settingsBtn.addEventListener('click', (e) => {
			e.stopPropagation()
			openSetDateDialog()
		})
	}
	const timeSection = widget.querySelector('.calendar-time.gm-clickable')
	if (timeSection) {
		timeSection.addEventListener('click', openSetTimeDialog)
		timeSection.addEventListener('mouseleave', () => {
			const wasActive = widget.classList.contains('controls-active')
			widget.classList.remove('controls-active')
			if (wasActive) injectWidget()
		})
	}
	const seasonSection = widget.querySelector('.calendar-season.gm-clickable')
	if (seasonSection) {
		seasonSection.addEventListener('click', openSetUnseasonDialog)
	}
	const weatherBtn = widget.querySelector('.calendar-weather-roll')
	if (weatherBtn) {
		weatherBtn.addEventListener('click', (e) => {
			e.stopPropagation()
			rollWeather()
		})
	}
	widget.querySelector('.calendar-weather-text.gm-clickable')?.addEventListener('click', openSetWeatherDialog)
	const travelBtn = widget.querySelector('.calendar-travel-roll')
	if (travelBtn) {
		travelBtn.addEventListener('click', (e) => {
			e.stopPropagation()
			openTravelProcedureDialog()
		})
	}
}

/**
 * Build the inner HTML for the calendar date picker.
 */
function buildPickerContent(year, monthKey, selectedDay, { noteDays, readOnly } = {}) {
	const monthName = game.i18n.localize(`DOLMEN.Months.${monthKey}`)
	const weekDays = CONFIG.DOLMENWOOD.weekDays
	const holidays = CONFIG.DOLMENWOOD.holidays[monthKey] || {}
	const wysendays = CONFIG.DOLMENWOOD.wysendays[monthKey]
	const yearLabel = game.i18n.localize('DOLMEN.Calendar.Year')
	const moonChanges = getMoonChangesForMonth(monthKey)

	// Weekday headers
	const headers = weekDays.map(key => {
		const short = game.i18n.localize(`DOLMEN.Calendar.WeekDaysShort.${key}`)
		return `<th>${short}</th>`
	}).join('')

	// Day cells (4 rows x 7 cols = 28 regular days)
	let gridRows = ''
	for (let row = 0; row < 4; row++) {
		let cells = ''
		for (let col = 0; col < 7; col++) {
			const day = row * 7 + col + 1
			const selected = day === selectedDay ? ' selected' : ''
			const holiday = holidays[day]
			const holidayClass = holiday ? ' holiday' : ''
			const hasNotes = noteDays?.has(day) ? ' has-notes' : ''
			const moonChange = moonChanges.get(day)
			const moonDot = moonChange ? '<span class="moon-change-dot"></span>' : ''
			const titleParts = []
			if (moonChange) {
				const mn = game.i18n.localize(`DOLMEN.MoonNames.${moonChange.moon}`)
				const mp = game.i18n.localize(`DOLMEN.MoonPhases.${moonChange.phase}`)
				titleParts.push(`${mn} (${mp})`)
			}
			if (holiday) titleParts.push(holiday)
			const titleAttr = titleParts.length ? ` data-tooltip-text="${titleParts.join(' | ')}"` : ''
			cells += `<td><div class="calendar-picker-day${selected}${holidayClass}${hasNotes}" data-calendar-day="${day}"${titleAttr}>${day}${moonDot}</div></td>`
		}
		gridRows += `<tr>${cells}</tr>`
	}

	// Wysenday pills (days 29+)
	let wysendayHtml = ''
	if (wysendays && wysendays.length > 0) {
		const pills = wysendays.map((name, i) => {
			const day = 29 + i
			const selected = day === selectedDay ? ' selected' : ''
			const holiday = holidays[day]
			const holidayClass = holiday ? ' holiday' : ''
			const hasNotes = noteDays?.has(day) ? ' has-notes' : ''
			const moonChange = moonChanges.get(day)
			const moonDot = moonChange ? '<span class="moon-change-dot"></span>' : ''
			const titleParts = []
			if (moonChange) {
				const mn = game.i18n.localize(`DOLMEN.MoonNames.${moonChange.moon}`)
				const mp = game.i18n.localize(`DOLMEN.MoonPhases.${moonChange.phase}`)
				titleParts.push(`${mn} (${mp})`)
			}
			if (holiday) titleParts.push(holiday)
			const titleAttr = titleParts.length ? ` data-tooltip-text="${titleParts.join(' | ')}"` : ''
			return `<div class="calendar-picker-wysenday${selected}${holidayClass}${hasNotes}" data-calendar-day="${day}"${titleAttr}>${name}${moonDot}</div>`
		}).join('')
		wysendayHtml = `<div class="calendar-picker-wysendays">${pills}</div>`
	}

	const yearHtml = readOnly
		? `<span>${year}</span>`
		: `<input type="number" class="calendar-picker-year" value="${year}" min="1">`

	return `
		<div class="calendar-picker-nav">
			<button type="button" data-calendar-nav="prev-year" data-tooltip="DOLMEN.Calendar.PreviousYear" aria-label="${game.i18n.localize('DOLMEN.Calendar.PreviousYear')}">\u00AB</button>
			<button type="button" data-calendar-nav="prev-month" data-tooltip="DOLMEN.Calendar.PreviousMonth" aria-label="${game.i18n.localize('DOLMEN.Calendar.PreviousMonth')}">\u2039</button>
			<div class="calendar-picker-title">${monthName}, ${yearLabel} ${yearHtml}</div>
			<button type="button" data-calendar-nav="next-month" data-tooltip="DOLMEN.Calendar.NextMonth" aria-label="${game.i18n.localize('DOLMEN.Calendar.NextMonth')}">\u203A</button>
			<button type="button" data-calendar-nav="next-year" data-tooltip="DOLMEN.Calendar.NextYear" aria-label="${game.i18n.localize('DOLMEN.Calendar.NextYear')}">\u00BB</button>
		</div>
		<table class="calendar-picker-grid">
			<thead><tr>${headers}</tr></thead>
			<tbody>${gridRows}</tbody>
		</table>
		${wysendayHtml}
	`
}

/**
 * Open a calendar-style dialog to set the game date.
 */
function openSetDateDialog() {
	const cal = worldTimeToCalendar(game.time.worldTime)
	const monthKeys = Object.keys(CONFIG.DOLMENWOOD.months)

	const content = `<div class="calendar-picker" data-year="${cal.year}" data-month="${cal.monthKey}" data-selected-day="${cal.day}">
		${buildPickerContent(cal.year, cal.monthKey, cal.day)}
	</div>`

	function handlePickerClick(event) {
		const picker = document.querySelector('.calendar-picker')
		if (!picker) return

		// Day / wysenday selection
		const dayEl = event.target.closest('[data-calendar-day]')
		if (dayEl && picker.contains(dayEl)) {
			picker.querySelectorAll('.selected').forEach(el => el.classList.remove('selected'))
			dayEl.classList.add('selected')
			picker.dataset.selectedDay = dayEl.dataset.calendarDay
			return
		}

		// Nav buttons
		const navBtn = event.target.closest('[data-calendar-nav]')
		if (navBtn && picker.contains(navBtn)) {
			const action = navBtn.dataset.calendarNav
			let year = parseInt(picker.dataset.year)
			let monthIndex = monthKeys.indexOf(picker.dataset.month)
			let selectedDay = parseInt(picker.dataset.selectedDay)

			if (action === 'prev-year') year = Math.max(1, year - 1)
			else if (action === 'next-year') year++
			else if (action === 'prev-month') {
				monthIndex--
				if (monthIndex < 0) {
					monthIndex = monthKeys.length - 1
					year = Math.max(1, year - 1)
				}
			} else if (action === 'next-month') {
				monthIndex++
				if (monthIndex >= monthKeys.length) {
					monthIndex = 0
					year++
				}
			}

			const newMonthKey = monthKeys[monthIndex]
			const maxDays = CONFIG.DOLMENWOOD.months[newMonthKey].days
			selectedDay = Math.min(selectedDay, maxDays)

			picker.dataset.year = year
			picker.dataset.month = newMonthKey
			picker.dataset.selectedDay = selectedDay
			picker.innerHTML = buildPickerContent(year, newMonthKey, selectedDay)
		}
	}

	function handleYearInput(event) {
		if (!event.target.classList.contains('calendar-picker-year')) return
		const picker = document.querySelector('.calendar-picker')
		if (!picker) return
		const val = Math.max(1, parseInt(event.target.value) || 1)
		picker.dataset.year = val
	}

	document.addEventListener('click', handlePickerClick, true)
	document.addEventListener('input', handleYearInput, true)

	DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.Calendar.SetDateTitle') },
		content,
		buttons: [
			{
				action: 'set',
				label: game.i18n.localize('DOLMEN.Calendar.SetTimeConfirm'),
				icon: 'fas fa-check',
				callback: () => {
					const picker = document.querySelector('.calendar-picker')
					if (!picker) return
					const current = worldTimeToCalendar(game.time.worldTime)
					const year = parseInt(picker.dataset.year) || 1
					const monthKey = picker.dataset.month
					const day = parseInt(picker.dataset.selectedDay) || 1
					const newTime = calendarToWorldTime(year, monthKey, day, current.hour, current.minute)
					game.time.advance(newTime - game.time.worldTime)
				}
			},
			{
				action: 'cancel',
				label: game.i18n.localize('DOLMEN.Cancel'),
				icon: 'fas fa-times'
			}
		]
	}).finally(() => {
		document.removeEventListener('click', handlePickerClick, true)
		document.removeEventListener('input', handleYearInput, true)
	})
}

/**
 * Open a dialog to set the game time (hour and minute).
 */
function openSetTimeDialog() {
	const cal = worldTimeToCalendar(game.time.worldTime)

	const content = `
		<div class="calendar-time-form">
			<input type="number" class="calendar-time-hour" value="${String(cal.hour).padStart(2, '0')}" min="0" max="23">
			<span class="calendar-time-colon">:</span>
			<input type="number" class="calendar-time-minute" value="${String(cal.minute).padStart(2, '0')}" min="0" max="59">
		</div>
	`

	DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.Calendar.SetTimeTitle') },
		content,
		buttons: [
			{
				action: 'set',
				label: game.i18n.localize('DOLMEN.Calendar.SetTimeConfirm'),
				icon: 'fas fa-check',
				callback: (event, button) => {
					const form = button.closest('.dialog-content') ?? button.closest('.window-content')
					const hour = Math.min(Math.max(parseInt(form.querySelector('.calendar-time-hour')?.value) || 0, 0), 23)
					const minute = Math.min(Math.max(parseInt(form.querySelector('.calendar-time-minute')?.value) || 0, 0), 59)
					const current = worldTimeToCalendar(game.time.worldTime)
					const newTime = calendarToWorldTime(current.year, current.monthKey, current.day, hour, minute)
					game.time.advance(newTime - game.time.worldTime)
				}
			},
			{
				action: 'cancel',
				label: game.i18n.localize('DOLMEN.Cancel'),
				icon: 'fas fa-times'
			}
		]
	})
}

/**
 * Open a dialog to set or clear the active unseason.
 */
function openSetUnseasonDialog() {
	const cal = worldTimeToCalendar(game.time.worldTime)
	const current = game.settings.get('dolmenwood', 'activeUnseason')

	// Build radio options: "None" plus each unseason valid for the current month
	const unseasons = CONFIG.DOLMENWOOD.unseasons
	let options = `<label class="calendar-unseason-option">
		<input type="radio" name="unseason" value="" ${!current ? 'checked' : ''}>
		<span>${game.i18n.localize('DOLMEN.Calendar.UnseasonsNone')}</span>
	</label>`
	for (const [key, data] of Object.entries(unseasons)) {
		const valid = data.months.includes(cal.monthKey)
		const checked = current === key ? ' checked' : ''
		const disabled = !valid && current !== key ? ' disabled' : ''
		const name = game.i18n.localize(`DOLMEN.Calendar.Unseasons.${key}`)
		const cls = valid ? '' : ' class="calendar-unseason-unavailable"'
		options += `<label class="calendar-unseason-option"${cls}>
			<input type="radio" name="unseason" value="${key}"${checked}${disabled}>
			<i class="${data.icon}"></i>
			<span>${name}</span>
		</label>`
	}

	const content = `<div class="calendar-unseason-form">${options}</div>`

	DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.Calendar.SetUnseasonTitle') },
		content,
		buttons: [
			{
				action: 'set',
				label: game.i18n.localize('DOLMEN.Calendar.SetTimeConfirm'),
				icon: 'fas fa-check',
				callback: (event, button) => {
					const form = button.closest('.dialog-content') ?? button.closest('.window-content')
					const selected = form.querySelector('input[name="unseason"]:checked')
					const value = selected ? selected.value : ''
					game.settings.set('dolmenwood', 'activeUnseason', value)
				}
			},
			{
				action: 'cancel',
				label: game.i18n.localize('DOLMEN.Cancel'),
				icon: 'fas fa-times'
			}
		]
	})
}

/**
 * Get the note storage key for a given date.
 */
function getNoteKey(year, monthKey, day) {
	return `${year}-${monthKey}-${day}`
}

/**
 * Rebuild the notes dialog container if it is currently open.
 * Called from setting-change hooks so all clients stay in sync.
 */
function rebuildNotesContainer() {
	const c = document.querySelector('.calendar-notes-container')
	if (!c) return
	const year = parseInt(c.dataset.year)
	const monthKey = c.dataset.month
	const selectedDay = parseInt(c.dataset.selectedDay)
	const noteDays = getNoteDays(year, monthKey)
	c.innerHTML = `
		${buildPickerContent(year, monthKey, selectedDay, { noteDays, readOnly: true })}
		<div class="calendar-notes-panel">
			${buildNotesPanel(year, monthKey, selectedDay)}
		</div>
	`
}

/**
 * Handle calendar note socket events (GM only).
 * Players emit these since they cannot write world settings directly.
 */
export function handleCalendarSocket(data) {
	if (!game.user.isGM) return
	if (data.action === 'addCalendarNote') {
		const notes = foundry.utils.deepClone(game.settings.get('dolmenwood', 'calendarNotes'))
		if (!notes[data.key]) notes[data.key] = []
		notes[data.key].push(data.note)
		game.settings.set('dolmenwood', 'calendarNotes', notes)
	} else if (data.action === 'deleteCalendarNote') {
		// Players can't see GM-only notes, so they can't delete or edit them
		if (findNote(data.key, data.noteId)?.gmOnly) return
		const notes = foundry.utils.deepClone(game.settings.get('dolmenwood', 'calendarNotes'))
		if (!notes[data.key]) return
		notes[data.key] = notes[data.key].filter(n => n.id !== data.noteId)
		if (notes[data.key].length === 0) delete notes[data.key]
		game.settings.set('dolmenwood', 'calendarNotes', notes)
	} else if (data.action === 'updateCalendarNote') {
		const note = findNote(data.key, data.noteId)
		if (!note || note.gmOnly || hasSecrets(note)) return
		saveNoteEdit(data.key, data.noteId, data.changes ?? {})
	}
}

/**
 * Save an edited note to the world setting (GM only).
 */
async function saveNoteEdit(key, noteId, changes) {
	const notes = foundry.utils.deepClone(game.settings.get('dolmenwood', 'calendarNotes'))
	if (!applyNoteEdit(notes, key, noteId, changes)) return
	await game.settings.set('dolmenwood', 'calendarNotes', notes)
}

/**
 * Find a stored note by its date key and ID.
 */
function findNote(key, noteId) {
	return game.settings.get('dolmenwood', 'calendarNotes')[key]?.find(n => n.id === noteId)
}

/**
 * Whether a note's details have a secret block players can't see. The editor would show it to them.
 */
function hasSecrets(note) {
	const template = document.createElement('template')
	template.innerHTML = note.details || ''
	return !!template.content.querySelector('section.secret:not(.revealed)')
}

/**
 * Show a note's full subject and details, with a button to edit them.
 */
async function openNoteDetails(key, noteId) {
	const note = findNote(key, noteId)
	if (!note) return
	const details = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
		foundry.utils.cleanHTML(note.details || ''), { secrets: game.user.isGM })
	// An element, because DialogV2 strips parts of string content
	const content = document.createElement('div')
	content.innerHTML = `
		<div class="calendar-note-subject">${escapeHTML(note.text)}</div>
		<div class="calendar-note-details">${details || `<p class="calendar-notes-empty">${game.i18n.localize('DOLMEN.Calendar.Notes.NoDetails')}</p>`}</div>
	`
	const action = await DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.Calendar.Notes.Notification'), resizable: true },
		position: { width: 480 },
		content,
		buttons: [
			...(game.user.isGM || !hasSecrets(note)
				? [{ action: 'edit', label: game.i18n.localize('DOLMEN.Edit'), icon: 'fas fa-pen-to-square' }]
				: []),
			{ action: 'close', label: game.i18n.localize('DOLMEN.Close'), icon: 'fas fa-times', default: true }
		]
	})
	if (action === 'edit') await openNoteEditor(key, noteId)
}

/**
 * Edit a note's subject and details. Players' edits are saved by the GM's client.
 */
async function openNoteEditor(key, noteId) {
	const note = findNote(key, noteId)
	if (!note) return
	if (!game.users.activeGM) {
		ui.notifications.warn(game.i18n.localize('DOLMEN.Calendar.Notes.NoGM'))
		return
	}
	const changes = await DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.Calendar.Notes.EditNote'), resizable: true },
		position: { width: 560 },
		content: `
			<div class="form-group">
				<label>${game.i18n.localize('DOLMEN.Calendar.Notes.Subject')}</label>
				<input type="text" name="text" value="${escapeHTML(note.text)}">
			</div>
			<div class="calendar-note-editor"></div>
		`,
		render: (event, dialog) => {
			dialog.element.querySelector('.calendar-note-editor').replaceChildren(
				foundry.applications.elements.HTMLProseMirrorElement.create({ name: 'details', value: foundry.utils.cleanHTML(note.details || '') }))
		},
		buttons: [
			{
				action: 'save', label: game.i18n.localize('DOLMEN.Save'), icon: 'fas fa-save', default: true,
				callback: (event, button, dialog) => ({
					text: dialog.element.querySelector('[name="text"]').value,
					details: dialog.element.querySelector('prose-mirror').value
				})
			},
			{ action: 'cancel', label: game.i18n.localize('DOLMEN.Cancel'), icon: 'fas fa-times' }
		]
	})
	// Closed gives null, and Cancel gives its action name
	if (typeof changes !== 'object' || !changes) return
	if (game.user.isGM) await saveNoteEdit(key, noteId, changes)
	else game.socket.emit('system.dolmenwood', { action: 'updateCalendarNote', key, noteId, changes })
}

/**
 * Parse a note storage key (e.g. "1077-grimvold-5") into its parts.
 */
function parseNoteKey(key) {
	const idx1 = key.indexOf('-')
	const idx2 = key.indexOf('-', idx1 + 1)
	return {
		year: parseInt(key.substring(0, idx1)),
		monthKey: key.substring(idx1 + 1, idx2),
		day: parseInt(key.substring(idx2 + 1))
	}
}

/**
 * Decide whether a note (with origin date) should appear on the given target date,
 * given its recurrence pattern. Notes always show on their origin date.
 */
function noteAppliesToDate(note, origin, year, monthKey, day) {
	if (year === origin.year && monthKey === origin.monthKey && day === origin.day) {
		return true
	}
	const recurrence = note.recurrence || 'none'
	if (recurrence === 'none') return false

	const dayOfYear = CONFIG.DOLMENWOOD.monthOffsets[monthKey] + day
	const originDayOfYear = CONFIG.DOLMENWOOD.monthOffsets[origin.monthKey] + origin.day
	const afterOrigin = year > origin.year
		|| (year === origin.year && dayOfYear > originDayOfYear)
	if (!afterOrigin) return false

	if (recurrence === 'yearly') return monthKey === origin.monthKey && day === origin.day
	if (recurrence === 'monthly') return day === origin.day
	if (recurrence === 'weekly') {
		// Wysendays (day 29+) sit outside the weekday cycle, so weekly recurrence
		// only meaningfully applies to days 1–28.
		if (origin.day > 28 || day > 28) return false
		return ((day - 1) % 7) === ((origin.day - 1) % 7)
	}
	return false
}

/**
 * Get all notes (direct + recurring) that apply to a given calendar date.
 * Each entry returns the note plus its origin storage key (for deletion).
 */
function getNotesForDay(year, monthKey, day) {
	const all = game.settings.get('dolmenwood', 'calendarNotes')
	const result = []
	for (const [key, list] of Object.entries(all)) {
		const origin = parseNoteKey(key)
		for (const note of list) {
			if (noteAppliesToDate(note, origin, year, monthKey, day)) {
				result.push({ note, originKey: key })
			}
		}
	}
	return result
}

/**
 * Get set of days in a month that have notes visible to the current user.
 */
function getNoteDays(year, monthKey) {
	const isGM = game.user.isGM
	const days = new Set()
	const maxDays = CONFIG.DOLMENWOOD.months[monthKey].days
	for (let d = 1; d <= maxDays; d++) {
		const items = getNotesForDay(year, monthKey, d)
		if (items.some(({ note }) => isGM || !note.gmOnly)) days.add(d)
	}
	return days
}

/**
 * Build the notes panel HTML for a selected day.
 */
function buildNotesPanel(year, monthKey, day) {
	const isGM = game.user.isGM
	const dayItems = getNotesForDay(year, monthKey, day).filter(({ note }) => isGM || !note.gmOnly)
	const monthName = game.i18n.localize(`DOLMEN.Months.${monthKey}`)

	// Moon info for selected day
	const dayOfYear = CONFIG.DOLMENWOOD.monthOffsets[monthKey] + day
	const { moon, phase, phaseIcon } = getMoonForDay(dayOfYear)
	const moonName = game.i18n.localize(`DOLMEN.MoonNames.${moon}`)
	const phaseName = game.i18n.localize(`DOLMEN.MoonPhases.${phase}`)
	const moonInfoHtml = `
		<div class="calendar-note-moon">
			<img class="calendar-note-moon-icon" src="systems/dolmenwood/assets/calendar/${phaseIcon}.webp" alt="${phaseName}">
			<span class="calendar-note-moon-text">${moonName} (${phaseName})</span>
		</div>
	`

	// Holidays for this day (shown before user notes, not deletable)
	const holidays = CONFIG.DOLMENWOOD.holidays[monthKey] || {}
	const holiday = holidays[day]
	let holidayHtml = ''
	if (holiday) {
		holidayHtml = holiday.split(' & ').map(h =>
			`<div class="calendar-note-item calendar-note-holiday"><i class="fa-solid fa-star"></i><span class="calendar-note-text">${h}</span></div>`
		).join('')
	}

	let notesList = ''
	if (dayItems.length === 0 && !holiday) {
		notesList = `<div class="calendar-notes-empty">${game.i18n.localize('DOLMEN.Calendar.Notes.NoNotes')}</div>`
	} else {
		notesList = dayItems.map(({ note, originKey }) => {
			const badge = note.gmOnly
				? `<span class="calendar-note-badge gm-only">${game.i18n.localize('DOLMEN.Calendar.Notes.GmOnly')}</span>`
				: `<span class="calendar-note-badge everyone">${game.i18n.localize('DOLMEN.Calendar.Notes.Everyone')}</span>`
			const recurrence = escapeHTML(note.recurrence || 'none')
			const noteData = `data-note-id="${escapeHTML(note.id)}" data-origin-key="${escapeHTML(originKey)}"`
			const recurrenceIcon = recurrence !== 'none'
				? `<i class="fa-solid fa-rotate calendar-note-recurrence" data-tooltip="DOLMEN.Calendar.Notes.Recurrence${recurrence.charAt(0).toUpperCase() + recurrence.slice(1)}"></i>`
				: ''
			const canDelete = isGM || !note.gmOnly
			const del = canDelete
				? `<a class="calendar-note-delete" data-delete-note ${noteData} data-tooltip="DOLMEN.Calendar.Notes.DeleteNote" aria-label="${game.i18n.localize('DOLMEN.Calendar.Notes.DeleteNote')}"><i class="fa-solid fa-trash"></i></a>`
				: ''
			const detailsIcon = note.details ? '<i class="fa-solid fa-align-left calendar-note-has-details"></i>' : ''
			return `<div class="calendar-note-item">${badge}${recurrenceIcon}<button type="button" class="calendar-note-open" data-open-note ${noteData}><span>${escapeHTML(note.text)}</span>${detailsIcon}</button>${del}</div>`
		}).join('')
	}

	const gmCheckbox = isGM
		? `<label class="calendar-notes-gm-label"><input type="checkbox" class="calendar-notes-gm-check" checked> ${game.i18n.localize('DOLMEN.Calendar.Notes.GmOnly')}</label>`
		: ''
	const recurrenceSelect = `
		<select class="calendar-notes-recurrence" data-tooltip="DOLMEN.Calendar.Notes.Recurrence">
			<option value="none">${game.i18n.localize('DOLMEN.Calendar.Notes.RecurrenceNone')}</option>
			<option value="weekly">${game.i18n.localize('DOLMEN.Calendar.Notes.RecurrenceWeekly')}</option>
			<option value="monthly">${game.i18n.localize('DOLMEN.Calendar.Notes.RecurrenceMonthly')}</option>
			<option value="yearly">${game.i18n.localize('DOLMEN.Calendar.Notes.RecurrenceYearly')}</option>
		</select>
	`
	const addForm = `
		<div class="calendar-notes-add">
			<input type="text" class="calendar-notes-input" placeholder="${game.i18n.localize('DOLMEN.Calendar.Notes.Placeholder')}">
			${recurrenceSelect}
			<button type="button" class="calendar-notes-add-btn" data-tooltip="DOLMEN.Calendar.Notes.AddNote" aria-label="${game.i18n.localize('DOLMEN.Calendar.Notes.AddNote')}"><i class="fa-solid fa-plus"></i></button>
			${gmCheckbox}
		</div>
	`

	return `
		<div class="calendar-notes-header">${ordinalDay(day)} ${monthName}</div>
		${moonInfoHtml}
		<div class="calendar-notes-list">${holidayHtml}${notesList}</div>
		${addForm}
	`
}

/**
 * Open the calendar notes dialog.
 */
function openNotesDialog() {
	const cal = worldTimeToCalendar(game.time.worldTime)
	const monthKeys = Object.keys(CONFIG.DOLMENWOOD.months)

	function buildFullContent(year, monthKey, selectedDay) {
		const noteDays = getNoteDays(year, monthKey)
		return `
			${buildPickerContent(year, monthKey, selectedDay, { noteDays, readOnly: true })}
			<div class="calendar-notes-panel">
				${buildNotesPanel(year, monthKey, selectedDay)}
			</div>
		`
	}

	function rebuildContainer() {
		const c = document.querySelector('.calendar-notes-container')
		if (!c) return
		c.innerHTML = buildFullContent(parseInt(c.dataset.year), c.dataset.month, parseInt(c.dataset.selectedDay))
	}

	async function addNote() {
		const c = document.querySelector('.calendar-notes-container')
		if (!c) return
		const input = c.querySelector('.calendar-notes-input')
		const checkbox = c.querySelector('.calendar-notes-gm-check')
		const recurrenceEl = c.querySelector('.calendar-notes-recurrence')
		const text = input?.value?.trim()
		if (!text) return
		const key = getNoteKey(parseInt(c.dataset.year), c.dataset.month, parseInt(c.dataset.selectedDay))
		const gmOnly = game.user.isGM ? (checkbox?.checked ?? true) : false
		const recurrence = recurrenceEl?.value || 'none'
		const note = { id: foundry.utils.randomID(), text, gmOnly, recurrence }
		if (game.user.isGM) {
			const notes = foundry.utils.deepClone(game.settings.get('dolmenwood', 'calendarNotes'))
			if (!notes[key]) notes[key] = []
			notes[key].push(note)
			await game.settings.set('dolmenwood', 'calendarNotes', notes)
			rebuildContainer()
		} else {
			game.socket.emit('system.dolmenwood', { action: 'addCalendarNote', key, note })
		}
	}

	async function deleteNote(noteId, originKey) {
		if (!originKey) return
		if (game.user.isGM) {
			const notes = foundry.utils.deepClone(game.settings.get('dolmenwood', 'calendarNotes'))
			if (!notes[originKey]) return
			notes[originKey] = notes[originKey].filter(n => n.id !== noteId)
			if (notes[originKey].length === 0) delete notes[originKey]
			await game.settings.set('dolmenwood', 'calendarNotes', notes)
			rebuildContainer()
		} else {
			game.socket.emit('system.dolmenwood', { action: 'deleteCalendarNote', key: originKey, noteId })
		}
	}

	function handleClick(event) {
		const c = document.querySelector('.calendar-notes-container')
		if (!c) return

		const dayEl = event.target.closest('[data-calendar-day]')
		if (dayEl && c.contains(dayEl)) {
			c.dataset.selectedDay = dayEl.dataset.calendarDay
			rebuildContainer()
			return
		}

		const navBtn = event.target.closest('[data-calendar-nav]')
		if (navBtn && c.contains(navBtn)) {
			const action = navBtn.dataset.calendarNav
			let year = parseInt(c.dataset.year)
			let monthIndex = monthKeys.indexOf(c.dataset.month)
			let selectedDay = parseInt(c.dataset.selectedDay)
			if (action === 'prev-year') year = Math.max(1, year - 1)
			else if (action === 'next-year') year++
			else if (action === 'prev-month') {
				monthIndex--
				if (monthIndex < 0) {
					monthIndex = monthKeys.length - 1
					year = Math.max(1, year - 1)
				}
			} else if (action === 'next-month') {
				monthIndex++
				if (monthIndex >= monthKeys.length) {
					monthIndex = 0
					year++
				}
			}
			const newMonthKey = monthKeys[monthIndex]
			selectedDay = Math.min(selectedDay, CONFIG.DOLMENWOOD.months[newMonthKey].days)
			c.dataset.year = year
			c.dataset.month = newMonthKey
			c.dataset.selectedDay = selectedDay
			rebuildContainer()
			return
		}

		const delBtn = event.target.closest('[data-delete-note]')
		if (delBtn && c.contains(delBtn)) {
			deleteNote(delBtn.dataset.noteId, delBtn.dataset.originKey)
			return
		}

		const openBtn = event.target.closest('[data-open-note]')
		if (openBtn && c.contains(openBtn)) {
			openNoteDetails(openBtn.dataset.originKey, openBtn.dataset.noteId)
			return
		}

		if (event.target.closest('.calendar-notes-add-btn') && c.contains(event.target)) {
			addNote()
		}
	}

	function handleInput(event) {
		if (!event.target.classList.contains('calendar-picker-year')) return
		const c = document.querySelector('.calendar-notes-container')
		if (!c) return
		c.dataset.year = Math.max(1, parseInt(event.target.value) || 1)
	}

	function handleKeydown(event) {
		if (event.key === 'Enter' && event.target.classList.contains('calendar-notes-input')) {
			event.preventDefault()
			addNote()
		}
	}

	const content = `<div class="calendar-notes-container calendar-picker" data-year="${cal.year}" data-month="${cal.monthKey}" data-selected-day="${cal.day}">
		${buildFullContent(cal.year, cal.monthKey, cal.day)}
	</div>`

	document.addEventListener('click', handleClick, true)
	document.addEventListener('input', handleInput, true)
	document.addEventListener('keydown', handleKeydown, true)

	DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.Calendar.Notes.Title') },
		content,
		buttons: [{
			action: 'close',
			label: game.i18n.localize('DOLMEN.Close'),
			icon: 'fas fa-times'
		}]
	}).finally(() => {
		document.removeEventListener('click', handleClick, true)
		document.removeEventListener('input', handleInput, true)
		document.removeEventListener('keydown', handleKeydown, true)
	})
}

/**
 * Show note notifications when the day changes.
 */
function showDayNoteNotifications(year, monthKey, day) {
	const items = getNotesForDay(year, monthKey, day)
	if (items.length === 0) return
	const isGM = game.user.isGM
	const label = game.i18n.localize('DOLMEN.Calendar.Notes.Notification')
	for (const { note } of items) {
		if (note.gmOnly && !isGM) continue
		ui.notifications.info(`${label}: ${note.text}`)
	}
}

/**
 * Toggle widget visibility based on setting.
 */
function toggleWidget(visible) {
	const widget = document.getElementById('dolmen-calendar-widget')
	if (visible && !widget) {
		injectWidget()
	} else if (widget) {
		widget.classList.toggle('hidden', !visible)
		if (visible) {
			updateWidgetPosition(widget)
		} else {
			const hotbar = document.getElementById('hotbar')
			if (hotbar) {
				hotbar.style.marginBottom = ''
				hotbar.style.removeProperty('--hotbar-size')
				hotbar.classList.remove('dolmen-calendar-active')
				const slot6 = hotbar.querySelector('#action-bar .slot:nth-child(6)')
				if (slot6) slot6.style.marginLeft = ''
			}
		}
	}
}

/** Debounced resize handler reference for cleanup */
let resizeHandler = null

/** Track last day for note notifications */
let lastNotifiedDay = null

/**
 * Initialize the calendar widget. Called from the ready hook.
 */
export function initCalendarWidget() {
	const enabled = game.settings.get('dolmenwood', 'showCalendar')
	if (enabled) injectWidget()

	// Initialize day tracking for note notifications and weather
	const initCal = worldTimeToCalendar(game.time.worldTime)
	lastNotifiedDay = getNoteKey(initCal.year, initCal.monthKey, initCal.day)
	lastWeatherDay = lastNotifiedDay

	// Re-inject when hotbar renders (position may have changed)
	Hooks.on('renderHotbar', () => {
		if (game.settings.get('dolmenwood', 'showCalendar')) {
			injectWidget()
		}
	})

	// Reposition when sidebar collapses/expands (hotbar shifts)
	Hooks.on('collapseSidebar', () => {
		const widget = document.getElementById('dolmen-calendar-widget')
		if (widget && game.settings.get('dolmenwood', 'showCalendar')) {
			setTimeout(() => updateWidgetPosition(widget), 300)
		}
	})

	// Update display when world time changes + check for day-change notes
	Hooks.on('updateWorldTime', () => {
		if (game.settings.get('dolmenwood', 'showCalendar')) {
			injectWidget()
		}
		const cal = worldTimeToCalendar(game.time.worldTime)
		const dayKey = getNoteKey(cal.year, cal.monthKey, cal.day)
		const dayChanged = lastNotifiedDay !== null && dayKey !== lastNotifiedDay
		lastNotifiedDay = dayKey
		if (dayChanged) {
			showDayNoteNotifications(cal.year, cal.monthKey, cal.day)
			if (game.user === game.users.activeGM && game.settings.get('dolmenwood', 'autoWeather')) {
				rollWeather(true)
			}
		}
	})

	// Re-render when unseason, weather, or calendar notes setting changes
	// Listen on both create (first write in a new world) and update (subsequent writes)
	const onSettingChange = (setting) => {
		if ((setting.key === 'dolmenwood.activeUnseason' || setting.key === 'dolmenwood.currentWeather')
			&& game.settings.get('dolmenwood', 'showCalendar')) {
			injectWidget()
		}
		if (setting.key === 'dolmenwood.calendarNotes') {
			rebuildNotesContainer()
		}
	}
	Hooks.on('createSetting', onSettingChange)
	Hooks.on('updateSetting', onSettingChange)
	Hooks.on('createChatMessage', onWeatherTableDraw)

	// Reposition on window resize / fullscreen change
	resizeHandler = foundry.utils.debounce(() => {
		const widget = document.getElementById('dolmen-calendar-widget')
		if (widget && game.settings.get('dolmenwood', 'showCalendar')) {
			updateWidgetPosition(widget)
		}
	}, 100)
	window.addEventListener('resize', resizeHandler)
	document.addEventListener('fullscreenchange', resizeHandler)
}

export { toggleWidget }
