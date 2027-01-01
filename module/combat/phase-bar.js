/* global game, ui, foundry, canvas, Hooks, PIXI */

/**
 * The combat phase bar: shows everyone where the combat round stands, and lets the GM step through it.
 * The combat tracker keeps the groups, declarations and initiative; the bar only reads and sets them.
 */

import { GROUP_CONFIG, DECLARATION_CONFIG, diceIcon } from './combat-data.js'
import { rollGroupInitiativeForCombat, rollInitiativeForGroup } from './combat-rolls.js'
import { checkSurprise, openDistanceMenu, openReactionMenu, openMoraleMenu } from './combat-tracker.js'
import { phaseBarEnabled, markedSurprised, hasDeclared, readRound, saveStep, followTurn } from './combat-phases.js'
import { ACTION_PHASES, canAct, moveIndex, canSeeDeclaration, countNames, roomBeside } from './phase-rules.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const MAX_FACES = 8

/** Icons, and the key of each phase's name under DOLMEN.Combat.Phases */
const PHASES = {
	declarations: { key: 'Declarations', icon: 'fa-comment-dots' },
	initiative: { key: 'Initiative', icon: 'fa-dice-d6' },
	movement: { key: 'Movement', icon: 'fa-person-running' },
	missile: { key: 'Missile', icon: 'fa-bow-arrow' },
	magic: { key: 'Magic', icon: 'fa-sparkles' },
	melee: { key: 'Melee', icon: 'fa-swords' },
	morale: { key: 'Morale', icon: 'fa-flag' }
}

/** What to say about the acting side in each phase: [declaration, key under DOLMEN.Combat.Phases] */
const REMINDERS = {
	movement: [['flee', 'Fleeing'], ['charge', 'Charging'], ['magic', 'Casting']],
	missile: [],
	magic: [['magic', 'Casting']],
	melee: [['charge', 'Charging'], ['parry', 'Parrying']]
}

const say = (key, data) => data
	? game.i18n.format(`DOLMEN.Combat.Phases.${key}`, data)
	: game.i18n.localize(`DOLMEN.Combat.Phases.${key}`)
const phaseName = phase => say(PHASES[phase].key)
/** The phase's name and what the rules say about it, for the tooltip. */
const phaseRule = phase => ACTION_PHASES.includes(phase)
	? game.i18n.localize(`DOLMEN.Combat.ActionOrder.${PHASES[phase].key}`)
	: phaseName(phase)
const sideName = id => game.i18n.localize(GROUP_CONFIG[id].labelKey)
const nameOf = combatant => combatant.token?.name || combatant.name
const inTrackerOrder = sides => [...sides].sort((a, b) => GROUP_CONFIG[a.id].sortOrder - GROUP_CONFIG[b.id].sortOrder)
const declarationName = type => type ? game.i18n.localize(DECLARATION_CONFIG[type].labelKey) : say('DeclareNothing')

/* -------------------------------------------- */
/*  Stepping through the round                  */
/* -------------------------------------------- */

/** Save the step, and give the acting side the turn so the tracker agrees with the bar. */
async function goTo({ combat, steps }, index) {
	const step = steps[index]
	const update = {}
	if (step.side !== undefined && combat.combatant?.dispositionGroup !== step.side) {
		const turn = combat.turns.findIndex(c => c.dispositionGroup === step.side && !c.isDefeated)
		if (turn >= 0) update.turn = turn
	}
	await saveStep(combat, steps, index, update)
}

/** Roll for every side that has to roll and hasn't yet. */
async function rollMissing({ combat, sides }) {
	const missing = sides.filter(s => canAct(s) && s.initiative === null).map(s => s.id)
	await rollGroupInitiativeForCombat(combat, {}, missing)
}

async function nextPhase(round) {
	const { combat, steps, step, index } = round
	if (step.phase === 'initiative' && !round.rolled) {
		await rollMissing(round)
		// a side that joined mid-round has now rolled: hand the turn back to the side that was acting
		const now = readRound(combat)
		if (now.step.side !== undefined) await goTo(now, now.index)
		return
	}
	const next = moveIndex(steps, index, 1)
	if (next < 0) return combat.nextRound()
	await goTo(round, next)
	// the setting rolls by itself from the second round on
	const autoRoll = combat.round > 1 && game.settings.get('dolmenwood', 'rerollInitiative') === 'reroll'
	if (steps[next].phase === 'initiative' && !round.rolled && autoRoll) await rollMissing(round)
}

/** The locks held by actions that are still running */
const locks = new Set()

/**
 * An action on the bar.
 * @param {(round: object, target: HTMLElement) => Promise<void>} run - Called with the app as `this`
 * @param {object} [options]
 * @param {boolean} [options.gm] - Is the action for the GM only?
 * @param {string} [options.lock] - Ignore clicks while another action with this lock runs, so that a
 *   double click doesn't skip a phase or roll twice
 */
function action(run, { gm = true, lock } = {}) {
	return async function (event, target) {
		if (example || locks.has(lock) || !game.combat || (gm && !game.user.isGM)) return
		if (lock) locks.add(lock)
		try {
			await run.call(this, readRound(game.combat), target)
		} finally {
			locks.delete(lock)
		}
	}
}

/* -------------------------------------------- */
/*  The bar                                     */
/* -------------------------------------------- */

class CombatPhaseBar extends HandlebarsApplicationMixin(ApplicationV2) {

	static DEFAULT_OPTIONS = {
		id: 'dolmen-phase-bar',
		classes: ['dolmen'],
		window: { frame: false },
		position: { width: 'auto', height: 'auto' },
		actions: {
			rollSurprise: action(({ combat }) => checkSurprise(combat), { lock: 'step' }),
			rollDistance: action(({ combat }, target) => openDistanceMenu(target, combat)),
			rollReaction: action(({ combat }, target) => openReactionMenu(target, combat)),
			checkMorale: action(({ combat }, target) => openMoraleMenu(target, combat, Number(target.dataset.side))),
			beginCombat: action(({ combat }) => combat.startCombat(), { lock: 'step' }),
			nextPhase: action(nextPhase, { lock: 'step' }),
			previousPhase: action(round => {
				const previous = moveIndex(round.steps, round.index, -1)
				if (previous >= 0) return goTo(round, previous)
			}, { lock: 'step' }),
			rerollTie: action(({ combat, sides }) =>
				rollGroupInitiativeForCombat(combat, {}, sides.filter(s => s.tied).map(s => s.id)), { lock: 'step' }),
			toggleSurprised: action(({ combat }, target) => {
				const id = Number(target.dataset.side)
				return combat.update({ flags: { dolmenwood: { surprised: { [id]: !markedSurprised(combat).includes(id) } } } })
			}),
			rollInitiative: action(({ combat, sides }, target) => {
				const side = sides.find(s => s.id === Number(target.dataset.side))
				if (side?.canRoll) return rollInitiativeForGroup(combat, side.id)
			}, { gm: false, lock: 'step' }),
			startTour: action(() => game.tours.get('dolmenwood.combat-phase-bar').start(), { gm: false }),
			toggleCollapsed: action(function () {
				const collapsed = !isCollapsed()
				if (collapsed) this.#declaring = false
				return game.settings.set('dolmenwood', 'combatPhaseBarCollapsed', collapsed)
			}, { gm: false }),
			toggleDeclarations: action(function () {
				this.#declaring = !this.#declaring
				refreshPhaseBar()
			}, { gm: false }),
			declare: action(CombatPhaseBar.#onDeclare, { gm: false }),
			pingCombatant: action(({ combat }, target) => {
				const combatant = combat.combatants.get(target.dataset.combatantId)
				if (!combatant) return
				// everyone sees a ping, so it would give a hidden combatant away
				if (combatant.hidden || combatant.token?.hidden) return ui.combat._onPanToCombatant(combatant)
				return ui.combat._onPingCombatant(combatant)
			}, { gm: false })
		}
	}

	static PARTS = {
		bar: {
			template: 'systems/dolmenwood/templates/combat/phase-bar.html',
			scrollable: ['.phase-declarations']
		}
	}

	/** Is the declarations panel open? */
	#declaring = false

	/** The round the panel last opened by itself for */
	#askedRound = null

	/** Where the bar is being dragged to */
	#dragged = null

	static async #onDeclare(round, target) {
		const { combat, step, declarers } = round
		if (!game.user.isGM && step.phase !== 'declarations') return
		const mine = declarers.filter(c => c.isOwner)
		const combatant = mine.find(c => c.id === target.dataset.combatantId)
		if (!combatant) return
		await combatant.update({ flags: { dolmenwood: {
			declaration: target.dataset.declaration || null,
			declaredRound: combat.round
		} } })
		if (!game.user.isGM && mine.every(hasDeclared)) this.#declaring = false
		refreshPhaseBar()
	}

	/* -------------------------------------------- */
	/*  Context Preparation                         */
	/* -------------------------------------------- */

	async _prepareContext() {
		const combat = example ?? game.combat
		if (!combat) return {}
		const isGM = game.user.isGM
		const collapsed = isCollapsed()
		const round = readRound(combat)
		const surprise = inTrackerOrder(round.sides).filter(s => !s.out).map(({ id }) => {
			const marked = markedSurprised(combat).includes(id), side = sideName(id)
			return {
				id,
				label: side,
				color: GROUP_CONFIG[id].color,
				marked,
				hint: say(marked ? 'SideSurprised' : 'SideNotSurprised', { side })
			}
		})
		if (!combat.started) return { isGM, collapsed, surprise, checks: this.#prepareChecks(combat) }

		const { step, steps, index, sides, due, declarers } = round
		const declaringNow = step.phase === 'declarations'
		const mine = declarers.filter(c => c.isOwner)
		if (!example) this.#openDeclarations(combat, declaringNow, mine)
		// players declare during declarations; the GM can put a mistake right at any time
		const canDeclare = mine.length > 0 && (isGM ? !collapsed : declaringNow)
		const faces = this.#prepareFaces(round)
		const morale = due.map(({ id }) => ({
			id,
			label: say('CheckMorale', { side: sideName(id) }),
			now: step.phase === 'morale'
		}))
		const chips = this.#prepareChips(round)
		return {
			started: true,
			isGM,
			collapsed,
			// one small row when collapsed, with all that waits for this user
			...(collapsed ? {
				now: this.#prepareNow(round),
				chips: isGM ? [] : chips.filter(c => c.canRoll)
			} : {
				groups: this.#prepareTrack(round),
				faces: faces.slice(0, MAX_FACES),
				moreFaces: Math.max(0, faces.length - MAX_FACES),
				chips,
				status: this.#prepareStatus(round),
				reminders: this.#prepareReminders(round),
				surprise: declaringNow && combat.round === 1 ? surprise : null
			}),
			roundLabel: say('Round', { round: combat.round }),
			prompt: isGM ? null : this.#preparePrompt(round, mine),
			mustDeclare: !isGM && declaringNow && mine.some(c => !hasDeclared(c)),
			yourTurn: !isGM && mine.some(c => c.dispositionGroup === step.side),
			tied: step.phase === 'initiative' && sides.some(s => s.tied),
			morale,
			canDeclare,
			declarations: canDeclare && (example ? example.showsDeclarations : this.#declaring) ? this.#prepareDeclarations(round, mine) : null,
			canGoBack: moveIndex(steps, index, -1) >= 0,
			nextLabel: this.#prepareNextLabel(round)
		}
	}

	#prepareChecks(combat) {
		const done = combat.getFlag('dolmenwood', 'checks') ?? {}
		return [
			{ action: 'rollSurprise', icon: 'fa-seal-exclamation', label: 'DOLMEN.Combat.SurpriseRoll', done: done.surprise },
			{ action: 'rollDistance', icon: 'fa-people-arrows', label: 'DOLMEN.Combat.EncounterDistance', done: done.distance },
			{ action: 'rollReaction', icon: 'fa-masks-theater', label: 'DOLMEN.Combat.ReactionRoll', done: done.reaction }
		]
	}

	/** Open the declarations panel at the start of a round, and close it when declarations are over. */
	#openDeclarations(combat, declaringNow, mine) {
		const key = `${combat.id}.${combat.round}`
		if (declaringNow && this.#askedRound !== key) {
			this.#askedRound = key
			this.#declaring = game.settings.get('dolmenwood', 'combatPhaseBarDeclare')
				&& !isCollapsed()
				&& (game.user.isGM || mine.some(c => !hasDeclared(c)))
		} else if (!declaringNow && this.#askedRound) {
			this.#askedRound = null
			this.#declaring = false
		}
	}

	/** The collapsed bar's one line: who acts, and in which phase. */
	#prepareNow({ sides, step }) {
		const side = sides.find(s => s.id === step.side)
		if (side && !side.visible) return { label: say('RefereeActs') }
		const phase = { label: phaseName(step.phase), rule: phaseRule(step.phase), icon: PHASES[step.phase].icon }
		return side ? { ...phase, side: sideName(side.id), color: GROUP_CONFIG[side.id].color } : phase
	}

	#prepareTrack({ sides, steps, step, index, rolled }) {
		const card = (s, i) => ({
			id: s.key.replace(':', '_'),
			label: phaseName(s.phase),
			rule: phaseRule(s.phase),
			icon: PHASES[s.phase].icon,
			current: i === index,
			done: i < index || (s.phase === 'initiative' && s.out)
		})
		const cards = steps.map(card)
		const upcoming = phase => ({ id: phase, label: phaseName(phase), rule: phaseRule(phase), icon: PHASES[phase].icon })
		const start = { open: true, acting: true, cards: cards.slice(0, 2) }
		if (!rolled) {
			return [
				start,
				{ open: true, label: say('EachSide'), cards: ACTION_PHASES.map(upcoming) },
				{ cards: [upcoming('morale')] }
			]
		}
		// the acting side, or the next to act, has its phases written out
		const shown = sides.filter(s => s.visible && (!s.out || s.id === step.side))
		const open = step.phase === 'morale' ? null : step.side ?? shown.find(canAct)?.id
		return [
			start,
			...shown.map(s => ({
				label: sideName(s.id),
				color: GROUP_CONFIG[s.id].color,
				...prepareRoll(s),
				open: s.id === open,
				acting: s.id === step.side,
				idle: !canAct(s),
				cards: cards.filter((_c, i) => steps[i].side === s.id)
			})),
			{ open: step.phase === 'morale', acting: step.phase === 'morale', cards: [cards.at(-1)] }
		]
	}

	/** Tell players using a screen reader when it's up to them. Others see it from the highlights. */
	#preparePrompt({ sides, step }, mine) {
		if (step.phase === 'declarations') return mine.some(c => !hasDeclared(c)) ? say('DeclareNow') : null
		if (step.phase === 'initiative') return sides.some(s => s.canRoll) ? say('RollNow') : null
		return mine.some(c => c.dispositionGroup === step.side) ? say('YourSideActs') : null
	}

	#prepareFace(combatant, waiting = false, declared = false) {
		const name = nameOf(combatant)
		const type = canSeeDeclaration(combatant, game.user.isGM) ? combatant.declaration : null
		const badge = type ? DECLARATION_CONFIG[type]?.icon : declared ? 'fa-solid fa-check' : null
		let tooltip = say(waiting ? 'PingWaiting' : 'Ping', { name })
		if (badge) tooltip = say('PingDeclared', { name, declaration: declarationName(type) })
		return { id: combatant.id, img: combatant.img || combatant.token?.texture?.src, name, badge, tooltip, waiting }
	}

	/** Who the phase is about: the players' characters while declaring, then the acting side. */
	#prepareFaces({ step, sides, declarers }) {
		if (step.phase === 'declarations') {
			// those still to declare first, so a big party doesn't push them off the end
			return declarers.filter(c => c.visible && c.actor?.hasPlayerOwner)
				.sort((a, b) => hasDeclared(a) - hasDeclared(b))
				.map(c => this.#prepareFace(c, !hasDeclared(c), hasDeclared(c)))
		}
		const side = sides.find(s => s.id === step.side)
		return side ? side.members.filter(c => c.visible).map(c => this.#prepareFace(c)) : []
	}

	#prepareChips({ step, sides }) {
		if (step.phase !== 'initiative') return []
		return inTrackerOrder(sides).filter(s => s.visible && !s.out).map(s => ({
			id: s.id,
			label: sideName(s.id),
			color: GROUP_CONFIG[s.id].color,
			canRoll: s.canRoll,
			...prepareRoll(s)
		}))
	}

	/** Lines about what matters in the phase. */
	#prepareStatus({ step, sides, due }) {
		const visible = sides.filter(s => s.visible)
		if (step.phase === 'declarations') {
			const surprised = inTrackerOrder(visible).filter(s => s.surprised && !s.out)
			return surprised.length ? [say('CannotAct', { names: surprised.map(s => sideName(s.id)).join(', ') })] : []
		}
		if (step.phase === 'initiative') return visible.filter(s => s.tied).length > 1 ? [say('Tied')] : []
		if (step.phase === 'morale') {
			if (!game.user.isGM) return [say('RefereeMorale')]
			return due.length ? [] : [say('MoraleChecked')]
		}

		const side = sides.find(s => s.id === step.side)
		return side.visible ? [] : [say('RefereeActs')]
	}

	/** What the players' characters declared, or in later phases what was declared that matters now. */
	#prepareReminders({ step, sides, declarers }) {
		if (step.phase === 'declarations') {
			const party = declarers.filter(c => c.visible && c.actor?.hasPlayerOwner)
			const names = members => countNames(members.map(nameOf))
			const nobodyYet = party.length > 1 && !party.some(hasDeclared)
			return [
				...['charge', 'magic', 'flee', 'parry', ''].map(type => ({
					caption: declarationName(type),
					names: names(party.filter(c => hasDeclared(c) && (c.declaration ?? '') === type))
				})),
				{
					caption: say('Waiting'),
					names: nobodyYet ? say('Everyone') : names(party.filter(c => !hasDeclared(c))),
					waiting: true
				}
			].filter(r => r.names)
		}
		const side = sides.find(s => s.id === step.side)
		if (!side?.visible) return []
		const declared = (members, type) => countNames(members
			.filter(c => c.declaration === type && canSeeDeclaration(c, game.user.isGM)).map(nameOf))
		const reminders = REMINDERS[step.phase].map(([type, key]) => ({ caption: say(key), names: declared(side.members, type) }))
		// a caster harmed before their side acts loses the spell (p167)
		const later = sides.slice(sides.indexOf(side) + 1).filter(canAct).flatMap(s => s.members)
		reminders.push({ caption: say('SpellAtRisk'), rule: say('SpellAtRiskRule'), names: declared(later, 'magic') })
		return reminders.filter(r => r.names)
	}

	#prepareNextLabel({ steps, step, index, rolled }) {
		if (step.phase === 'initiative' && !rolled) return say('RollNow')
		const next = steps[moveIndex(steps, index, 1)]
		if (!next) return say('NextRound')
		const phase = phaseName(next.phase)
		return next.side !== undefined && next.side !== step.side
			? say('NextSide', { side: sideName(next.side), phase })
			: phase
	}

	#prepareDeclarations({ sides }, mine) {
		const types = ['', 'magic', 'flee']
		if (game.settings.get('dolmenwood', 'optionalCombatRules')) types.push('charge', 'parry')
		return inTrackerOrder(sides).map(side => ({
			label: sideName(side.id),
			color: GROUP_CONFIG[side.id].color,
			rows: mine.filter(c => c.dispositionGroup === side.id).map(c => ({
				...this.#prepareFace(c),
				waiting: c.actor?.hasPlayerOwner && !hasDeclared(c),
				choices: types.map(type => ({
					type,
					icon: DECLARATION_CONFIG[type]?.icon ?? 'fa-solid fa-minus',
					label: declarationName(type),
					description: say('DeclareFor', { name: nameOf(c), declaration: declarationName(type) }),
					chosen: hasDeclared(c) && (c.declaration ?? '') === type
				}))
			}))
		})).filter(group => group.rows.length)
	}

	/* -------------------------------------------- */
	/*  Rendering                                   */
	/* -------------------------------------------- */

	async _onFirstRender(context, options) {
		await super._onFirstRender(context, options)
		this.element.addEventListener('pointerdown', event => {
			pressed = true
			this.#startDrag(event)
		})
		// A clicked button would keep the focus, and get a ring at the next key press. Keyboard "clicks" have no detail.
		this.element.addEventListener('click', event => {
			if (event.detail) document.activeElement?.blur()
		}, { capture: true })
		this.element.addEventListener('dblclick', async event => {
			// the pointer is captured by the whole bar, so that is the event's target
			if (!document.elementFromPoint(event.clientX, event.clientY)?.closest('.phase-handle')) return
			await game.settings.set('dolmenwood', 'combatPhaseBarPosition', {})
			this.place()
		})
		this.element.addEventListener('pointerover', event => highlightToken(event))
		this.element.addEventListener('pointerout', event => highlightToken(event))
	}

	async _onRender(context, options) {
		await super._onRender(context, options)
		this.place()
	}

	/**
	 * Top center of the space beside the sidebar, under the dungeon tracker, until the user moves it.
	 * Always kept on the screen.
	 */
	place() {
		if (!this.element) return
		const { left, top } = this.#dragged ?? game.settings.get('dolmenwood', 'combatPhaseBarPosition')
		const tracker = document.getElementById('dolmen-dungeon-tracker')
		const room = left === undefined
			? roomBeside(window.innerWidth, ui.sidebar?.element?.getBoundingClientRect().left)
			: window.innerWidth
		this.element.style.setProperty('--phase-room', `${room}px`)
		this.setPosition({
			width: 'auto',
			height: 'auto',
			left: left ?? (room - this.element.offsetWidth) / 2,
			top: top ?? (tracker ? tracker.getBoundingClientRect().bottom : 0) + 8
		})
	}

	#startDrag(event) {
		if (event.button !== 0 || !event.target.closest('.phase-handle')) return
		event.preventDefault()
		const box = this.element.getBoundingClientRect()
		const dx = event.clientX - box.left
		const dy = event.clientY - box.top
		const listeners = new AbortController()
		const { signal } = listeners
		// captured by the whole bar, as a render replaces the handle
		this.element.setPointerCapture(event.pointerId)
		this.element.addEventListener('pointermove', e => {
			this.#dragged = { left: e.clientX - dx, top: e.clientY - dy }
			this.place()
		}, { signal })
		this.element.addEventListener('lostpointercapture', async () => {
			listeners.abort()
			if (!this.#dragged) return
			await game.settings.set('dolmenwood', 'combatPhaseBarPosition', this.#dragged)
			this.#dragged = null
		}, { signal })
	}
}

/** A side's initiative on a die, or why it has none. */
function prepareRoll({ surprised, initiative }) {
	if (surprised) return { note: say('Surprised') }
	if (initiative === null) return { note: '…' }
	const die = diceIcon(initiative)
	return {
		die,
		rolled: say('InitiativeRolled', { roll: initiative }),
		note: die === 'fa-dice-d6' ? initiative : null
	}
}

/* -------------------------------------------- */
/*  Tokens                                      */
/* -------------------------------------------- */

let highlighted = null

/** Highlight a combatant's token while the pointer is over their portrait. */
function highlightToken(event) {
	const face = element => element?.closest?.('.phase-face')?.dataset.combatantId
	const id = face(event?.target)
	if (id && face(event.relatedTarget) === id) return
	if (highlighted && !highlighted.destroyed) highlighted._onHoverOut(event)
	highlighted = null
	if (event?.type !== 'pointerover' || !id || !canvas.ready) return
	const token = game.combat?.combatants.get(id)?.token?.object
	if (!token?.visible) return
	token._onHoverIn(event, { hoverOutOthers: true })
	highlighted = token
}

/** Each glowing token's glow, a child of the token so that it moves and hides with it */
const glows = new Map()

/** Put a glow in the group's color around the acting side's tokens. */
function drawGlows(round) {
	const side = round?.sides.find(s => s.id === round.step.side && canAct(s))
	const tokens = canvas.ready && side
		? side.members.filter(c => c.visible).map(c => c.token?.object).filter(t => t && !t.destroyed)
		: []
	const keyOf = token => `${side.id}.${token.w}.${token.h}`
	for (const [token, glow] of glows) {
		if (!glow.destroyed && tokens.includes(token) && glow.name === keyOf(token)) continue
		if (!glow.destroyed) glow.destroy()
		glows.delete(token)
	}
	if (!tokens.length) return

	// GROUP_CONFIG colors are "var(--name, #hex)", which only CSS understands
	const [, name, fallback] = GROUP_CONFIG[side.id].color.match(/\((--[\w-]+), (#\w+)\)/)
	const color = foundry.utils.Color.from(
		getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback)
	for (const token of tokens) {
		if (glows.has(token)) continue
		const glow = new PIXI.Graphics()
		const size = Math.max(token.w, token.h)
		const width = size / 50
		for (const [i, alpha] of [1, 0.5, 0.35, 0.22, 0.12, 0.06].entries()) {
			glow.lineStyle(width * 1.1, color, alpha)
				.drawCircle(token.w / 2, token.h / 2, size / 2 + width * (i + 0.5))
		}
		glow.name = keyOf(token)
		glow.eventMode = 'none'
		glow.zIndex = -1
		glows.set(token, token.addChildAt(glow, 0))
	}
}

/* -------------------------------------------- */
/*  Setup                                       */
/* -------------------------------------------- */

let bar = null

/** The tour's example fight, shown instead of the real one while the tour runs */
let example = null

/** Has the user collapsed the bar? The tour always shows all of it. */
const isCollapsed = () => !example && game.settings.get('dolmenwood', 'combatPhaseBarCollapsed')

/** Is a pointer held down on the bar? Redrawing then would replace the button and lose the click. */
let pressed = false

/** Has a redraw been put off until the pointer is released? */
let stale = false

function onRelease() {
	pressed = false
	if (!stale) return
	stale = false
	// after the click, which comes right after the release
	setTimeout(refreshPhaseBar)
}

/** Show, update or remove the bar and the glow. */
export function refreshPhaseBar() {
	// a redraw would replace the part the tour is pointing at
	if (!game.ready || example) return
	if (pressed) {
		stale = true
		return
	}
	const combat = game.combat
	const show = phaseBarEnabled() && combat?.combatants.size && (combat.started || game.user.isGM)
	const glow = show && combat.started && game.settings.get('dolmenwood', 'combatPhaseBarGlow')
	drawGlows(glow ? readRound(combat) : null)
	if (show) {
		bar ??= new CombatPhaseBar()
		bar.render({ force: true })
	} else if (bar?.rendered) {
		highlightToken()
		bar.close({ animate: false })
	}
}

/**
 * Show an example fight on the bar, whether or not the bar is turned on.
 * @param {object|null} fight - From exampleFight, or null to go back to the real one
 */
export async function showExampleFight(fight) {
	if (!fight && !example) return
	example = fight
	if (!fight) return refreshPhaseBar()
	bar ??= new CombatPhaseBar()
	await bar.render({ force: true })
}

/** Set up the combat phase bar. Call this from Hooks.once('ready', ...). */
export function initPhaseBar() {
	const refresh = foundry.utils.debounce(refreshPhaseBar, 50)
	// the tracker renders for every change to the combatants, their actors and their tokens
	for (const hook of ['renderCombatTracker', 'updateCombat', 'deleteCombat', 'canvasReady', 'drawToken']) {
		Hooks.on(hook, () => phaseBarEnabled() && refresh())
	}
	Hooks.on('updateCombat', followTurn)
	for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, onRelease, { capture: true })
	const place = () => bar?.rendered && bar.place()
	window.addEventListener('resize', place)
	if (ui.sidebar?.element) new ResizeObserver(place).observe(ui.sidebar.element)
	refreshPhaseBar()
}
