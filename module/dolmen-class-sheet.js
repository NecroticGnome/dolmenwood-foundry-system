/* global foundry, game */
import { buildChoices, buildWeaponProfOptions, buildArmorProfOptions, buildClassSkillOptions, WEAPON_PROF_GROUPS, getWeaponTypesForGroup } from './utils/choices.js'
import { extractJSON, assignReplacing, warnInvalidJSON, watchJSONInputs } from './utils/form-helpers.js'
import { openCodex } from './utils/codex.js'

const { HandlebarsApplicationMixin } = foundry.applications.api
const { ItemSheetV2 } = foundry.applications.sheets

function formatCompactJSON(data) {
	if (Array.isArray(data)) {
		if (data.every(v => !Array.isArray(v) && typeof v !== 'object')) {
			return JSON.stringify(data)
		}
		const lines = data.map(item => '  ' + JSON.stringify(item))
		return '[\n' + lines.join(',\n') + '\n]'
	}
	if (typeof data === 'object' && data !== null) {
		const entries = Object.entries(data)
		if (entries.length === 0) return '{}'
		const lines = entries.map(([key, val]) => '  "' + key + '": ' + JSON.stringify(val))
		return '{\n' + lines.join(',\n') + '\n}'
	}
	return JSON.stringify(data)
}

class DolmenClassSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
	static DEFAULT_OPTIONS = {
		classes: ['dolmen', 'sheet', 'class'],
		tag: 'form',
		form: {
			submitOnChange: true
		},
		position: {
			width: 550,
			height: 640
		},
		window: {
			resizable: true
		}
	}

	static PARTS = {
		tabs: {
			template: 'systems/dolmenwood/templates/items/parts/class-tabs.html'
		},
		details: {
			template: 'systems/dolmenwood/templates/items/parts/class-details.html',
			scrollable: ['']
		},
		traits: {
			template: 'systems/dolmenwood/templates/items/parts/class-traits.html',
			scrollable: ['']
		}
	}

	static TABS = {
		primary: {
			tabs: [
				{ id: 'details', icon: 'fas fa-list', label: 'DOLMEN.Class.TabDetails' },
				{ id: 'traits', icon: 'fas fa-star', label: 'DOLMEN.Class.TabTraits' }
			],
			initial: 'details'
		}
	}

	tabGroups = {
		primary: 'details'
	}

	_getTabs() {
		const tabs = {}
		for (const [groupId, groupConfig] of Object.entries(DolmenClassSheet.TABS)) {
			const group = {}
			for (const t of groupConfig.tabs) {
				group[t.id] = {
					id: t.id,
					group: groupId,
					icon: t.icon,
					label: game.i18n.localize(t.label),
					active: this.tabGroups[groupId] === t.id,
					cssClass: this.tabGroups[groupId] === t.id ? 'active' : ''
				}
			}
			tabs[groupId] = group
		}
		return tabs
	}

	async _prepareContext(options) {
		const context = await super._prepareContext(options)

		context.item = this.item
		context.system = this.item.system
		context.tabs = this._getTabs()
		context.hasCodexLink = !!this.item.system.codexUuid

		// Choices
		context.spellTypeChoices = buildChoices('DOLMEN.Class.SpellTypeChoices', ['none', 'arcane', 'holy', 'fairy'])
		context.combatAptitudeChoices = buildChoices('DOLMEN.Class.CombatAptitudeChoices', ['martial', 'semi-martial', 'non-martial'])
		context.abilityChoices = buildChoices('DOLMEN.Abilities', ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution', 'charisma'])
		// Kindred choices from compendium
		const kindredPack = game.packs.get('dolmenwood.kindreds')
		if (kindredPack) {
			const kindredIndex = await kindredPack.getIndex({ fields: ['system.kindredId'] })
			context.kindredChoices = Object.fromEntries(
				kindredIndex
					.filter(e => e.system?.kindredId)
					.map(e => [e.system.kindredId, e.name])
			)
		} else {
			context.kindredChoices = {}
		}

		// Prime abilities multi-select
		const abilityIds = ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution', 'charisma']
		const currentPrime = this.item.system.primeAbilities || []
		context.primeAbilityOptions = abilityIds.map(id => ({
			id,
			label: game.i18n.localize(`DOLMEN.Abilities.${id.charAt(0).toUpperCase() + id.slice(1)}`),
			checked: currentPrime.includes(id)
		}))

		// Weapon proficiency multi-select
		context.weaponProfOptions = buildWeaponProfOptions(this.item.system.weaponsProficiency)

		// Armor proficiency multi-select
		context.armorProfOptions = buildArmorProfOptions(this.item.system.armorProficiency)

		// Class skills multi-select
		context.classSkillOptions = buildClassSkillOptions(this.item.system.classSkills)

		// Localization key for display
		const classId = this.item.system.classId
		context.localizationKey = classId ? `DOLMEN.Classes.${classId}` : ''

		// Format traits as JSON for editing
		context.traitsJSON = JSON.stringify(this.item.system.traits, null, 2)

		// Format progressions with compact arrays
		context.spellProgressionJSON = formatCompactJSON(this.item.system.spellProgression)
		context.glamourProgressionJSON = formatCompactJSON(this.item.system.glamourProgression)
		context.xpThresholdsJSON = formatCompactJSON(this.item.system.xpThresholds)
		context.attackProgressionJSON = formatCompactJSON(this.item.system.attackProgression)
		context.saveProgressionsJSON = formatCompactJSON(this.item.system.saveProgressions)
		context.skillProgressionsJSON = formatCompactJSON(this.item.system.skillProgressions)

		return context
	}

	async _preparePartContext(partId, context) {
		context = await super._preparePartContext(partId, context)
		if (['details', 'traits'].includes(partId)) {
			context.tab = context.tabs?.primary?.[partId] || {
				id: partId,
				cssClass: this.tabGroups.primary === partId ? 'active' : ''
			}
		}
		return context
	}

	_onChangeTab(tabId, group) {
		this.tabGroups[group] = tabId
		this.render()
	}

	_processFormData(event, form, formData) {
		const flat = formData.object
		const jsonFields = ['xpThresholds', 'spellProgression', 'glamourProgression', 'attackProgression', 'saveProgressions', 'skillProgressions', 'traits']
		const jsonValues = extractJSON(flat, jsonFields, 'system', (field, err) => warnInvalidJSON(this.element, field, err))
		const result = foundry.utils.expandObject(flat)
		assignReplacing(result.system, jsonValues, this.item.system)
		return result
	}

	/** Keep the codex Open button working on a sheet that can't be edited (a locked compendium, or a viewer) */
	_toggleDisabled(disabled) {
		super._toggleDisabled(disabled)
		const codexBtn = this.element.querySelector('.codex-link-btn')
		if (codexBtn) codexBtn.disabled = false
	}

	_onRender(context, options) {
		super._onRender(context, options)
		watchJSONInputs(this.element)

		// Restore scroll position after re-render
		const scrollEl = this.element.querySelector('.class-details')
		if (scrollEl && this._savedScrollTop !== undefined) {
			scrollEl.scrollTop = this._savedScrollTop
			this._savedScrollTop = undefined
		}

		// Tab click listeners
		this.element.querySelectorAll('.tabs .item').forEach(tab => {
			tab.addEventListener('click', (event) => {
				event.preventDefault()
				const { tab: tabId, group } = event.currentTarget.dataset
				this._onChangeTab(tabId, group)
			})
		})

		// Portrait picker
		const portrait = this.element.querySelector('.portrait-image')
		if (portrait) {
			portrait.addEventListener('click', () => {
				new foundry.applications.apps.FilePicker.implementation({
					type: 'image',
					current: this.item.img,
					callback: (path) => this.item.update({ img: path })
				}).browse()
			})
		}

		// Handle codex link button click
		const codexBtn = this.element.querySelector('.codex-link-btn')
		if (codexBtn) {
			codexBtn.addEventListener('click', async () => {
				const uuid = this.item.system.codexUuid
				if (uuid) {
					await openCodex(uuid)
				}
			})
		}

		// Codex icon in navbar (only if UUID is set)
		const codexUuid = this.item.system.codexUuid
		if (codexUuid) {
			const nav = this.element.querySelector('.tabs[data-group="primary"]')
			if (nav) {
				const codexLink = document.createElement('a')
				codexLink.className = 'item codex-nav-btn'
				codexLink.dataset.tooltip = 'DOLMEN.Item.CodexOpen'
				codexLink.ariaLabel = game.i18n.localize('DOLMEN.Item.CodexOpen')
				codexLink.innerHTML = '<i class="fas fa-book-open"></i>'
				codexLink.addEventListener('click', async (event) => {
					event.preventDefault()
					await openCodex(codexUuid)
				})
				nav.appendChild(codexLink)
			}
		}

		// Weapon proficiency checkbox handling
		const wpCheckboxes = this.element.querySelectorAll('.weapon-prof-checkbox')
		wpCheckboxes.forEach(checkbox => {
			checkbox.addEventListener('change', (event) => {
				event.stopPropagation()
				this._savedScrollTop = this.element.querySelector('.class-details')?.scrollTop
				const profId = event.currentTarget.dataset.prof
				const isGroup = event.currentTarget.dataset.group === 'true'
				const checked = event.currentTarget.checked
				let currentProf = [...(this.item.system.weaponsProficiency || [])]

				if (checked) {
					if (!currentProf.includes(profId)) {
						currentProf.push(profId)
					}
					// If "any" is checked, remove all other entries
					if (profId === 'any') {
						currentProf = ['any']
					}
					// If a group tag is checked, remove individual types covered by it
					if (isGroup && profId !== 'any') {
						const coveredTypes = getWeaponTypesForGroup(profId)
						currentProf = currentProf.filter(id =>
							WEAPON_PROF_GROUPS.includes(id) || !coveredTypes.includes(id)
						)
					}
				} else {
					const index = currentProf.indexOf(profId)
					if (index !== -1) currentProf.splice(index, 1)
				}

				this.item.update({ 'system.weaponsProficiency': currentProf })
			})
		})

		// Armor proficiency checkbox handling
		const apCheckboxes = this.element.querySelectorAll('.armor-prof-checkbox')
		apCheckboxes.forEach(checkbox => {
			checkbox.addEventListener('change', (event) => {
				event.stopPropagation()
				this._savedScrollTop = this.element.querySelector('.class-details')?.scrollTop
				const profId = event.currentTarget.dataset.prof
				const checked = event.currentTarget.checked
				let currentProf = [...(this.item.system.armorProficiency || [])]

				if (checked) {
					if (profId === 'any') {
						const hasShields = currentProf.includes('shields')
						currentProf = hasShields ? ['any', 'shields'] : ['any']
					} else if (!currentProf.includes(profId)) {
						currentProf.push(profId)
					}
					// Collapse light+medium+heavy to 'any'
					if (['light', 'medium', 'heavy'].every(t => currentProf.includes(t))) {
						const hasShields = currentProf.includes('shields')
						currentProf = hasShields ? ['any', 'shields'] : ['any']
					}
				} else {
					const index = currentProf.indexOf(profId)
					if (index !== -1) currentProf.splice(index, 1)
				}

				this.item.update({ 'system.armorProficiency': currentProf })
			})
		})

		// Prime abilities checkbox handling
		const paCheckboxes = this.element.querySelectorAll('.prime-ability-checkbox')
		paCheckboxes.forEach(checkbox => {
			checkbox.addEventListener('change', (event) => {
				event.stopPropagation()
				this._savedScrollTop = this.element.querySelector('.class-details')?.scrollTop
				const abilityId = event.currentTarget.dataset.ability
				const checked = event.currentTarget.checked
				let currentPrime = [...(this.item.system.primeAbilities || [])]

				if (checked) {
					if (!currentPrime.includes(abilityId)) {
						currentPrime.push(abilityId)
					}
				} else {
					const index = currentPrime.indexOf(abilityId)
					if (index !== -1) currentPrime.splice(index, 1)
				}

				this.item.update({ 'system.primeAbilities': currentPrime })
			})
		})

		// Class skills checkbox handling
		const csCheckboxes = this.element.querySelectorAll('.class-skill-checkbox')
		csCheckboxes.forEach(checkbox => {
			checkbox.addEventListener('change', (event) => {
				event.stopPropagation()
				this._savedScrollTop = this.element.querySelector('.class-details')?.scrollTop
				const skillId = event.currentTarget.dataset.skill
				const checked = event.currentTarget.checked
				let currentSkills = [...(this.item.system.classSkills || [])]

				if (checked) {
					if (!currentSkills.includes(skillId)) {
						currentSkills.push(skillId)
					}
				} else {
					const index = currentSkills.indexOf(skillId)
					if (index !== -1) currentSkills.splice(index, 1)
				}

				this.item.update({ 'system.classSkills': currentSkills })
			})
		})
	}
}

export default DolmenClassSheet
