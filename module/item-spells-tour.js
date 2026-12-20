/* global foundry, game, Actor, CONST */
import { ITEM_SPELLS_TOUR_STEPS, exampleAdventurerData } from './item-spells-tour-steps.js'

/**
 * A guided tour of making and using magic items, on an example adventurer made in memory only: it's
 * never saved, so the world doesn't change and a reload part way through leaves nothing behind.
 */
class ItemSpellsTour extends foundry.nue.Tour {
	#sheets = null

	async start() {
		if (!this.#sheets) {
			const data = exampleAdventurerData(key => game.i18n.localize(key))
			const items = data.items.map(item => ({ _id: foundry.utils.randomID(), ...item }))
			const actor = new Actor.implementation({
				...data, items, _id: foundry.utils.randomID(), ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
			})
			const [wand, scroll] = items.map(item => actor.items.get(item._id).sheet)
			this.#sheets = { adventurer: actor.sheet, wand, scroll }
		}
		return super.start()
	}

	/** Every way through the tour but exit() comes past here: close the sheets once it's done. */
	async progress(stepIndex) {
		await super.progress(stepIndex)
		if (this.status !== foundry.nue.Tour.STATUS.IN_PROGRESS) this.#cleanUp()
	}

	exit() {
		super.exit()
		this.#cleanUp()
	}

	#cleanUp() {
		for (const sheet of Object.values(this.#sheets ?? {})) sheet.close()
		this.#sheets = null
	}

	async _preStep() {
		await super._preStep()
		const { sheet: name, tab } = this.currentStep
		const sheet = this.#sheets[name]
		if (tab) Object.assign(sheet.tabGroups, { primary: tab, magic: 'items' })
		for (const other of Object.values(this.#sheets)) if (other !== sheet) await other.close({ animate: false })
		await sheet.render({ force: true })
	}

	// the user's own sheets may be open too
	_getTargetElement(selector) {
		return this.#sheets[this.currentStep.sheet].element.querySelector(selector)
	}
}

/** Add the tour to Tour Management (call in ready). */
export function registerItemSpellsTour() {
	game.tours.register('dolmenwood', 'magicItems', new ItemSpellsTour({
		title: 'DOLMEN.Magic.Items.Tour.Title',
		description: 'DOLMEN.Magic.Items.Tour.Description',
		display: true,
		canBeResumed: false,
		steps: ITEM_SPELLS_TOUR_STEPS
	}))
}
