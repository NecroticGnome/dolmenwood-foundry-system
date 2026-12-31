/* global game, Hooks, foundry, Roll, ChatMessage, CONFIG, canvas, fromUuidSync, ui */

import { originalName } from '../utils/original-names.js'
import { findRollTable } from '../utils/roll-tables.js'
import { partyWrites } from '../party/party-rules.js'
import { findLightItems, getLight, getSpentFuel } from './light-sources.js'

const { DialogV2 } = foundry.applications.api

const SQUARE_COUNT = 8
const TURN_SECONDS = 600 // 10 minutes
const REST_THRESHOLD = 48 // 8 hours — prompt instead of auto-animate
const SLIDE_NORMAL = 400
const SLIDE_FAST = 150 // 1 hour (6 turns)
const TORCH_DURATION = 6 // 6 turns = 1 hour
const LANTERN_DURATION = 24 // 24 turns = 4 hours

let previousWorldTime = null
let widgetEl = null
let animating = false
let pendingTurns = 0
let currentSlideMs = SLIDE_NORMAL
let batchTotal = 0
let turnCounter = 1 // turn number under the frame (index 1)
let restBaseline = 0 // turn the rest interval is measured from (last rest)
let lightSources = []
let trackerPaused = true // overwritten by loadTrackerPaused() on init

/**
 * Whether a rest reminder falls on the given turn. Measured from restBaseline
 * (the last rest) so resetting the rest count re-bases the interval.
 */
function isRestTurn(turnNum) {
	const restInterval = game.settings.get('dolmenwood', 'restInterval')
	return restInterval > 0 && turnNum > restBaseline
		&& (turnNum - restBaseline) % restInterval === 0
}

/**
 * Return the icon class for a given turn number, or null.
 * Rest interval turn: rest icon (takes priority). Encounter interval turn: roll icon.
 */
function getSquareIcon(turnNum) {
	if (turnNum <= 0) return null
	const encounterInterval = game.settings.get('dolmenwood', 'encounterInterval')
	if (isRestTurn(turnNum)) return 'fa-solid fa-snooze'
	if (encounterInterval > 0 && turnNum % encounterInterval === 0) return 'fa-solid fa-dice'
	return null
}

/**
 * Create a square element for the given turn number.
 */
function createSquare(turnNum, faded) {
	const sq = document.createElement('div')
	sq.className = 'dungeon-square'
	sq.dataset.turn = turnNum
	if (faded) sq.classList.add('faded')
	const numEl = document.createElement('span')
	numEl.className = 'square-number'
	numEl.textContent = turnNum
	sq.appendChild(numEl)
	const icon = getSquareIcon(turnNum)
	if (icon) {
		const i = document.createElement('i')
		i.className = `${icon} square-event`
		sq.appendChild(i)
	}
	return sq
}

// ── Light Source Management ──

function loadLightSources() {
	try {
		lightSources = game.settings.get('dolmenwood', 'lightSources') ?? []
	} catch {
		lightSources = []
	}
}

function saveLightSources() {
	if (!game.user.isGM) return
	game.settings.set('dolmenwood', 'lightSources', lightSources)
}

function saveTrackerPaused() {
	if (!game.user.isGM) return
	game.settings.set('dolmenwood', 'trackerPaused', trackerPaused)
}

function saveTurnCounter() {
	if (!game.user.isGM) return
	game.settings.set('dolmenwood', 'trackerTurn', turnCounter)
}

function saveRestBaseline() {
	if (!game.user.isGM) return
	game.settings.set('dolmenwood', 'trackerRestBaseline', restBaseline)
}

/**
 * Re-base the rest interval to the current turn (players rested early).
 * The next rest reminder then falls restInterval turns from now.
 */
function resetRestTimer() {
	if (!game.user.isGM) return
	restBaseline = turnCounter
	saveRestBaseline()
	rebuildSquares()
}

/**
 * Setting onChange handler — updates local pause state and button.
 */
export function onTrackerPausedChanged(value) {
	trackerPaused = value
	updatePauseButton()
}

/**
 * Setting onChange handler — syncs turn counter from GM to players.
 */
export function onTurnCounterChanged(value) {
	if (game.user.isGM) return
	turnCounter = value
	rebuildSquares()
}

/**
 * Setting onChange handler — syncs rest baseline from GM to players.
 */
export function onRestBaselineChanged(value) {
	if (game.user.isGM) return
	restBaseline = value
	rebuildSquares()
}

export function isDungeonTrackerAnimating() {
	return animating
}

/**
 * Run token and item updates one after another, so lights that expire together
 * don't both read the same quantity. Fuel can come from a party's stash, so they share its queue.
 */
function queueTokenUpdate(update) {
	partyWrites(update).catch(err => console.error(err))
}

/**
 * Light all tokens of an actor from its running timers, or restore the tokens' own light when none are left.
 * @param {string} [uuid] The actor's UUID
 */
function updateActorLight(uuid) {
	if (!uuid) return
	const setting = key => game.settings.get('dolmenwood', key)
	// read now: lightSources can be replaced before the queued update runs
	const lit = setting('tokenLights') ? lightSources.findLast(s => s.actor === uuid && !s.paused) : undefined
	queueTokenUpdate(async () => {
		const actor = fromUuidSync(uuid)
		if (!actor) return
		const light = new foundry.data.LightData(lit && {
			// timers from before lanterns were remembered use the first one carried
			...getLight(lit.type, actor.items.get(lit.item) ?? findLightItems(lit.type, actor.items)[0]),
			color: setting(`${lit.type}Color`),
			animation: { type: setting(`${lit.type}Animation`) || null }
		}).toObject()
		// Foundry also lists unsaved copies of tokens, which can't be updated
		const tokens = actor.getDependentTokens({ linked: true }).filter(t => game.scenes.get(t.parent?.id)?.tokens.get(t.id) === t)
		for (const token of tokens) {
			const saved = token.getFlag('dolmenwood', 'savedLight')
			if (lit) {
				await token.update({ light, ...(!saved && { 'flags.dolmenwood.savedLight': token.toObject().light }) })
			} else if (saved) {
				await token.update({ light: saved })
				await token.unsetFlag('dolmenwood', 'savedLight')
			}
		}
	})
}

/**
 * Setting onChange handler — applies the token light settings to the lights already burning.
 */
export function onTokenLightsChanged() {
	if (game.user.isActiveGM) new Set(lightSources.map(s => s.actor)).forEach(uuid => updateActorLight(uuid))
}

/**
 * Take the burnt torch or oil flask from the character.
 */
function spendFuel(source) {
	if (!source.actor || !game.settings.get('dolmenwood', 'tokenLights')) return
	queueTokenUpdate(async () => {
		const fuel = getSpentFuel(source.type, fromUuidSync(source.actor)?.items ?? [])
		if (!fuel) return
		if (fuel.left > 0) await fuel.item.update({ 'system.quantity': fuel.left })
		else await fuel.item.delete()
	})
}

/**
 * Ask which player token carries the light: one choice per lantern carried, then tokens without one.
 */
async function showLightDialog(type) {
	if (!game.user.isGM) return
	if (!game.settings.get('dolmenwood', 'tokenLights')) return addLightSource(type)
	const bearers = (canvas.scene?.tokens.contents ?? [])
		.flatMap(token => {
			const { actor } = token
			const items = actor ? findLightItems(type, actor.items) : []
			if (!items.length) return actor?.hasPlayerOwner || actor?.type === 'Party' ? [{ token, item: null }] : []
			return (type === 'torch' ? items.slice(0, 1) : items).map(item => ({ token, item }))
		})
		.sort((a, b) => !!b.item - !!a.item || a.token.name.localeCompare(b.token.name))
	if (!bearers.length) return addLightSource(type)

	const options = bearers.map(({ token, item }) => {
		const label = item ? `${token.name} – ${item.name}` : token.name
		const lantern = type === 'lantern' && item ? ` data-item="${item.id}"` : ''
		return `<option value="${token.actor.uuid}"${lantern}>${foundry.utils.escapeHTML(label)}</option>`
	})
	const title = game.i18n.localize(type === 'torch'
		? 'DOLMEN.DungeonTracker.Torch'
		: 'DOLMEN.DungeonTracker.Lantern')
	const choice = await DialogV2.prompt({
		window: { title },
		content: `
			<div class="form-group">
				<label>${game.i18n.localize('DOLMEN.DungeonTracker.LightToken')}</label>
				<select name="token" autofocus>
					${options.join('')}
					<option value="">${game.i18n.localize('DOLMEN.DungeonTracker.LightNoToken')}</option>
				</select>
			</div>`,
		ok: {
			label: game.i18n.localize('DOLMEN.DungeonTracker.LightConfirm'),
			icon: type === 'torch' ? 'fa-solid fa-fire-flame-curved' : 'fa-solid fa-lightbulb',
			callback: (event, button) => button.form.elements.token.selectedOptions[0]
		},
		rejectClose: false
	})
	if (choice) addLightSource(type, choice.value, choice.dataset.item)
}

/**
 * Whether a user may light an actor's torches and lanterns from the Token HUD.
 */
function canUseHudLights(user, actor) {
	const setting = key => game.settings.get('dolmenwood', key)
	if (!setting('showDungeonTracker') || !setting('tokenLights') || !actor?.testUserPermission(user, 'OWNER')) return false
	// burning a party's torch takes it from the stash
	return user.isGM || (setting('playerLights') && (actor.type !== 'Party' || actor.system.playersMayTake))
}

const findActorLight = (type, actor) => lightSources.findLast(s => s.type === type && s.actor === actor.uuid)

/**
 * Light an actor's torch or lantern, or pause or resume the one they already lit.
 */
function toggleActorLight(type, actor) {
	const source = findActorLight(type, actor)
	if (source) togglePauseLight(source.id)
	else addLightSource(type, actor.uuid, type === 'lantern' ? findLightItems(type, actor.items)[0]?.id : undefined)
}

/**
 * Token HUD button click. Players ask the GM's client, since they can't write world settings.
 */
function onHudLightClick(type, actor) {
	if (!findActorLight(type, actor) && !getSpentFuel(type, actor.items)) {
		ui.notifications.warn(game.i18n.format('DOLMEN.DungeonTracker.LanternNoFuel', { name: actor.name }))
	} else if (game.user.isGM) {
		toggleActorLight(type, actor)
	} else if (game.users.activeGM) {
		game.socket.emit('system.dolmenwood', { action: 'toggleLight', type, actorUuid: actor.uuid })
	} else {
		ui.notifications.warn(game.i18n.localize('DOLMEN.DungeonTracker.LightNoGM'))
	}
}

/**
 * Socket handler — lights a player's torch or lantern on the active GM's client.
 * @param {object} data
 * @param {string} userId The sender, as given by the server
 */
export function handleLightSocket(data, userId) {
	if (data.action !== 'toggleLight' || !game.user.isActiveGM) return
	const { type, actorUuid } = data
	const actor = fromUuidSync(actorUuid)
	const user = game.users.get(userId)
	if (!['torch', 'lantern'].includes(type) || !user || !canUseHudLights(user, actor)) return
	const canLight = findLightItems(type, actor.items).length && getSpentFuel(type, actor.items)
	if (findActorLight(type, actor) || canLight) toggleActorLight(type, actor)
}

/**
 * Add a button to the Token HUD for each kind of light the character carries or has lit.
 */
function onRenderTokenHUD(hud, html) {
	const actor = hud.object?.actor
	if (!canUseHudLights(game.user, actor)) return
	for (const type of ['torch', 'lantern']) {
		const source = findActorLight(type, actor)
		if (!source && !findLightItems(type, actor.items).length) continue
		const lit = !!source && !source.paused
		const button = document.createElement('button')
		button.type = 'button'
		button.className = `control-icon dolmen-light ${type}${lit ? ' active' : ''}`
		button.dataset.tooltip = ''
		button.ariaLabel = game.i18n.localize(`DOLMEN.DungeonTracker.${lit ? 'PutOut' : 'Light'}${type === 'torch' ? 'Torch' : 'Lantern'}`)
		button.innerHTML = `<i class="fa-solid ${type === 'torch' ? 'fa-fire-flame-curved' : 'fa-lightbulb'}" inert></i>`
		button.addEventListener('click', () => onHudLightClick(type, actor))
		html.querySelector('.col.left')?.append(button)
	}
}

function addLightSource(type, actor, item) {
	if (!game.user.isGM) return
	const duration = type === 'torch' ? TORCH_DURATION : LANTERN_DURATION
	lightSources.push({
		id: foundry.utils.randomID(),
		type,
		remaining: duration,
		paused: false,
		...(actor && { actor }),
		...(item && { item })
	})
	saveLightSources()
	updateActorLight(actor)
	renderLightBars()
	renderLightPanel()
}

function addTimer(name, duration, gmOnly) {
	if (!game.user.isGM) return
	lightSources.push({
		id: foundry.utils.randomID(),
		type: 'timer',
		remaining: duration,
		paused: false,
		name,
		gmOnly: !!gmOnly
	})
	saveLightSources()
	renderLightBars()
	renderLightPanel()
}

/**
 * Light sources visible to the current user. GM-only timers are hidden
 * from players (the full list is broadcast via the world setting, so the
 * filtering happens here at render time).
 */
function visibleLightSources() {
	if (game.user.isGM) return lightSources
	return lightSources.filter(s => !s.gmOnly)
}

async function showAddTimerDialog() {
	if (!game.user.isGM) return
	const nameLabel = game.i18n.localize('DOLMEN.DungeonTracker.TimerName')
	const durationLabel = game.i18n.localize('DOLMEN.DungeonTracker.TimerDuration')
	const gmOnlyLabel = game.i18n.localize('DOLMEN.DungeonTracker.TimerGMOnly')

	const result = await DialogV2.prompt({
		window: { title: game.i18n.localize('DOLMEN.DungeonTracker.AddTimer') },
		content: `
			<div class="form-group">
				<label>${nameLabel}</label>
				<input type="text" name="timerName" autofocus>
			</div>
			<div class="form-group">
				<label>${durationLabel}</label>
				<input type="number" name="timerDuration" value="6" min="1">
			</div>
			<div class="form-group">
				<label>${gmOnlyLabel}</label>
				<input type="checkbox" name="timerGMOnly">
			</div>`,
		ok: {
			label: game.i18n.localize('DOLMEN.DungeonTracker.AddTimer'),
			icon: 'fa-solid fa-hourglass',
			callback: (event, button) => {
				const name = button.form.elements.timerName.value.trim() || game.i18n.localize('DOLMEN.DungeonTracker.Timer')
				const duration = parseInt(button.form.elements.timerDuration.value) || 6
				const gmOnly = button.form.elements.timerGMOnly.checked
				return { name, duration, gmOnly }
			}
		},
		rejectClose: false
	})

	if (result) {
		addTimer(result.name, result.duration, result.gmOnly)
	}
}

async function showSettingsDialog() {
	if (!game.user.isGM) return

	const encounterChance = game.settings.get('dolmenwood', 'encounterChance')
	const encounterDie = game.settings.get('dolmenwood', 'encounterDie')
	const encounterInterval = game.settings.get('dolmenwood', 'encounterInterval')
	const restInterval = game.settings.get('dolmenwood', 'restInterval')
	const encounterTable = game.settings.get('dolmenwood', 'encounterTable')
	const encounterAutoRoll = game.settings.get('dolmenwood', 'encounterAutoRoll')
	const encounterPublicRoll = game.settings.get('dolmenwood', 'encounterPublicRoll')
	const tableAutoRoll = game.settings.get('dolmenwood', 'tableAutoRoll')
	const tablePublicRoll = game.settings.get('dolmenwood', 'tablePublicRoll')

	const chanceLbl = game.i18n.localize('DOLMEN.DungeonTracker.EncounterSettingName')
	const intervalLbl = game.i18n.localize('DOLMEN.DungeonTracker.EncounterIntervalLabel')
	const restLbl = game.i18n.localize('DOLMEN.DungeonTracker.RestIntervalLabel')
	const tableLbl = game.i18n.localize('DOLMEN.DungeonTracker.EncounterTableLabel')
	const autoRollLbl = game.i18n.localize('DOLMEN.DungeonTracker.AutoRoll')
	const publicRollLbl = game.i18n.localize('DOLMEN.DungeonTracker.PublicRoll')
	const noneLbl = game.i18n.localize('DOLMEN.DungeonTracker.EncounterTableNone')
	const inLbl = game.i18n.localize('DOLMEN.DungeonTracker.EncounterChanceIn')

	// Chance is "X-in-die"; the chance options depend on the chosen die.
	const buildChanceOptions = (die, selected) => {
		let html = ''
		for (let i = 1; i <= die; i++) {
			html += `<option value="${i}"${selected === i ? ' selected' : ''}>${i}</option>`
		}
		return html
	}
	const dieChoices = [4, 6, 8, 10, 12, 20]
	const chanceOptions = buildChanceOptions(encounterDie, encounterChance)
	const dieOptions = dieChoices
		.map(d => `<option value="${d}"${encounterDie === d ? ' selected' : ''}>d${d}</option>`)
		.join('')

	const tableOptions = [`<option value=""${!encounterTable ? ' selected' : ''}>${noneLbl}</option>`]
	// the world's tables and the compendiums', a name once (findRollTable draws the world's first)
	const tables = [...game.tables]
	for (const pack of game.packs.filter(p => p.documentName === 'RollTable')) tables.push(...await pack.getIndex())
	const prefixes = ['encounter table:', game.settings.get('dolmenwood', 'encounterTablePrefix').trim().toLowerCase()].filter(Boolean)
	const listed = table => [table.name, originalName(table)].some(n => prefixes.some(p => n?.toLowerCase().startsWith(p)))
	const tableNames = new Set(tables.filter(listed).map(table => table.name))
	for (const name of [...tableNames].sort((a, b) => a.localeCompare(b))) {
		const sel = encounterTable === name ? ' selected' : ''
		const safe = foundry.utils.escapeHTML(name)
		tableOptions.push(`<option value="${safe}"${sel}>${safe}</option>`)
	}

	const hookId = Hooks.once('renderDialogV2', (dialog) => {
		const el = dialog.element
		for (const group of el.querySelectorAll('.form-group')) {
			for (const child of group.children) {
				child.style.flex = '1'
				if (child.tagName === 'LABEL') child.style.whiteSpace = 'nowrap'
			}
		}
		const encInterval = el.querySelector('[name="encounterInterval"]')
		const encChance = el.querySelector('[name="encounterChance"]')
		const encDie = el.querySelector('[name="encounterDie"]')
		const encAuto = el.querySelector('[name="encounterAutoRoll"]')
		const encPublic = el.querySelector('[name="encounterPublicRoll"]')
		const tblSelect = el.querySelector('[name="encounterTable"]')
		const tblAuto = el.querySelector('[name="tableAutoRoll"]')
		const tblPublic = el.querySelector('[name="tablePublicRoll"]')
		const syncDisabled = () => {
			const intervalOff = parseInt(encInterval.value) === 0
			encChance.disabled = intervalOff
			encDie.disabled = intervalOff
			encAuto.disabled = intervalOff
			encPublic.disabled = intervalOff
			const tableOff = intervalOff || !encAuto.checked
			tblSelect.disabled = tableOff
			tblAuto.disabled = tableOff
			tblPublic.disabled = tableOff
		}
		syncDisabled()
		encInterval.addEventListener('input', syncDisabled)
		encAuto.addEventListener('change', syncDisabled)
		// Repopulate the chance options (1..die) when the die changes,
		// clamping the current selection to the new maximum.
		encDie.addEventListener('change', () => {
			const die = parseInt(encDie.value)
			const selected = Math.min(parseInt(encChance.value) || 1, die)
			encChance.innerHTML = buildChanceOptions(die, selected)
		})
	})

	const result = await DialogV2.prompt({
		window: { title: game.i18n.localize('DOLMEN.DungeonTracker.Settings') },
		content: `
			<div class="form-group">
				<label>${restLbl}</label>
				<input type="number" name="restInterval" value="${restInterval}" min="0">
			</div>
			<div class="form-group">
				<label>${intervalLbl}</label>
				<input type="number" name="encounterInterval" value="${encounterInterval}" min="0">
			</div>
			<div class="form-group">
				<label>${chanceLbl}</label>
				<div class="encounter-chance-controls" style="display:flex;gap:0.4rem;align-items:center;flex:1">
					<select name="encounterChance" style="flex:1">${chanceOptions}</select>
					<span style="white-space:nowrap">${inLbl}</span>
					<select name="encounterDie" style="flex:1">${dieOptions}</select>
				</div>
			</div>
			<div style="display:flex;gap:1rem;justify-content:flex-end;margin-top:-0.25rem">
				<label style="white-space:nowrap;font-size:0.8rem"><input type="checkbox" name="encounterAutoRoll"${encounterAutoRoll ? ' checked' : ''}> ${autoRollLbl}</label>
				<label style="white-space:nowrap;font-size:0.8rem"><input type="checkbox" name="encounterPublicRoll"${encounterPublicRoll ? ' checked' : ''}> ${publicRollLbl}</label>
			</div>
			<div class="form-group">
				<label>${tableLbl}</label>
				<select name="encounterTable">${tableOptions.join('')}</select>
			</div>
			<div style="display:flex;gap:1rem;justify-content:flex-end;margin-top:-0.25rem">
				<label style="white-space:nowrap;font-size:0.8rem"><input type="checkbox" name="tableAutoRoll"${tableAutoRoll ? ' checked' : ''}> ${autoRollLbl}</label>
				<label style="white-space:nowrap;font-size:0.8rem"><input type="checkbox" name="tablePublicRoll"${tablePublicRoll ? ' checked' : ''}> ${publicRollLbl}</label>
			</div>`,
		ok: {
			label: game.i18n.localize('DOLMEN.DungeonTracker.SettingsSave'),
			icon: 'fa-solid fa-check',
			callback: (event, button) => {
				const rest = parseInt(button.form.elements.restInterval.value)
				const interval = parseInt(button.form.elements.encounterInterval.value)
				const die = parseInt(button.form.elements.encounterDie.value) || 6
				return {
					chance: Math.min(parseInt(button.form.elements.encounterChance.value) || 1, die),
					die,
					interval: isNaN(interval) ? 2 : interval,
					rest: isNaN(rest) ? 6 : rest,
					table: button.form.elements.encounterTable.value,
					encounterAutoRoll: button.form.elements.encounterAutoRoll.checked,
					encounterPublicRoll: button.form.elements.encounterPublicRoll.checked,
					tableAutoRoll: button.form.elements.tableAutoRoll.checked,
					tablePublicRoll: button.form.elements.tablePublicRoll.checked
				}
			}
		},
		rejectClose: false
	})

	Hooks.off('renderDialogV2', hookId)

	if (result) {
		await game.settings.set('dolmenwood', 'encounterChance', result.chance)
		await game.settings.set('dolmenwood', 'encounterDie', result.die)
		await game.settings.set('dolmenwood', 'encounterInterval', result.interval)
		await game.settings.set('dolmenwood', 'restInterval', result.rest)
		await game.settings.set('dolmenwood', 'encounterTable', result.table)
		await game.settings.set('dolmenwood', 'encounterAutoRoll', result.encounterAutoRoll)
		await game.settings.set('dolmenwood', 'encounterPublicRoll', result.encounterPublicRoll)
		await game.settings.set('dolmenwood', 'tableAutoRoll', result.tableAutoRoll)
		await game.settings.set('dolmenwood', 'tablePublicRoll', result.tablePublicRoll)
		rebuildSquares()
	}
}

function removeLightSource(id) {
	if (!game.user.isGM) return
	const removed = lightSources.find(s => s.id === id)
	lightSources = lightSources.filter(s => s.id !== id)
	saveLightSources()
	updateActorLight(removed?.actor)
	renderLightBars()
	renderLightPanel()
}

function togglePauseLight(id) {
	if (!game.user.isGM) return
	const source = lightSources.find(s => s.id === id)
	if (source) {
		source.paused = !source.paused
		saveLightSources()
		updateActorLight(source.actor)
		renderLightBars()
		renderLightPanel()
	}
}

/**
 * Update the pause button icon/state to match trackerPaused.
 */
function updatePauseButton() {
	if (!widgetEl) return
	const btn = widgetEl.querySelector('.tracker-pause-btn')
	if (!btn) return
	const icon = trackerPaused ? 'fa-play' : 'fa-pause'
	btn.innerHTML = `<i class="fa-solid ${icon}"></i>`
	btn.dataset.tooltip = trackerPaused ? 'DOLMEN.DungeonTracker.Resume' : 'DOLMEN.DungeonTracker.Pause'
	btn.ariaLabel = game.i18n.localize(btn.dataset.tooltip)
	if (game.tooltip.element === btn) game.tooltip.activate(btn)
	btn.classList.toggle('active', trackerPaused)
}

/**
 * Render light bars inside each visible dungeon square.
 * Each source covers squares from the current turn (offset 0) through
 * remaining-1 turns ahead, clamped to the 6 visible squares.
 */
function renderLightBars() {
	if (!widgetEl) return
	const sources = visibleLightSources()
	const squares = widgetEl.querySelectorAll('.dungeon-square')
	for (const sq of squares) {
		const oldBars = sq.querySelector('.light-bars')
		if (oldBars) oldBars.remove()
		const oldTimers = sq.querySelector('.timer-end-row')
		if (oldTimers) oldTimers.remove()

		const turn = parseInt(sq.dataset.turn)
		const offset = turn - turnCounter // 0 = current, 1 = next, etc.

		// Light source bars (torch/lantern only)
		const barsForSquare = sources.filter(s =>
			s.type !== 'timer' && offset >= 0 && offset < Math.min(s.remaining, 6)
		)
		if (barsForSquare.length > 0) {
			const barsEl = document.createElement('div')
			barsEl.className = 'light-bars'
			for (const source of barsForSquare) {
				const bar = document.createElement('div')
				bar.className = `light-bar ${source.type}`
				if (source.paused) bar.classList.add('paused')
				if (source.remaining <= 2 && !source.paused) bar.classList.add('warning')
				barsEl.appendChild(bar)
			}
			sq.appendChild(barsEl)
		}

		// Timer expiry icons (max 3 per square)
		const timersHere = sources.filter(s =>
			s.type === 'timer' && !s.paused && offset >= 0 && offset === s.remaining - 1
		)
		if (timersHere.length > 0) {
			const row = document.createElement('div')
			row.className = 'timer-end-row'
			for (const timer of timersHere.slice(0, 3)) {
				const icon = document.createElement('i')
				icon.className = 'fa-solid fa-hourglass-end timer-end'
				if (timer.remaining <= 2) icon.classList.add('warning')
				icon.dataset.tooltipText = timer.name
				row.appendChild(icon)
			}
			sq.appendChild(row)
		}
	}
}

/**
 * Build/update the light control panel content.
 */
function renderLightPanel() {
	if (!widgetEl) return
	const panel = widgetEl.querySelector('.dungeon-light-panel')
	if (!panel) return

	panel.innerHTML = ''

	const sources = visibleLightSources()

	// Hide panel for non-GM users when there are no light sources
	if (!game.user.isGM && sources.length === 0) {
		panel.classList.add('empty')
		return
	}
	panel.classList.remove('empty')

	// Add buttons (GM only)
	if (game.user.isGM) {
		const controls = document.createElement('div')
		controls.className = 'dungeon-light-controls'

		const torchBtn = document.createElement('button')
		torchBtn.type = 'button'
		torchBtn.innerHTML = `<i class="fa-solid fa-fire-flame-curved"></i> ${game.i18n.localize('DOLMEN.DungeonTracker.Torch')}`
		torchBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.TorchHint'
		torchBtn.addEventListener('click', () => showLightDialog('torch'))

		const lanternBtn = document.createElement('button')
		lanternBtn.type = 'button'
		lanternBtn.innerHTML = `<i class="fa-solid fa-lightbulb"></i> ${game.i18n.localize('DOLMEN.DungeonTracker.Lantern')}`
		lanternBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.LanternHint'
		lanternBtn.addEventListener('click', () => showLightDialog('lantern'))

		const timerBtn = document.createElement('button')
		timerBtn.type = 'button'
		timerBtn.innerHTML = `<i class="fa-solid fa-hourglass"></i> ${game.i18n.localize('DOLMEN.DungeonTracker.Timer')}`
		timerBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.AddTimer'
		timerBtn.addEventListener('click', () => showAddTimerDialog())

		const restBtn = document.createElement('button')
		restBtn.type = 'button'
		restBtn.className = 'tracker-rest-btn'
		restBtn.innerHTML = '<i class="fa-solid fa-snooze"></i>'
		restBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.ResetRest'
		restBtn.ariaLabel = game.i18n.localize(restBtn.dataset.tooltip)
		restBtn.addEventListener('click', () => resetRestTimer())

		const settingsBtn = document.createElement('button')
		settingsBtn.type = 'button'
		settingsBtn.className = 'tracker-settings-btn'
		settingsBtn.innerHTML = '<i class="fa-solid fa-gear"></i>'
		settingsBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.Settings'
		settingsBtn.ariaLabel = game.i18n.localize(settingsBtn.dataset.tooltip)
		settingsBtn.addEventListener('click', () => showSettingsDialog())

		controls.appendChild(torchBtn)
		controls.appendChild(lanternBtn)
		controls.appendChild(timerBtn)
		controls.appendChild(restBtn)
		controls.appendChild(settingsBtn)
		panel.appendChild(controls)

	}

	// Active light list
	if (sources.length === 0) return

	const list = document.createElement('div')
	list.className = 'dungeon-light-list'

	for (const source of sources) {
		const item = document.createElement('div')
		item.className = 'dungeon-light-item'
		if (source.paused) item.classList.add('is-paused')
		if (source.gmOnly) item.classList.add('is-gm-only')
		if (source.remaining <= 2 && !source.paused) item.classList.add('is-warning')

		let iconClass, label
		if (source.type === 'timer') {
			iconClass = 'fa-hourglass'
			label = source.name
		} else {
			iconClass = source.type === 'torch' ? 'fa-fire-flame-curved' : 'fa-lightbulb'
			label = game.i18n.localize(source.type === 'torch'
				? 'DOLMEN.DungeonTracker.Torch'
				: 'DOLMEN.DungeonTracker.Lantern')
			const bearer = fromUuidSync(source.actor)
			if (bearer) label += ` – ${foundry.utils.escapeHTML(bearer.name)}`
		}

		const gmOnlyIcon = source.gmOnly
			? `<i class="fa-solid fa-eye-slash light-gm-only" data-tooltip="DOLMEN.DungeonTracker.TimerGMOnly"></i>`
			: ''
		item.innerHTML = `
			<i class="fa-solid ${iconClass} light-icon ${source.type}"></i>
			<span class="light-label">${label}</span>
			${gmOnlyIcon}
			<span class="light-remaining">${source.remaining}</span>`

		// GM controls: pause toggle + delete button
		if (game.user.isGM) {
			const pauseIcon = source.paused ? 'fa-play' : 'fa-pause'
			const pauseBtn = document.createElement('i')
			pauseBtn.className = `fa-solid ${pauseIcon} light-pause`
			pauseBtn.dataset.tooltip = source.paused ? 'DOLMEN.DungeonTracker.ResumeLight' : 'DOLMEN.DungeonTracker.PauseLight'
			pauseBtn.ariaLabel = game.i18n.localize(pauseBtn.dataset.tooltip)
			pauseBtn.addEventListener('click', () => togglePauseLight(source.id))
			item.appendChild(pauseBtn)

			const deleteBtn = document.createElement('i')
			deleteBtn.className = 'fa-solid fa-square-xmark light-delete'
			deleteBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.RemoveLight'
			deleteBtn.ariaLabel = game.i18n.localize(deleteBtn.dataset.tooltip)
			deleteBtn.addEventListener('click', () => removeLightSource(source.id))
			item.appendChild(deleteBtn)
		}

		list.appendChild(item)
	}

	panel.appendChild(list)
}

/**
 * Create and inject the light panel container into the widget.
 */
function injectLightPanel() {
	if (!widgetEl) return
	const panel = document.createElement('div')
	panel.className = 'dungeon-light-panel'
	widgetEl.appendChild(panel)
}

/**
 * Whether this client counts the lights down. World time advances the tracker for every GM, so only
 * one may spend fuel; Next Turn on a paused tracker runs only for the GM who clicked it.
 */
function burnsLights() {
	return trackerPaused || game.user.isActiveGM
}

/**
 * Decrement remaining turns on non-paused light sources.
 * Expired sources post a chat message and are removed.
 */
function decrementLightSources() {
	if (!game.user.isGM) return
	if (lightSources.length === 0) return

	const expired = []
	for (const source of lightSources) {
		if (source.paused) continue
		source.remaining--
		if (source.remaining <= 0) {
			expired.push(source)
		}
	}

	if (expired.length > 0) {
		lightSources = lightSources.filter(s => s.remaining > 0)
		for (const source of expired) {
			postLightExpiryMessage(source)
			spendFuel(source)
			updateActorLight(source.actor)
		}
	}

	saveLightSources()
}

/**
 * Post a chat message when a light source burns out.
 */
async function postLightExpiryMessage(source) {
	if (!game.user.isGM) return

	let message, title, icon
	if (source.type === 'timer') {
		message = game.i18n.format('DOLMEN.DungeonTracker.TimerExpired', { name: source.name })
		title = game.i18n.localize('DOLMEN.DungeonTracker.Timer')
		icon = 'fa-solid fa-hourglass'
	} else {
		const key = source.type === 'torch' ? 'TorchExpired' : 'LanternExpired'
		const bearer = fromUuidSync(source.actor)
		message = bearer
			? game.i18n.format(`DOLMEN.DungeonTracker.${key}Named`, { name: foundry.utils.escapeHTML(bearer.name) })
			: game.i18n.localize(`DOLMEN.DungeonTracker.${key}`)
		title = game.i18n.localize('DOLMEN.DungeonTracker.LightExpiryTitle')
		icon = source.type === 'torch' ? 'fa-solid fa-fire-flame-curved' : 'fa-solid fa-lightbulb'
	}

	const whisper = source.gmOnly ? game.users.filter(u => u.isGM).map(u => u.id) : []

	await ChatMessage.create({
		content: `
		<div class="dolmen encounter-roll">
			<div class="roll-header">
				<i class="${icon}"></i>
				<div class="roll-info">
					<h3>${title}</h3>
				</div>
			</div>
			<div class="roll-body">
				<div class="roll-section failure">
					<span class="roll-label failure">${message}</span>
				</div>
			</div>
		</div>`,
		speaker: { alias: title },
		whisper
	})
}

/**
 * Setting onChange handler — updates local state and re-renders.
 */
export function onLightSourcesChanged(value) {
	lightSources = value ?? []
	renderLightBars()
	renderLightPanel()
	if (canvas.hud?.token?.rendered) canvas.hud.token.render()
}

/**
 * Post a dungeon turn chat message. Handles encounter checks and
 * rest reminders at configurable intervals.
 */
async function postTurnMessage(turnNum) {
	if (!game.user.isGM) return

	const encounterInterval = game.settings.get('dolmenwood', 'encounterInterval')
	const restTurn = isRestTurn(turnNum)
	const isEncounterTurn = encounterInterval > 0 && turnNum > 0 && turnNum % encounterInterval === 0
	const chance = game.settings.get('dolmenwood', 'encounterChance')
	const die = game.settings.get('dolmenwood', 'encounterDie') || 6
	const doEncounter = isEncounterTurn && chance > 0

	if (!doEncounter && !restTurn) return

	let encounterHtml = ''
	let sound = undefined
	const autoRoll = game.settings.get('dolmenwood', 'encounterAutoRoll')
	if (doEncounter && autoRoll) {
		const roll = new Roll(`1d${die}`)
		await roll.evaluate()
		const encountered = roll.total <= chance
		const resultClass = encountered ? 'failure' : 'success'
		const resultLabel = encountered
			? game.i18n.localize('DOLMEN.DungeonTracker.EncounterYes')
			: game.i18n.localize('DOLMEN.DungeonTracker.EncounterNo')
		const anchor = await roll.toAnchor({ classes: ['encounter-inline-roll'] })
		sound = CONFIG.sounds.dice
		encounterHtml = `
				<div class="roll-section ${resultClass}">
					<div class="roll-result force-d${die}-icon">
						${anchor.outerHTML}
					</div>
					<span class="roll-target">${chance}-in-${die}</span>
					<span class="roll-label ${resultClass}">${resultLabel}</span>
				</div>`

		// Draw from encounter table if configured and encounter triggered
		if (encountered) {
			const tableName = game.settings.get('dolmenwood', 'encounterTable')
			const tblAutoRoll = game.settings.get('dolmenwood', 'tableAutoRoll')
			if (tableName && tblAutoRoll) {
				const table = await findRollTable(tableName)
				if (table) {
					const draw = await table.draw({ displayChat: false })
					if (draw.results.length) {
						const tblPublic = game.settings.get('dolmenwood', 'tablePublicRoll')
						const msgOpts = tblPublic ? {} : { rollMode: 'gmroll' }
						table.toMessage(draw.results, { roll: draw.roll, messageData: { sound: '' }, messageOptions: msgOpts })
					}
				}
			} else if (tableName) {
				encounterHtml += `
				<button type="button" class="roll-encounter-table" data-table="${foundry.utils.escapeHTML(tableName)}">
					<i class="fa-solid fa-dice"></i> ${game.i18n.localize('DOLMEN.DungeonTracker.RollEncounterTable')}
				</button>`
			}
		}
	} else if (doEncounter) {
		encounterHtml = `
				<div class="roll-section">
					<i class="fa-solid fa-dice" style="font-size:1.25rem"></i>
					<span class="roll-label">${game.i18n.localize('DOLMEN.DungeonTracker.EncounterCheck')}</span>
					<span class="roll-target">${chance}-in-${die}</span>
				</div>`
	}

	let restHtml = ''
	if (restTurn) {
		restHtml = `
				<div class="roll-section rest-reminder">
					<i class="fa-solid fa-snooze"></i>
					<span class="roll-label">${game.i18n.localize('DOLMEN.DungeonTracker.RestReminder')}</span>
				</div>`
	}

	const icon = restTurn && !doEncounter ? 'fa-solid fa-snooze' : 'fa-solid fa-dice'
	const title = doEncounter
		? game.i18n.localize('DOLMEN.DungeonTracker.EncounterCheck')
		: game.i18n.localize('DOLMEN.DungeonTracker.RestTitle')

	const encPublic = !doEncounter || game.settings.get('dolmenwood', 'encounterPublicRoll')
	const whisper = encPublic ? [] : game.users.filter(u => u.isGM).map(u => u.id)

	await ChatMessage.create({
		content: `
		<div class="dolmen encounter-roll">
			<div class="roll-header">
				<i class="${icon}"></i>
				<div class="roll-info">
					<h3>${title}</h3>
					<span class="roll-type">${game.i18n.localize('DOLMEN.DungeonTracker.Turn')} ${turnNum}</span>
				</div>
			</div>
			<div class="roll-body">
				${encounterHtml}
				${restHtml}
			</div>
		</div>`,
		sound,
		speaker: { alias: title },
		whisper
	})
}

/**
 * Create the widget DOM and append to document body.
 */
function injectWidget() {
	if (widgetEl) return
	widgetEl = document.createElement('div')
	widgetEl.id = 'dolmen-dungeon-tracker'

	const strip = document.createElement('div')
	strip.className = 'dungeon-tracker-squares'

	// Squares represent turns: [turnCounter-1, turnCounter, ..., turnCounter+6]
	// Index 0 and 7 are faded edge squares
	for (let i = 0; i < SQUARE_COUNT; i++) {
		const turnNum = turnCounter - 1 + i
		const faded = i === 0 || i === SQUARE_COUNT - 1
		strip.appendChild(createSquare(turnNum, faded))
	}

	const frame = document.createElement('div')
	frame.className = 'dungeon-tracker-frame'

	const topRow = document.createElement('div')
	topRow.className = 'dungeon-tracker-row'
	topRow.appendChild(strip)
	topRow.appendChild(frame)

	// GM-only pause/reset buttons beside the strip
	if (game.user.isGM) {
		const controls = document.createElement('div')
		controls.className = 'dungeon-tracker-controls'

		const pauseBtn = document.createElement('button')
		pauseBtn.type = 'button'
		pauseBtn.className = `tracker-pause-btn${trackerPaused ? ' active' : ''}`
		pauseBtn.innerHTML = `<i class="fa-solid ${trackerPaused ? 'fa-play' : 'fa-pause'}"></i>`
		pauseBtn.dataset.tooltip = trackerPaused ? 'DOLMEN.DungeonTracker.Resume' : 'DOLMEN.DungeonTracker.Pause'
		pauseBtn.ariaLabel = game.i18n.localize(pauseBtn.dataset.tooltip)
		pauseBtn.addEventListener('click', () => {
			trackerPaused = !trackerPaused
			saveTrackerPaused()
			updatePauseButton()
			renderLightPanel()
		})

		const resetBtn = document.createElement('button')
		resetBtn.type = 'button'
		resetBtn.innerHTML = '<i class="fa-solid fa-rotate-left"></i>'
		resetBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.Reset'
		resetBtn.ariaLabel = game.i18n.localize(resetBtn.dataset.tooltip)
		resetBtn.addEventListener('click', () => resetWidget())

		const advanceBtn = document.createElement('button')
		advanceBtn.type = 'button'
		advanceBtn.className = 'tracker-advance-btn'
		advanceBtn.innerHTML = '<i class="fa-solid fa-forward-step"></i>'
		advanceBtn.dataset.tooltip = 'DOLMEN.DungeonTracker.AdvanceTurn'
		advanceBtn.ariaLabel = game.i18n.localize(advanceBtn.dataset.tooltip)
		advanceBtn.addEventListener('click', () => {
			if (animating) {
				// Force-stop a runaway animation
				pendingTurns = 0
				return
			}
			// Advance world time by 10 minutes regardless of the built-in calendar,
			// so external calendars (e.g. Calendaria) stay in step. If not paused
			// the time hook will also advance the turn, so only directly advance when paused
			game.time.advance(TURN_SECONDS)
			if (trackerPaused) advanceTurn(1)
		})

		controls.appendChild(pauseBtn)
		controls.appendChild(resetBtn)
		topRow.appendChild(controls)
		topRow.appendChild(advanceBtn)
	}

	widgetEl.appendChild(topRow)
	injectLightPanel()
	document.body.appendChild(widgetEl)
	renderLightBars()
	renderLightPanel()
}

/**
 * Remove the widget from the DOM.
 */
function removeWidget() {
	if (widgetEl) {
		widgetEl.remove()
		widgetEl = null
	}
}

/**
 * Animate a single dungeon-turn step, then recurse for queued turns.
 *
 * Uses setTimeout instead of transitionend to avoid child opacity
 * transitions bubbling up and firing the callback prematurely.
 */
function animateOneTurn() {
	if (!widgetEl) return
	animating = true

	// Tab is backgrounded — browsers throttle timers, skip animation
	if (document.hidden) {
		const total = pendingTurns + 1
		for (let i = 0; i < total; i++) {
			turnCounter++
			postTurnMessage(turnCounter)
			if (burnsLights()) decrementLightSources()
		}
		pendingTurns = 0
		animating = false
		currentSlideMs = SLIDE_NORMAL
		saveTurnCounter()
		rebuildSquares()
		return
	}

	const strip = widgetEl.querySelector('.dungeon-tracker-squares')
	const squares = Array.from(strip.querySelectorAll('.dungeon-square'))
	if (squares.length < 2) {
		animating = false
		return
	}

	// 1. Set speed/easing and kick off CSS transitions
	const isFirst = pendingTurns === batchTotal - 1
	const isLast = pendingTurns === 0
	let easing = 'linear'
	if (batchTotal <= 1) easing = 'ease'
	else if (isFirst) easing = 'ease-in'
	else if (isLast) easing = 'ease-out'
	strip.style.setProperty('--slide-speed', `${currentSlideMs}ms`)
	strip.style.setProperty('--slide-ease', easing)
	strip.classList.add('sliding')
	if (squares[1]) squares[1].classList.add('fade-out')
	const last = squares[squares.length - 1]
	if (last) last.classList.add('fade-in')

	// 2. After the transition duration, restructure the DOM
	setTimeout(() => {
		// Advance the turn counter and check for encounters / rest
		turnCounter++
		postTurnMessage(turnCounter)
		if (burnsLights()) decrementLightSources()

		// Suppress the CSS transition so the reset is instant (no snap-back)
		strip.classList.add('no-transition')
		strip.classList.remove('sliding')

		// Remove the square that slid off the left edge
		squares[0].remove()

		// Force the browser to apply the no-transition state
		strip.offsetHeight

		// Re-enable transitions for the next animation
		strip.classList.remove('no-transition')

		// The square that was at [1] is now [0] — mark it faded
		const remaining = Array.from(strip.querySelectorAll('.dungeon-square'))
		if (remaining[0]) {
			remaining[0].classList.remove('fade-out')
			remaining[0].classList.add('faded')
		}

		// Clean fade-in class from what is now the last visible square
		const nowLast = remaining[remaining.length - 1]
		if (nowLast) {
			nowLast.classList.remove('fade-in')
			nowLast.classList.remove('faded')
		}

		// Append a new invisible square at the tail (6 turns ahead of current)
		strip.appendChild(createSquare(turnCounter + 6, true))

		// Sanity check — if square count is wrong, abort and rebuild
		const count = strip.querySelectorAll('.dungeon-square').length
		if (count !== SQUARE_COUNT) {
			pendingTurns = 0
			animating = false
			currentSlideMs = SLIDE_NORMAL
			saveTurnCounter()
			rebuildSquares()
			return
		}

		renderLightBars()
		renderLightPanel()

		animating = false

		// Drain the queue or reset speed
		if (pendingTurns > 0) {
			pendingTurns--
			requestAnimationFrame(() => animateOneTurn())
		} else {
			currentSlideMs = SLIDE_NORMAL
			saveTurnCounter()
		}
	}, currentSlideMs)
}

/**
 * Pick animation speed based on total turns to animate.
 */
function pickSpeed(totalTurns) {
	if (totalTurns >= 6) return SLIDE_FAST // 1 hour
	return SLIDE_NORMAL
}

/**
 * Queue one or more dungeon turns for sequential animation.
 */
function advanceTurn(count) {
	if (count <= 0) return
	if (animating) {
		pendingTurns = Math.min(pendingTurns + count, REST_THRESHOLD)
		return
	}
	pendingTurns += count - 1
	batchTotal = count
	currentSlideMs = pickSpeed(count)
	animateOneTurn()
}

/**
 * Reset the widget to its initial 8-square state.
 */
/**
 * Rebuild the square strip from the current turnCounter.
 */
function rebuildSquares() {
	if (!widgetEl) return
	pendingTurns = 0
	animating = false
	currentSlideMs = SLIDE_NORMAL

	const strip = widgetEl.querySelector('.dungeon-tracker-squares')
	strip.innerHTML = ''
	strip.classList.remove('sliding', 'no-transition')
	strip.style.removeProperty('--slide-speed')
	strip.style.removeProperty('--slide-ease')
	for (let i = 0; i < SQUARE_COUNT; i++) {
		const turnNum = turnCounter - 1 + i
		const faded = i === 0 || i === SQUARE_COUNT - 1
		strip.appendChild(createSquare(turnNum, faded))
	}
	renderLightBars()
	renderLightPanel()
}

function resetWidget() {
	if (!widgetEl) return
	turnCounter = 1
	restBaseline = 0
	const actors = new Set(lightSources.map(s => s.actor))
	lightSources = []
	if (game.user.isGM) {
		saveLightSources()
		actors.forEach(uuid => updateActorLight(uuid))
		saveTurnCounter()
		saveRestBaseline()
	}
	rebuildSquares()
}

/**
 * Show a dialog for large time advances (8h rest).
 * GM-only — players just ignore the big jump.
 */
async function showRestDialog(turns) {
	if (!widgetEl) return

	const action = await DialogV2.wait({
		window: { title: game.i18n.localize('DOLMEN.DungeonTracker.RestTitle') },
		content: `<p>${game.i18n.localize('DOLMEN.DungeonTracker.RestMessage')}</p>`,
		buttons: [
			{
				action: 'clear',
				icon: 'fas fa-rotate-left',
				label: game.i18n.localize('DOLMEN.DungeonTracker.RestClear')
			},
			{
				action: 'pause',
				icon: 'fas fa-pause',
				label: game.i18n.localize('DOLMEN.DungeonTracker.RestPause')
			},
			{
				action: 'process',
				icon: 'fas fa-forward',
				label: game.i18n.localize('DOLMEN.DungeonTracker.RestProcess')
			}
		],
		rejectClose: false
	})

	if (action === 'clear') {
		resetWidget()
	} else if (action === 'process') {
		// Silently process turns without animation
		for (let i = 0; i < turns; i++) {
			turnCounter++
			decrementLightSources()
		}
		saveTurnCounter()
		rebuildSquares()
	}
	// 'pause' and close-without-choice both do nothing
}

/**
 * Hook handler for updateWorldTime — detects 10-minute increments.
 * Large jumps (8h+) prompt the GM instead of auto-animating.
 */
function onUpdateWorldTime(worldTime) {
	if (previousWorldTime === null) {
		previousWorldTime = worldTime
		return
	}

	const delta = worldTime - previousWorldTime
	previousWorldTime = worldTime

	if (trackerPaused) return

	if (delta <= 0) return

	const turns = Math.floor(delta / TURN_SECONDS)
	if (turns <= 0) return

	if (turns >= REST_THRESHOLD) {
		// Large jump — GM gets a dialog, players wait for the GM's choice
		// to propagate via the trackerTurn setting onChange
		if (game.user.isGM && widgetEl) showRestDialog(turns)
	} else {
		advanceTurn(turns)
	}
}

/**
 * Toggle widget visibility. Called by setting onChange and on init.
 */
export function toggleDungeonTracker(visible) {
	document.body.classList.toggle('dungeon-tracker-active', visible)
	if (visible) {
		injectWidget()
	} else {
		removeWidget()
	}
}

/**
 * Handle click on "Roll on Encounter Table" button in chat messages.
 */
async function onRollEncounterTableButton(tableName, button) {
	if (!game.user.isGM) return
	const table = await findRollTable(tableName)
	if (!table) return
	const draw = await table.draw({ displayChat: false })
	if (draw.results.length) {
		const tblPublic = game.settings.get('dolmenwood', 'tablePublicRoll')
		const msgOpts = tblPublic ? {} : { rollMode: 'gmroll' }
		table.toMessage(draw.results, { roll: draw.roll, messageData: { sound: '' }, messageOptions: msgOpts })
	}
	button.disabled = true
}

/**
 * Initialize the dungeon tracker. Called from the ready hook.
 */
export function initDungeonTracker() {
	trackerPaused = game.settings.get('dolmenwood', 'trackerPaused')
	turnCounter = game.settings.get('dolmenwood', 'trackerTurn') || 1
	restBaseline = game.settings.get('dolmenwood', 'trackerRestBaseline') || 0
	const show = game.settings.get('dolmenwood', 'showDungeonTracker')
	loadLightSources()
	if (show) {
		document.body.classList.add('dungeon-tracker-active')
		injectWidget()
	}

	previousWorldTime = game.time.worldTime

	Hooks.on('updateWorldTime', onUpdateWorldTime)

	Hooks.on('renderTokenHUD', onRenderTokenHUD)

	// a bearer who arrives on another scene brings the light along
	Hooks.on('createToken', token => {
		if (game.user.isActiveGM) updateActorLight(token.actor?.uuid)
	})

	Hooks.on('renderChatMessageHTML', (message, html) => {
		const btn = html.querySelector('.roll-encounter-table')
		if (btn) {
			btn.addEventListener('click', () => onRollEncounterTableButton(btn.dataset.table, btn))
		}
	})

	// Rebuild squares when returning from a minimized/background tab
	// to fix any state corrupted by throttled timers during animation
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden && widgetEl) {
			if (!game.user.isGM) {
				turnCounter = game.settings.get('dolmenwood', 'trackerTurn') || 1
				restBaseline = game.settings.get('dolmenwood', 'trackerRestBaseline') || 0
				loadLightSources()
			}
			rebuildSquares()
		}
	})
}
