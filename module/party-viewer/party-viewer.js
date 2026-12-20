/* global game, canvas, ui, foundry, Hooks, Actor */

import { getActiveParty, setActiveParty, memberActors, affectsParty, refreshPartySheetHeaders, addMembers, confirmRemoveMember, clearMembers } from '../party/party.js'
import { divideCoins, divideXP } from '../party/party-distribute.js'
import { buildMemberCard } from '../party/member-card.js'

/**
 * The party viewer: the active party's members at a glance, with the GM's party controls.
 * It has no roster of its own; it reads the active Party actor (see module/party/party.js).
 */

const { DialogV2 } = foundry.applications.api
let widgetEl = null
// the tour's example party, shown instead of the active one while the tour runs
let exampleParty = null

/** A small icon button for the GM's controls, its tooltip giving its name and what it does. */
function controlButton(control, icon, titleKey, hintKey, onClick) {
	const btn = document.createElement('button')
	btn.type = 'button'
	btn.className = 'party-ctrl-btn'
	btn.dataset.control = control
	btn.innerHTML = `<i class="fa-solid ${icon}"></i>`
	const name = game.i18n.localize(titleKey)
	btn.ariaLabel = name
	btn.dataset.tooltipHtml = `<strong>${name}</strong><br>${game.i18n.localize(hintKey)}`
	btn.addEventListener('click', onClick)
	return btn
}

/** The header: the active party's name, or (GM) a picker when there are several, or Create Party when there are none. */
function renderHeader(party) {
	const header = widgetEl.querySelector('.party-viewer-header')
	header.replaceChildren()
	const parties = exampleParty ? [exampleParty] : game.actors.filter(a => a.type === 'Party')
	if (game.user.isGM && parties.length > 1) {
		const select = document.createElement('select')
		select.className = 'party-picker'
		if (!party) select.append(new Option(game.i18n.localize('DOLMEN.Party.PickParty'), '', true, true))
		for (const p of parties) select.append(new Option(p.name, p.id, false, p.id === party?.id))
		select.addEventListener('change', () => setActiveParty(game.actors.get(select.value)))
		select.dataset.tooltip = 'DOLMEN.Party.ActiveHint'
		select.ariaLabel = game.i18n.localize('DOLMEN.Party.Active')
		header.appendChild(select)
	} else if (party) {
		const name = document.createElement('span')
		name.className = 'party-viewer-name'
		name.textContent = party.name
		header.appendChild(name)
	} else if (game.user.isGM) {
		const create = document.createElement('button')
		create.type = 'button'
		create.className = 'party-create-btn'
		create.innerHTML = `<i class="fa-solid fa-users"></i> ${game.i18n.localize('DOLMEN.Party.CreateParty')}`
		create.addEventListener('click', () => Actor.implementation.create({ name: game.i18n.localize('DOLMEN.Party.DefaultName'), type: 'Party' }))
		header.appendChild(create)
	}
}

/** Re-render the header, controls visibility and member cards. */
function renderParty() {
	if (!widgetEl) return
	const party = exampleParty ?? getActiveParty()
	renderHeader(party)
	widgetEl.querySelector('.party-controls')?.classList.toggle('hidden', !party)
	widgetEl.classList.toggle('no-party', !party)
	const list = widgetEl.querySelector('.party-member-list')
	list.replaceChildren(...memberActors(party).map(actor => buildMemberCard(actor, {
		onRemove: () => confirmRemoveMember(party, actor)
	})))
}

/** Add the selected tokens to the active party (GM). */
async function addSelected() {
	const party = getActiveParty()
	const tokens = canvas.tokens?.controlled ?? []
	if (!party) {
		ui.notifications.warn('DOLMEN.Party.ChooseActive', { localize: true })
		return
	}
	if (!tokens.length) {
		ui.notifications.warn('DOLMEN.PartyViewer.NoTokenSelected', { localize: true })
		return
	}
	await addMembers(party, tokens.map(t => t.document))
}

/** Remove every member of the active party, after asking (GM). */
async function clearParty() {
	const party = getActiveParty()
	if (!party) return
	const confirmed = await DialogV2.confirm({
		window: { title: game.i18n.localize('DOLMEN.PartyViewer.Clear') },
		content: `<p>${game.i18n.format('DOLMEN.Party.ClearConfirm', { party: foundry.utils.escapeHTML(party.name) })}</p>`,
		rejectClose: false
	})
	if (confirmed) await clearMembers(party)
}

/**
 * Create and inject the widget DOM into the document body.
 */
function injectWidget() {
	if (widgetEl) return
	widgetEl = document.createElement('div')
	widgetEl.id = 'dolmen-party-viewer'
	widgetEl.classList.add('dolmen')

	const header = document.createElement('div')
	header.className = 'party-viewer-header'
	widgetEl.appendChild(header)

	if (game.user.isGM) {
		const controls = document.createElement('div')
		controls.className = 'party-controls'
		controls.append(
			controlButton('divideXP', 'fa-star', 'DOLMEN.PartyViewer.DivideXP', 'DOLMEN.Party.DivideXPHint', () => divideXP(getActiveParty())),
			controlButton('divideCoins', 'fa-coins', 'DOLMEN.PartyViewer.DivideCoins', 'DOLMEN.Party.DivideCoinsHint', () => divideCoins(getActiveParty())),
			controlButton('addSelected', 'fa-user-plus', 'DOLMEN.PartyViewer.AddCurrent', 'DOLMEN.Party.AddSelectedHint', addSelected),
			controlButton('clear', 'fa-user-xmark', 'DOLMEN.PartyViewer.Clear', 'DOLMEN.Party.ClearHint', clearParty),
			controlButton('openSheet', 'fa-users', 'DOLMEN.Party.OpenSheet', 'DOLMEN.Party.OpenSheetHint', () => getActiveParty()?.sheet.render(true))
		)
		widgetEl.appendChild(controls)
	}

	const list = document.createElement('div')
	list.className = 'party-member-list'
	widgetEl.appendChild(list)

	const column = document.getElementById('ui-right-column-1')
	if (column) column.appendChild(widgetEl)
	else document.body.appendChild(widgetEl)
	renderParty()
}

/**
 * Remove the widget from the DOM.
 */
function removeWidget() {
	widgetEl?.remove()
	widgetEl = null
}

/**
 * Toggle widget visibility. Called by setting onChange and on init.
 */
export function togglePartyViewer(visible) {
	if (visible) injectWidget()
	else removeWidget()
}

/**
 * Show the tour's example party in the viewer, on this client only, even if the viewer is turned off.
 * @param {Actor|null} party - null to go back to the active party
 */
export function showExampleParty(party) {
	exampleParty = party
	togglePartyViewer(!!party || game.settings.get('dolmenwood', 'showPartyViewer'))
	renderParty()
}

/** Whether an actor change could change what the viewer shows: any party, or one the active party's cards depend on. */
function concernsViewer(actor) {
	if (!widgetEl || !actor) return false
	if (actor.type === 'Party') return true
	return affectsParty(getActiveParty(), actor)
}

/** Setting onChange for activeParty: show the newly active party on every client, in the viewer and on open party sheets. */
export function onActivePartyChanged() {
	renderParty()
	refreshPartySheetHeaders()
}

/**
 * Initialize the party viewer. Called from the ready hook.
 */
export function initPartyViewer() {
	if (game.settings.get('dolmenwood', 'showPartyViewer')) injectWidget()
	const onActor = (actor) => {
		if (!concernsViewer(actor)) return
		renderParty()
		ui.combat?.render() // the Add Party button follows the active party's members
	}
	Hooks.on('updateActor', onActor)
	Hooks.on('createActor', onActor)
	Hooks.on('deleteActor', onActor)
	// gear changes a member's load, and so its speed
	for (const hook of ['createItem', 'updateItem', 'deleteItem']) {
		Hooks.on(hook, item => onActor(item.parent instanceof Actor ? item.parent : null))
	}
}
