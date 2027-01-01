/* global game, canvas */
import { distanceText, isMetric } from '../utils/units.js'

/**
 * A party member's card (party viewer and party sheet): name coloured by role, portrait, HP, AC,
 * speed and encumbrance, and an HP bar. Click opens the sheet; right-click pans to the member's
 * token on the current scene.
 * @param {Actor} actor - The member
 * @param {object} [options]
 * @param {Function} [options.onRemove] - Shown as a remove button (GM) when given
 * @returns {HTMLElement}
 */
export function buildMemberCard(actor, { onRemove } = {}) {
	const card = document.createElement('div')
	card.className = 'party-member-card'
	card.dataset.actorId = actor.id

	const nameEl = document.createElement('span')
	let nameClass = 'party-name name-player'
	if (actor.type !== 'Adventurer') nameClass = 'party-name name-ally'
	else if (actor.system.retainer) nameClass = 'party-name name-retainer'
	nameEl.className = nameClass
	nameEl.textContent = actor.name
	nameEl.dataset.tooltipText = actor.name
	card.appendChild(nameEl)

	const body = document.createElement('div')
	body.className = 'party-body'
	const img = document.createElement('img')
	img.className = 'party-portrait'
	img.src = actor.prototypeToken?.texture?.src || actor.img || 'icons/svg/mystery-man.svg'
	img.alt = actor.name
	body.appendChild(img)

	const stats = document.createElement('div')
	stats.className = 'party-stats'
	const adjusted = actor.system.final || null
	const hp = actor.system.hp
	const hpMax = adjusted?.hp?.max ?? hp.max
	const hpRatio = hpMax > 0 ? hp.value / hpMax : 0
	let hpClass = 'hp-healthy'
	if (hpRatio <= 0) hpClass = 'hp-dead'
	else if (hpRatio <= 0.25) hpClass = 'hp-critical'
	else if (hpRatio <= 0.5) hpClass = 'hp-wounded'

	// Speed: adjusted for adventurers, base for creatures and horses
	const speed = adjusted?.speed ?? actor.system.speed

	// Encumbrance: only for adventurers with encumbrance enabled
	let encHtml = ''
	if (actor.type === 'Adventurer') {
		const enc = actor.system.encumbranceResult
		if (enc && enc.speed !== null) {
			const shown = enc.equipped ?? enc
			encHtml = `<span class="party-enc"><i class="fa-solid fa-weight-hanging"></i> ${shown.current}/${shown.max}</span>`
		}
	}

	stats.innerHTML = `<span class="party-hp ${hpClass}"><i class="fa-solid fa-heart"></i> ${hp.value}/${hpMax}</span>`
		+ `<div class="party-stat-row"><span class="party-ac"><i class="fa-solid fa-shield"></i> ${adjusted?.ac ?? actor.system.ac}</span>`
		+ `<span class="party-speed"><i class="fa-solid fa-person-running"></i> ${isMetric() ? distanceText(speed) : speed}</span></div>`
		+ encHtml
	body.appendChild(stats)
	card.appendChild(body)

	const hpBar = document.createElement('div')
	hpBar.className = 'party-hp-bar'
	const hpFill = document.createElement('div')
	hpFill.className = `party-hp-bar-fill ${hpClass}`
	hpFill.style.width = `${Math.max(0, Math.min(100, hpRatio * 100))}%`
	hpBar.appendChild(hpFill)
	card.appendChild(hpBar)

	if (onRemove && game.user.isGM) {
		const removeBtn = document.createElement('button')
		removeBtn.type = 'button'
		removeBtn.className = 'party-remove-btn'
		removeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>'
		removeBtn.dataset.tooltip = 'DOLMEN.PartyViewer.Remove'
		removeBtn.ariaLabel = game.i18n.localize('DOLMEN.PartyViewer.Remove')
		removeBtn.addEventListener('click', (e) => {
			e.stopPropagation()
			onRemove()
		})
		card.appendChild(removeBtn)
	}

	card.addEventListener('click', () => actor.sheet.render(true))
	card.addEventListener('contextmenu', (e) => {
		e.preventDefault()
		const token = canvas.scene?.tokens.find(t => t.actorLink && t.actorId === actor.id)?.object
		if (token) {
			canvas.animatePan({ x: token.center.x, y: token.center.y, duration: 250 })
			canvas.ping(token.center)
		}
	})
	return card
}
