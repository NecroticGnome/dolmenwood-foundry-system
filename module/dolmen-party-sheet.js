/* global foundry, game, ui, Actor, Item, fromUuid */

import { prepareItemData, groupItemsByType } from './sheet/data-context.js'
import { onOpenItem, onToggleContainer, onDropItemSimple, onDeleteItem, onIncreaseQty, onDecreaseQty } from './sheet/inventory-actions.js'
import { getActiveParty, setActiveParty, memberActors, addMembers, confirmRemoveMember, reorderMember, sortMembersByName, addCreatureXP } from './party/party.js'
import { startPartyTour } from './party/party-tour.js'
import { divideCoins, divideXP, addTreasureXP } from './party/party-distribute.js'
import { requestPartyItemMove, requestPartyCoinMove } from './party/party-transfer.js'
import { buildMemberCard } from './party/member-card.js'
import { DENOM_ORDER } from './party/party-rules.js'
import { TypedAmountsMixin } from './sheet/typed-amounts.js'

const { HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api
const { ActorSheetV2 } = foundry.applications.sheets
const { TextEditor } = foundry.applications.ux

// actors that can hold coins taken from (or given to) a party
const COIN_HOLDERS = ['Adventurer', 'Horse', 'Vehicle']

/** Whether a drop on a member's card lands after that member: on its right half. */
function dropsAfter(event, card) {
	const { left, width } = card.getBoundingClientRect()
	return event.clientX > left + width / 2
}

/**
 * The Party sheet: members, the shared stash and notes. Only GMs change it; players take and give
 * through the GM (see module/party/party-transfer.js).
 */
class DolmenPartySheet extends TypedAmountsMixin(HandlebarsApplicationMixin(ActorSheetV2)) {
	static DEFAULT_OPTIONS = {
		classes: ['dolmen', 'sheet', 'creature', 'vehicle', 'party'],
		tag: 'form',
		form: { submitOnChange: true },
		position: { width: 720, height: 600 },
		window: { resizable: true },
		actions: {
			openItem: onOpenItem,
			deleteItem: onDeleteItem,
			increaseQty: onIncreaseQty,
			decreaseQty: onDecreaseQty,
			toggleContainer: onToggleContainer,
			makeActive: DolmenPartySheet.#onMakeActive,
			sortMembers: DolmenPartySheet.#onSortMembers,
			startTour: DolmenPartySheet.#onStartTour,
			divideCoins: DolmenPartySheet.#onDivideCoins,
			divideXP: DolmenPartySheet.#onDivideXP,
			addTreasureXP: DolmenPartySheet.#onAddTreasureXP,
			takeCoins: DolmenPartySheet.#onTakeCoins,
			giveCoins: DolmenPartySheet.#onGiveCoins
		}
	}

	static PARTS = {
		header: { template: 'systems/dolmenwood/templates/party/parts/header.html' },
		tabs: { template: 'systems/dolmenwood/templates/vehicle/parts/tab-nav.html' },
		members: { template: 'systems/dolmenwood/templates/party/parts/tab-members.html', scrollable: [''] },
		stash: { template: 'systems/dolmenwood/templates/party/parts/tab-stash.html', scrollable: [''] },
		notes: { template: 'systems/dolmenwood/templates/party/parts/tab-notes.html', scrollable: [''] }
	}

	static TABS = [
		{ id: 'members', icon: 'fas fa-users', label: 'DOLMEN.Party.Members' },
		{ id: 'stash', icon: 'fas fa-sack', label: 'DOLMEN.Party.Stash' },
		{ id: 'notes', icon: 'fas fa-book-open', label: 'DOLMEN.Party.Notes' }
	]

	tabGroups = { primary: 'members' }

	/** Leave the notes alone while they're being edited: redrawing them would throw away the unsaved text. */
	_configureRenderOptions(options) {
		super._configureRenderOptions(options)
		if (this.element?.querySelector('.tab-notes prose-mirror.active')) {
			options.parts = options.parts.filter(part => part !== 'notes')
		}
	}

	/** The tour's example party must not be saved: submitting its sheet would create it. */
	_onChangeForm(formConfig, event) {
		if (!this.actor.exampleMembers) super._onChangeForm(formConfig, event)
	}

	_getHeaderControls() {
		const controls = super._getHeaderControls()
		if (game.user.isGM) controls.push({ icon: 'fa-solid fa-person-hiking', label: 'DOLMEN.Party.Tour.Start', action: 'startTour' })
		return controls
	}

	async _prepareContext(options) {
		const context = await super._prepareContext(options)
		const actor = this.actor
		const isGM = game.user.isGM
		context.actor = actor
		context.system = actor.system
		context.isGM = isGM
		context.isToken = actor.isToken
		context.isLinked = actor.isToken ? actor.token.actorLink : actor.prototypeToken.actorLink
		// which party is active only matters once there are several
		context.showActive = game.actors.filter(a => a.type === 'Party').length > 1
		context.isActive = getActiveParty()?.id === actor.id
		context.mayTake = isGM || actor.system.playersMayTake
		context.tabs = {
			primary: Object.fromEntries(this.constructor.TABS.map(t => [t.id, {
				...t,
				group: 'primary',
				label: game.i18n.localize(t.label),
				active: this.tabGroups.primary === t.id,
				cssClass: this.tabGroups.primary === t.id ? 'active' : ''
			}]))
		}
		// players who own the party may write its notes; everything else is the GM's
		context.notesEditable = context.editable
		context.editable = context.editable && isGM
		this.#prepareStash(context)
		return context
	}

	/** Stash items grouped like the vehicle's cargo hold, without load or weights. */
	#prepareStash(context) {
		const excludedTypes = ['Kindred', 'Class', 'Spell', 'HolySpell', 'Glamour', 'Rune', 'Effect']
		const items = this.actor.items.contents.filter(i => !excludedTypes.includes(i.type))
		const stowed = items.filter(i => i.type !== 'Container').map(i => prepareItemData(i))
		const containerItems = items.filter(i => i.type === 'Container')
		context.containers = containerItems.map(c => {
			const contents = stowed.filter(i => i.system.containerId === c.id)
			return { ...prepareItemData(c), contents: groupItemsByType(contents), hasContents: contents.length > 0, coinsUsed: null }
		})
		context.hasContainers = context.containers.length > 0
		const containerIds = new Set(containerItems.map(c => c.id))
		const loose = stowed.filter(i => !i.system.containerId || !containerIds.has(i.system.containerId))
		context.stowedByType = groupItemsByType(loose)
		context.hasLooseStowedItems = loose.length > 0
		context.hasStowedItems = context.hasLooseStowedItems || context.hasContainers
		context.unsortedWeight = null
	}

	async _preparePartContext(partId, context) {
		context = await super._preparePartContext(partId, context)
		if (context.tabs.primary[partId]) context.tab = context.tabs.primary[partId]
		if (partId === 'notes') {
			context.enrichedDescription = await TextEditor.implementation.enrichHTML(this.actor.system.description || '', { secrets: this.actor.isOwner })
		}
		return context
	}

	_onRender(context, options) {
		super._onRender(context, options)
		const el = this.element
		// the notes aren't redrawn while being edited, so show or hide their tab here
		el.querySelector('.tab-notes')?.classList.toggle('active', this.tabGroups.primary === 'notes')

		// the tab bar stays in place when only the header is redrawn (refreshHeader)
		if (options.parts.includes('tabs')) {
			el.querySelectorAll('.tabs .item').forEach(tab => tab.addEventListener('click', (event) => {
				event.preventDefault()
				this.tabGroups.primary = event.currentTarget.dataset.tab
				this.render()
			}))

			if (game.user.isGM && !this.actor.isToken) {
				el.querySelector('.actor-link-icon')?.addEventListener('click', () => this.actor.update({ 'prototypeToken.actorLink': !this.actor.prototypeToken.actorLink }))
			}
		}

		if (!game.user.isGM) {
			el.querySelectorAll('[name^="system."]:not([name="system.description"])').forEach(input => {
				input.disabled = true
			})
			// clicking a row still opens the item to read
			el.querySelectorAll('.tab-stash .item-control, .tab-stash .qty-arrows').forEach(control => control.remove())
		}

		this.refreshMembers()
	}

	/** Redraw only the header, so a change of active party doesn't disturb anything being edited on the sheet. */
	refreshHeader() {
		if (this.rendered && game.actors.has(this.actor.id)) this.render({ parts: ['header'] })
	}

	/** Redraw only the member cards, so a member's change doesn't disturb anything being edited on the sheet. */
	refreshMembers() {
		this.element?.querySelector('.party-member-list')?.replaceChildren(...memberActors(this.actor).map(member =>
			this.#draggable(buildMemberCard(member, { onRemove: () => confirmRemoveMember(this.actor, member) }), member)))
	}

	// the member being dragged along the list, to show where it would land
	#draggedId = null

	/** Let the GM drag a member's card to reorder the list (or onto the map, like an actor from the sidebar). */
	#draggable(card, member) {
		if (!game.user.isGM) return card
		card.draggable = true
		card.querySelector('img').draggable = false
		const clear = () => card.classList.remove('drop-before', 'drop-after')
		card.addEventListener('dragstart', event => {
			this.#draggedId = member.id
			event.dataTransfer.setData('text/plain', JSON.stringify(member.toDragData()))
		})
		card.addEventListener('dragend', () => {
			this.#draggedId = null
		})
		card.addEventListener('dragover', event => {
			if (!this.#draggedId || this.#draggedId === member.id) return
			const after = dropsAfter(event, card)
			card.classList.toggle('drop-after', after)
			card.classList.toggle('drop-before', !after)
		})
		card.addEventListener('dragleave', clear)
		card.addEventListener('drop', clear)
		return card
	}

	// Anyone who can see the party may drag gear out of it or drop gear on it (the base sheet only
	// lets editors, so Observers couldn't). The GM checks and makes every move (party-transfer.js).
	_canDragStart() {
		return true
	}

	_canDragDrop() {
		return true
	}

	/** Drops: actors join or change places (GM), creatures onto the XP pool add XP (GM), gear goes into the stash or onto a member. */
	async _onDrop(event) {
		const data = TextEditor.implementation.getDragEventData(event)
		if (data.type === 'Actor') {
			if (!game.user.isGM) return
			const actor = await Actor.implementation.fromDropData(data)
			if (!actor) return
			if (event.target.closest('.party-xp-pool')) return addCreatureXP(this.actor, actor)
			if (event.target.closest('.party-member-list') && memberActors(this.actor).includes(actor)) {
				const card = event.target.closest('.party-member-card')
				return reorderMember(this.actor, actor.id, card?.dataset.actorId ?? null, !card || dropsAfter(event, card))
			}
			return addMembers(this.actor, [actor])
		}
		// v14's Placeables tab; tokens can't be dragged off the map itself
		if (data.type === 'Token') {
			if (!game.user.isGM) return
			const token = await fromUuid(data.uuid)
			if (!token) return
			if (event.target.closest('.party-xp-pool')) return addCreatureXP(this.actor, token.actor)
			return addMembers(this.actor, [token])
		}
		if (data.type === 'Item') {
			const item = await Item.implementation.fromDropData(data)
			if (!item) return
			const card = event.target.closest('.party-member-card')
			if (card && item.parent === this.actor) {
				const member = game.actors.get(card.dataset.actorId)
				if (member) return requestPartyItemMove({ party: this.actor, other: member, item, direction: 'take' })
				return
			}
			return onDropItemSimple(this, event, data)
		}
	}

	static #onMakeActive() {
		return setActiveParty(this.actor)
	}

	static #onSortMembers() {
		return sortMembersByName(this.actor)
	}

	static #onStartTour() {
		return startPartyTour()
	}

	static #onDivideCoins() {
		return divideCoins(this.actor)
	}
	static #onDivideXP() {
		return divideXP(this.actor)
	}
	static #onAddTreasureXP() {
		return addTreasureXP(this.actor)
	}
	static #onTakeCoins() {
		return this.#coinDialog('take')
	}
	static #onGiveCoins() {
		return this.#coinDialog('deposit')
	}

	/** Ask which coins to take from (or give to) the party, and which of the user's actors. */
	async #coinDialog(direction) {
		const owned = game.actors.filter(a => a.isOwner && COIN_HOLDERS.includes(a.type) && (game.user.isGM ? a.hasPlayerOwner || memberActors(this.actor).includes(a) : true))
		if (!owned.length) {
			ui.notifications.warn('DOLMEN.Party.NoOwnedActor', { localize: true })
			return
		}
		const esc = v => foundry.utils.escapeHTML(String(v ?? ''))
		const coins = this.actor.system.coins
		const coinInputs = [...DENOM_ORDER].reverse().map(d => {
			const label = game.i18n.localize(`DOLMEN.Coins.${d.key.charAt(0).toUpperCase() + d.key.slice(1)}`)
			const max = direction === 'take' ? ` max="${coins[d.key] || 0}"` : ''
			return `<div class="party-coin-cell">
					<label data-tooltip="${label}"><i class="fa-duotone fa-light fa-coin coin-icon ${d.icon}"></i></label>
					<input type="number" name="${d.key}" placeholder="0" min="0"${max}>
				</div>`
		}).join('')
		const options = owned.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join('')
		const titleKey = direction === 'take' ? 'DOLMEN.Party.TakeCoins' : 'DOLMEN.Party.GiveCoins'
		const result = await DialogV2.prompt({
			window: { title: game.i18n.localize(titleKey) },
			content: `
				<p>${game.i18n.localize(`${titleKey}Hint`)}</p>
				<div class="party-coins-row">${coinInputs}</div>
				<div class="form-group"><label>${game.i18n.localize('DOLMEN.Party.Target')}</label><select name="target">${options}</select></div>`,
			ok: {
				label: game.i18n.localize(titleKey),
				icon: direction === 'take' ? 'fa-solid fa-hand-holding' : 'fa-solid fa-box-open',
				callback: (event, button) => {
					const form = button.form.elements
					const picked = {}
					for (const { key } of DENOM_ORDER) picked[key] = parseInt(form[key].value) || 0
					return { coins: picked, target: form.target.value }
				}
			},
			rejectClose: false
		})
		if (!result) return
		const other = foundry.utils.fromUuidSync(result.target)
		if (!other || !DENOM_ORDER.some(({ key }) => result.coins[key] > 0)) return
		await requestPartyCoinMove({ party: this.actor, other, coins: result.coins, direction })
	}
}

export default DolmenPartySheet
