/* global foundry, game */
import { GM_TOUR_STEPS, PLAYER_TOUR_STEPS, exampleFight } from './phase-tour-steps.js'
import { showExampleFight } from './phase-bar.js'

/** A guided tour of the combat phase bar, shown on an example fight. Referees and players get their own. */
class PhaseBarTour extends foundry.nue.Tour {
	/** Every way through the tour but exit() comes past here: put the bar back once it's done. */
	async progress(stepIndex) {
		await super.progress(stepIndex)
		if (this.status !== foundry.nue.Tour.STATUS.IN_PROGRESS) await showExampleFight(null)
	}

	exit() {
		super.exit()
		showExampleFight(null)
	}

	async _preStep() {
		await super._preStep()
		await showExampleFight(exampleFight(this.currentStep.fight, game.user.isGM, key => game.i18n.localize(key)))
	}

	/** Foundry lights up one area per step: cut a second hole in its shade for a step that points at two. */
	async _renderStep() {
		await super._renderStep()
		const { alsoLit } = this.currentStep
		const second = alsoLit && document.querySelector(alsoLit)
		if (!second) return
		const shade = this.fadeElement.getBoundingClientRect()
		const { x, y, width, height } = second.getBoundingClientRect()
		const pad = 5
		const hole = `M${x - shade.x - pad} ${y - shade.y - pad}h${width + 2 * pad}v${height + 2 * pad}h${-width - 2 * pad}Z`
		this.fadeElement.style.clipPath = `path(evenodd, "M-9999 -9999H9999V9999H-9999Z ${hole}")`
	}
}

/** Add the tour to Tour Management (call in ready). */
export function registerPhaseBarTour() {
	const tour = new PhaseBarTour({
		title: 'DOLMEN.Combat.Phases.Tour.Title',
		description: 'DOLMEN.Combat.Phases.Tour.Description',
		display: true,
		steps: game.user.isGM ? GM_TOUR_STEPS : PLAYER_TOUR_STEPS
	})
	game.tours.register('dolmenwood', 'combat-phase-bar', tour)
	// The step's card is a tooltip, which Foundry closes when the pointer leaves the lit part. The tour's own overlay
	// makes it leave, such as right after a click on the help button.
	window.addEventListener('pointerleave', event => {
		if (foundry.nue.Tour.activeTour === tour && event.target === tour.targetElement) event.stopPropagation()
	}, { capture: true })
}
