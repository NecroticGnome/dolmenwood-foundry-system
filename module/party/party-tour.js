/* global foundry, game, Actor */
import { PARTY_TOUR_STEPS, examplePartyData } from './party-tour-steps.js'
import { showExampleParty } from '../party-viewer/party-viewer.js'

/**
 * The example party, made in memory only: it's never saved, so the world doesn't change, players don't
 * see it, and a reload part way through leaves nothing behind.
 */
function createExampleParty() {
	const { party, members } = examplePartyData(key => game.i18n.localize(key))
	const make = data => new Actor.implementation({ _id: foundry.utils.randomID(), ...data })
	party.items = party.items.map(item => ({ _id: foundry.utils.randomID(), ...item }))
	return Object.assign(make(party), { exampleMembers: members.map(make) })
}

/**
 * A guided tour of the party sheet and the party viewer for GMs, shown on an example party. It opens
 * the sheet, and the tab each step is about.
 */
class PartyTour extends foundry.nue.Tour {
	#party = null

	async start() {
		this.#party ??= createExampleParty()
		showExampleParty(this.#party)
		return super.start()
	}

	/** Every way through the tour but exit() comes past here: put things back once it's done. */
	async progress(stepIndex) {
		await super.progress(stepIndex)
		if (this.status !== foundry.nue.Tour.STATUS.IN_PROGRESS) this.#cleanUp()
	}

	exit() {
		super.exit()
		this.#cleanUp()
	}

	#cleanUp() {
		if (!this.#party) return
		this.#party.sheet.close()
		this.#party = null
		showExampleParty(null)
	}

	async _preStep() {
		await super._preStep()
		const { sheet } = this.#party
		const { tab } = this.currentStep
		if (tab) sheet.tabGroups.primary = tab
		if (sheet.minimized) await sheet.maximize()
		await sheet.render({ force: true })
	}

	// other parties' sheets may be open too
	_getTargetElement(selector) {
		return this.#party.sheet.element.querySelector(selector) ?? document.querySelector(selector)
	}
}

/** Add the tour to Tour Management (call in ready). */
export function registerPartyTour() {
	game.tours.register('dolmenwood', 'party', new PartyTour({
		title: 'DOLMEN.Party.Tour.Title',
		description: 'DOLMEN.Party.Tour.Description',
		restricted: true,
		display: true,
		steps: PARTY_TOUR_STEPS
	}))
}

export function startPartyTour() {
	return game.tours.get('dolmenwood.party')?.start()
}
