/* global foundry, game, ui, ChatMessage, CONST, Item */
/**
 * Spells cast from items: each casting uses a charge. Items without charges cast without limit.
 */
import { parseSaveLinks } from '../chat-save.js'
import { stripSecrets } from '../utils/save-links.js'
import { createChatMessage } from './chat-helpers.js'

export const SPELL_TYPES = ['Spell', 'HolySpell']

/**
 * The spell card posted to chat when a spell is cast.
 * @param {Item|object} spell - The spell, or a spell stored on an item
 * @param {string} [extra] - HTML added after the spell's fields
 * @returns {string}
 */
export function spellCardContent(spell, extra = '') {
	const sys = spell.system
	const typeLabels = {
		Spell: 'DOLMEN.Magic.Arcane.Title',
		HolySpell: 'DOLMEN.Magic.Holy.Title',
		Glamour: 'DOLMEN.Magic.Fairy.Glamours',
		Rune: 'DOLMEN.Magic.Fairy.Runes'
	}
	const typeLabel = game.i18n.localize(typeLabels[spell.type] || typeLabels.Spell)
	const field = (label, value) => `<div class="spell-field"><strong>${game.i18n.localize(label)}:</strong> ${value}</div>`

	let fields = extra
	if (sys.rank !== undefined) fields += field('DOLMEN.Magic.SpellRank', sys.rank)
	if (sys.prayerName) fields += field('DOLMEN.Magic.Prayer', sys.prayerName)
	if (sys.magnitude) fields += field('DOLMEN.Magic.Fairy.Magnitude', game.i18n.localize(`DOLMEN.Magic.Fairy.Magnitudes.${sys.magnitude}`))
	if (sys.range) fields += field('DOLMEN.Magic.Range', sys.range)
	if (sys.duration) fields += field('DOLMEN.Magic.Duration', sys.duration)
	if (sys.description) fields += `<div class="spell-description">${parseSaveLinks(stripSecrets(sys.description))}</div>`
	if (sys.codexUuid) fields += `<div class="spell-codex-link">@UUID[${sys.codexUuid}]{${game.i18n.localize('DOLMEN.Magic.CodexLink')}}</div>`

	return `
		<div class="dolmen spell-card">
			<div class="spell-header">
				<img src="${spell.img}" class="spell-card-image">
				<div class="spell-info">
					<h3>${spell.name}</h3>
					<span class="spell-type-label">${typeLabel}</span>
				</div>
			</div>
			<div class="spell-body">${fields}</div>
		</div>`
}

/**
 * A spell as stored on an item.
 * @param {Item} spell - A Spell or HolySpell item
 * @returns {object}
 */
export function itemSpellData(spell) {
	const { name, img, type, system } = spell.toObject()
	return { _id: foundry.utils.randomID(), name, img, type, system }
}

/**
 * The update that changes an item's spells. A consumable (a scroll) has a charge for each spell,
 * unless its charges were set to something else.
 * @param {Item} item
 * @param {object[]} spells - Its new spells
 * @returns {object}
 */
export function itemSpellsUpdate(item, spells) {
	const { charges, spells: before } = item.system
	const max = charges?.max || 0
	const update = { 'system.spells': spells }
	if (item.type === 'Consumable' && max === before.length) {
		update['system.charges'] = { max: spells.length, value: max ? Math.min(charges.value, spells.length) : 0 }
	}
	return update
}

/**
 * The actor's items that cast spells, for the Items magic tab.
 * @param {Actor} actor
 * @returns {object[]}
 */
export function prepareItemSpells(actor) {
	return actor.items.contents
		.filter(i => i.system.spells?.length)
		.map(item => {
			const max = item.system.charges?.max || 0
			const remaining = Math.max(0, max - (item.system.charges?.value || 0))
			return {
				id: item.id,
				name: item.name,
				img: item.img,
				hasCharges: max > 0,
				chargesLabel: `${remaining}/${max}`,
				spent: max > 0 && remaining <= 0,
				spells: item.system.spells.map((s, index) => ({ index, name: s.name, img: s.img, rank: s.system?.rank }))
			}
		})
		.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Open a stored spell's sheet (read only: it isn't a document of its own).
 * @param {Item} item - The item holding the spell
 * @param {number} index - The spell's index
 */
export function openItemSpell(item, index) {
	const data = item.system.spells?.[index]
	if (data) new Item.implementation(data).sheet.render(true)
}

/**
 * Remove an item that has run out of charges: the next of a stack starts full.
 * @param {Item} item
 */
async function removeEmptyItem(item) {
	if ((item.system.quantity || 1) <= 1) {
		await item.delete()
		return
	}
	await item.update({ 'system.quantity': item.system.quantity - 1, 'system.charges.value': 0 })
}

/**
 * Use an item: post its effects to chat, using a charge if it has charges. Without charges nothing
 * else changes, as an item is only ever removed by Remove When Empty.
 * @param {Actor} actor
 * @param {Item} item
 */
export async function useItem(actor, item) {
	const max = item.system.charges?.max || 0
	const used = item.system.charges?.value || 0
	if (max && used >= max) {
		ui.notifications.warn(game.i18n.format('DOLMEN.Magic.Items.NoCharges', { item: item.name }))
		return
	}
	if (max) await spendCharge(item)
	await sendItemToChat(actor, item, max ? `<span class="trait-chat-usage">${max - used - 1}/${max} ${game.i18n.localize('DOLMEN.Traits.Remaining')}</span>` : '')
}

/**
 * Post an item's name and effects (or its notes) to chat.
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} [usageInfo] - HTML added after the effects
 */
export async function sendItemToChat(actor, item, usageInfo = '') {
	const desc = item.system.effects || stripSecrets(item.system.notes) || ''
	const descHtml = desc ? `<div class="trait-chat-desc">${desc}</div>` : ''
	const content = `
		<div class="dolmen trait-roll">
			<div class="trait-header">
				<h3>${item.name}</h3>
			</div>
			${descHtml}
			${usageInfo}
		</div>`
	await createChatMessage({
		speaker: ChatMessage.getSpeaker({ actor }),
		content,
		style: CONST.CHAT_MESSAGE_STYLES.OTHER
	})
}

/**
 * Use one of an item's charges. The last charge empties only one of a stack.
 * @param {Item} item - An item with charges left
 */
export async function spendCharge(item) {
	const { charges, quantity, removeWhenEmpty } = item.system
	const used = (charges.value || 0) + 1
	const empty = used >= charges.max
	if (empty && removeWhenEmpty) {
		await removeEmptyItem(item)
	} else if (empty && quantity > 1) {
		const data = item.toObject()
		delete data._id
		data.system.quantity = 1
		data.system.charges.value = used
		await removeEmptyItem(item)
		await item.actor.createEmbeddedDocuments('Item', [data])
	} else {
		await item.update({ 'system.charges.value': used })
	}
}

// uuids of items being cast from, so a double-click can't cast twice for one charge
const casting = new Set()

/**
 * Cast one of an item's spells: post its card, then use a charge if it has them.
 * @param {Actor} actor - The caster
 * @param {Item} item - The item holding the spell
 * @param {number} index - The spell's index
 */
export async function castItemSpell(actor, item, index) {
	if (casting.has(item.uuid)) return
	const spell = item.system.spells?.[index]
	if (!spell) return
	const max = item.system.charges?.max || 0
	const left = max - (item.system.charges?.value || 0)
	if (max > 0 && left <= 0) {
		ui.notifications.warn(game.i18n.format('DOLMEN.Magic.Items.NoCharges', { item: item.name }))
		return
	}

	// only arcane or holy spell-casters can use these: warn, but let the Referee decide
	const magic = spell.type === 'HolySpell' ? 'holyMagic' : 'arcaneMagic'
	if (actor.system[magic] && !actor.system[magic].enabled) {
		ui.notifications.warn(game.i18n.format(`DOLMEN.Magic.Items.Not${spell.type === 'HolySpell' ? 'Holy' : 'Arcane'}`, { name: actor.name }))
	}

	let source = game.i18n.format('DOLMEN.Magic.Items.CastFrom', { item: item.name })
	if (item.system.casterLevel) {
		const level = Math.max(item.system.casterLevel, actor.system.level || 0)
		source += ` (${game.i18n.format('DOLMEN.Magic.Items.CasterLevel', { level })})`
	}
	if (max > 0) source += `. ${game.i18n.format('DOLMEN.Magic.Items.ChargesLeft', { count: left - 1 })}`
	casting.add(item.uuid)
	try {
		await createChatMessage({
			speaker: ChatMessage.getSpeaker({ actor }),
			content: spellCardContent(spell, `<div class="spell-field"><em>${source}</em></div>`),
			style: CONST.CHAT_MESSAGE_STYLES.OTHER
		})
		if (max > 0) await spendCharge(item)
	} finally {
		casting.delete(item.uuid)
	}
}
