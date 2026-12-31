/*global Actor, ui, game, Roll, ChatMessage, CONST, CONFIG, foundry */
import { drawFromTableRaw, drawFromTableSilent, kindredTableNames, originalDescription, parseNameColumn } from './utils/roll-tables.js'
import { createChatMessage } from './sheet/chat-helpers.js'
import { computeEncumbrance, computeAdjustedValues, getRuneUsage } from './sheet/data-context.js'
import { rollHitDie } from './sheet/dialogs.js'

// the ability scores a new character sets one by one
const ABILITY_KEYS = ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution', 'charisma']

class DolmenActor extends Actor {

	/** @override */
	static getDefaultArtwork(actorData) {
		const img = `systems/dolmenwood/assets/${actorData?.type === 'Party' ? 'party' : 'token'}_default.webp`
		return { img, texture: { src: img } }
	}

	/** @override */
	async _preCreate(data, options, user) {
		await super._preCreate(data, options, user)
		// new actors' tokens wear the dynamic token ring (unless the data says otherwise)
		if (data.prototypeToken?.ring?.enabled === undefined) {
			this.updateSource({ 'prototypeToken.ring.enabled': true })
		}
		if (data.type === 'Adventurer') {
			// a new character's ability scores are rolled or entered one by one (see the sheet's ability setup)
			if (!data.system?.abilities) this.updateSource({ 'flags.dolmenwood.unsetAbilities': ABILITY_KEYS })
			this.updateSource({
				'prototypeToken.actorLink': true,
				'prototypeToken.bar1.attribute': 'hp',
				'prototypeToken.displayBars': CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER
			})
		} else if (data.type === 'Horse' || data.type === 'Vehicle') {
			this.updateSource({
				'prototypeToken.actorLink': true,
				'prototypeToken.bar1.attribute': 'hp',
				'prototypeToken.displayBars': CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER
			})
		} else if (data.type === 'Creature') {
			this.updateSource({
				'prototypeToken.bar1.attribute': 'hp',
				'prototypeToken.displayBars': CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER
			})
		} else if (data.type === 'Party') {
			// every player sees the party (the GM may make players owners so they can move its token)
			this.updateSource({
				'prototypeToken.actorLink': true,
				'prototypeToken.displayBars': CONST.TOKEN_DISPLAY_MODES.NONE
			})
			if (data.prototypeToken?.disposition === undefined) {
				this.updateSource({ 'prototypeToken.disposition': CONST.TOKEN_DISPOSITIONS.FRIENDLY })
			}
			if (data.ownership?.default === undefined) {
				this.updateSource({ 'ownership.default': CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER })
			}
		}
	}

	/** @override */
	_onCreate(data, options, userId) {
		super._onCreate(data, options, userId)
		// with Auto Roll Abilities and Details on, a new character's abilities are rolled at once (by its creator)
		if (userId !== game.user.id || this.type !== 'Adventurer') return
		if (options.autoRoll === false || !game.settings.get('dolmenwood', 'autoRollCharacter')) return
		if (this.getFlag('dolmenwood', 'unsetAbilities')?.length) this.rollAbilities()
	}

	/**
	 * Roll 3d6 for each ability not yet set, and send the results to chat.
	 * @returns {Promise<Object<string, number>>} The rolled scores by ability, empty if all were already set
	 */
	async rollAbilities() {
		const keys = this.getFlag('dolmenwood', 'unsetAbilities') || []
		if (!keys.length) return {}
		const scores = {}
		const updateData = { 'flags.dolmenwood.unsetAbilities': [] }
		const rolls = []
		const lines = []
		for (const key of keys) {
			const roll = await new Roll('3d6').evaluate()
			rolls.push(roll)
			scores[key] = roll.total
			updateData[`system.abilities.${key}.score`] = roll.total
			const label = game.i18n.localize(`DOLMEN.Abilities.${key.charAt(0).toUpperCase()}${key.slice(1)}`)
			const rollAnchor = (await roll.toAnchor({ classes: ['inline-dsn-hidden'] })).outerHTML
			lines.push(`<p><strong>${label}:</strong> ${rollAnchor}</p>`)
		}
		await this.update(updateData)
		await createChatMessage({
			speaker: ChatMessage.getSpeaker({ actor: this }),
			content: `<div class="dolmen-roll-card"><div class="card-content"><p><strong>${game.i18n.localize('DOLMEN.RolledAbilityScores')}:</strong></p>${lines.join('')}</div></div>`,
			rolls,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER
		})
		return scores
	}

	/**
	 * Roll a name on the kindred's names table, set it, and send it to chat.
	 * @param {{label: string, rolls: string[]}} [group] - One of the kindred's nameRollGroups (the first by default)
	 * @returns {Promise<string|null>} The name, or null when there is no kindred, group or table
	 */
	async rollName(group = this.getKindredItem()?.system.nameRollGroups?.[0]) {
		const kindredItem = this.getKindredItem()
		if (!kindredItem || !group) return null
		const tableName = `${kindredItem.name} Names`
		const parts = []
		const rolls = []
		const lines = []
		// one draw for each column, e.g. a first name then a surname
		for (const column of group.rolls) {
			const draw = await drawFromTableRaw(kindredTableNames(kindredItem, 'Names'))
			if (!draw) return null
			const value = parseNameColumn(draw.result.description, column, originalDescription(draw.result))
			if (!value) return null
			const anchor = (await draw.roll.toAnchor({ classes: ['inline-dsn-hidden'] })).outerHTML
			parts.push(value)
			rolls.push(draw.roll)
			lines.push(`${anchor}: ${value}`)
		}

		const name = parts.join(' ')
		await this.update({ name })

		const labelSuffix = group.label ? ` (${game.i18n.localize(group.label)})` : ''
		await createChatMessage({
			speaker: ChatMessage.getSpeaker({ actor: this }),
			content: `<strong>${tableName}</strong>${labelSuffix}<br>${lines.join('<br>')}`,
			rolls,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER
		})
		return name
	}

	/**
	 * Roll a level 1 character's hit points (hit die + CON, minimum 1), set them, and send them to chat.
	 * @returns {Promise<{hp: number, die: number}|null>} The hit points and the die before CON, or null when the character has no class or is above level 1
	 */
	async rollHitPoints() {
		const formula = this.getClassItem()?.system.hitDice?.die
		if (!formula || this.system.level !== 1) return null
		const { roll, hp, html } = await rollHitDie(this, formula)
		// effects and traits can raise the maximum, and a new character starts at full
		const bonus = (this.system.final?.hp?.max ?? this.system.hp.max) - this.system.hp.max
		await this.update({ 'system.hp.max': hp, 'system.hp.value': Math.max(0, hp + bonus) })
		await createChatMessage({
			speaker: ChatMessage.getSpeaker({ actor: this }),
			content: `
				<div class="dolmen level-card">
					<div class="level-header">
						<i class="fas fa-heart"></i>
						<div class="level-info">
							<h3>${game.i18n.localize('DOLMEN.HitPoints')}</h3>
							<span class="level-label">${game.i18n.format('DOLMEN.LevelUpTo', { level: 1 })}</span>
						</div>
					</div>
					<div class="level-body">
						${html}
						<div class="level-summary">${hp} ${game.i18n.localize('DOLMEN.Combat.HP')}</div>
					</div>
				</div>`,
			rolls: [roll],
			style: CONST.CHAT_MESSAGE_STYLES.OTHER
		})
		return { hp, die: roll.total }
	}

	/** @override */
	prepareDerivedData() {
		super.prepareDerivedData()
		if (this.type !== 'Adventurer') return
		if (!game?.settings) return
		const encumbrance = computeEncumbrance(this)
		const adjusted = computeAdjustedValues(this, encumbrance.speed)
		this.system.final = adjusted
		this.system.encumbranceResult = encumbrance
	}

	/** @override */
	async _preUpdate(changed, options, user) {
		await super._preUpdate(changed, options, user)

		// Handle customizeSkills toggle for Adventurers
		if (this.type === 'Adventurer' && changed.system?.customizeSkills !== undefined) {
			const newValue = changed.system.customizeSkills
			const oldValue = this.system.customizeSkills

			// Only reset if the value actually changed
			if (newValue !== oldValue) {
				await this._resetSkillsForCustomizeToggle(newValue, changed)
			}
		}

		// Handle level changes for Adventurers
		if (this.type === 'Adventurer' && changed.system?.level !== undefined) {
			const newLevel = changed.system.level
			const oldLevel = this.system.level

			// Only apply class progression if level actually changed
			if (newLevel !== oldLevel && newLevel >= 1 && newLevel <= CONFIG.DOLMENWOOD.maxLevel) {
				await this._applyClassProgression(newLevel, changed)
			}

			// Refresh x/level runes on level up
			if (newLevel > oldLevel) {
				this._refreshLevelRunes(changed)
			}
		}
	}

	/**
	 * Apply class progression bonuses when level changes.
	 * Updates attack bonus, saving throws, and skill targets based on class progression tables.
	 * @param {number} newLevel - The new character level
	 * @param {object} changed - The update object being modified
	 * @private
	 */
	async _applyClassProgression(newLevel, changed) {
		const classItem = this.getClassItem()
		if (!classItem) return

		const progression = classItem.system

		// Apply attack bonus from progression table
		if (progression.attackProgression?.[newLevel - 1] !== undefined) {
			changed.system = changed.system || {}
			changed.system.attack = progression.attackProgression[newLevel - 1]
		}

		// Apply saving throws from progression tables
		if (progression.saveProgressions) {
			changed.system = changed.system || {}
			changed.system.saves = changed.system.saves || {}

			for (const save of ['doom', 'ray', 'hold', 'blast', 'spell']) {
				if (progression.saveProgressions[save]?.[newLevel - 1] !== undefined) {
					changed.system.saves[save] = progression.saveProgressions[save][newLevel - 1]
				}
			}
		}

		// Apply skill targets from progression tables (unless customizing skills)
		if (progression.skillProgressions && !this.system.customizeSkills) {
			changed.system = changed.system || {}

			// Update base skills (listen, search, survival)
			const baseSkills = ['listen', 'search', 'survival']
			for (const skill of baseSkills) {
				if (progression.skillProgressions[skill]?.[newLevel - 1] !== undefined) {
					changed.system.skills = changed.system.skills || {}
					changed.system.skills[skill] = progression.skillProgressions[skill][newLevel - 1]
				}
			}

			// Update extra skills (stored in extraSkills array)
			const currentExtraSkills = this.system.extraSkills || []
			if (currentExtraSkills.length > 0) {
				// Map through all extra skills and update targets if progression exists
				const updatedExtraSkills = currentExtraSkills.map(skill => {
					const progressionTarget = progression.skillProgressions[skill.id]?.[newLevel - 1]
					if (progressionTarget !== undefined) {
						return { ...skill, target: progressionTarget }
					}
					return skill
				})

				// Only update if something actually changed
				const hasChanges = updatedExtraSkills.some((skill, i) =>
					skill.target !== currentExtraSkills[i].target
				)
				if (hasChanges) {
					changed.system.extraSkills = updatedExtraSkills
				}
			}
		}
	}

	/**
	 * Reset skill targets when toggling the customizeSkills option.
	 * When enabling: Reset all skills to 6 (base value for spending expertise points).
	 * When disabling: Reset all skills to class progression defaults for current level.
	 * @param {boolean} newValue - The new customizeSkills value
	 * @param {object} changed - The update object being modified
	 * @private
	 */
	async _resetSkillsForCustomizeToggle(newValue, changed) {
		const classItem = this.getClassItem()
		if (!classItem) return

		const progression = classItem.system
		const level = this.system.level || 1

		changed.system = changed.system || {}

		if (newValue) {
			// Enabling customize skills: Reset all skills to 6
			changed.system.skills = changed.system.skills || {}
			changed.system.skills.listen = 6
			changed.system.skills.search = 6
			changed.system.skills.survival = 6

			// Reset extra skills to 6
			const currentExtraSkills = this.system.extraSkills || []
			if (currentExtraSkills.length > 0) {
				changed.system.extraSkills = currentExtraSkills.map(skill => ({
					...skill,
					target: 6
				}))
			}
		} else {
			// Disabling customize skills: Reset to class progression defaults (or 6 if no progression)
			changed.system.skills = changed.system.skills || {}

			// Reset base skills to progression values or default 6
			const baseSkills = ['listen', 'search', 'survival']
			for (const skill of baseSkills) {
				const progressionValue = progression.skillProgressions?.[skill]?.[level - 1]
				changed.system.skills[skill] = progressionValue !== undefined ? progressionValue : 6
			}

			// Reset extra skills to progression values or default 6
			const currentExtraSkills = this.system.extraSkills || []
			if (currentExtraSkills.length > 0) {
				changed.system.extraSkills = currentExtraSkills.map(skill => {
					const progressionTarget = progression.skillProgressions?.[skill.id]?.[level - 1]
					return {
						...skill,
						target: progressionTarget !== undefined ? progressionTarget : 6
					}
				})
			}
		}
	}

	/**
	 * Refresh x/level runes when leveling up.
	 * @param {object} changed - The update object being modified
	 * @private
	 */
	_refreshLevelRunes(changed) {
		if (!this.system.fairyMagic?.enabled) return
		const runeUsage = this.system.runeUsage || {}
		const resetUsage = {}
		let anyReset = false

		for (const [runeId, data] of Object.entries(runeUsage)) {
			const rune = this.items.get(runeId)
			if (!rune || rune.type !== 'Rune') continue
			const magnitude = rune.system.magnitude || 'lesser'
			const usage = getRuneUsage(magnitude, this.system.level)
			if (usage.frequencyType === 'level' && data.used > 0) {
				resetUsage[runeId] = { used: 0, max: data.max }
				anyReset = true
			}
		}

		if (anyReset) {
			changed.system = changed.system || {}
			changed.system.runeUsage = foundry.utils.mergeObject(
				foundry.utils.deepClone(runeUsage), resetUsage
			)
		}
	}

	/**
	 * Perform a rest, healing HP, resetting trait uses, and clearing spell slots.
	 * @param {'overnight'|'fullDay'} type - Rest type
	 * @returns {object} Summary of what was restored
	 */
	async rest(type) {
		const system = this.system
		const updateData = {}

		// Reset trait usage - null out each key
		const traitUsage = system.traitUsage || {}
		for (const key of Object.keys(traitUsage)) {
			updateData[`system.traitUsage.-=${key}`] = null
		}

		// Reset knack usage - null out each key
		const knackUsage = system.knackUsage || {}
		for (const key of Object.keys(knackUsage)) {
			updateData[`system.knackUsage.-=${key}`] = null
		}

		// Reset daily rune usage (only runes with resetsOnRest)
		if (system.fairyMagic?.enabled) {
			const runeUsage = system.runeUsage || {}
			const level = system.level
			for (const [runeId, data] of Object.entries(runeUsage)) {
				const rune = this.items.get(runeId)
				if (!rune || rune.type !== 'Rune') continue
				const magnitude = rune.system.magnitude || 'lesser'
				const isDaily = (magnitude === 'lesser') ||
					(magnitude === 'greater' && level >= 10)
				if (isDaily && data.used > 0) {
					updateData[`system.runeUsage.-=${runeId}`] = null
				}
			}
		}

		// Heal HP
		let hpHealed = 0
		let healRoll = null
		if (type === 'overnight') {
			hpHealed = 1
		} else {
			healRoll = await new Roll('1d3').evaluate()
			hpHealed = healRoll.total
		}
		if (system.hp.value < system.hp.max) {
			updateData['system.hp.value'] = Math.min(system.hp.max, system.hp.value + hpHealed)
		}

		await this.update(updateData)

		// Remove "until rest" effects
		const restEffects = this.items.filter(i =>
			i.type === 'Effect' && i.system.duration === 'untilRest'
		)
		if (restEffects.length) {
			await this.deleteEmbeddedDocuments('Item', restEffects.map(e => e.id))
		}

		// Build and send chat message
		const restLabel = type === 'overnight'
			? game.i18n.localize('DOLMEN.Rest.Overnight')
			: game.i18n.localize('DOLMEN.Rest.FullDay')
		let hpLine
		if (healRoll) {
			const anchor = await healRoll.toAnchor({ classes: ['rest-inline-roll', 'inline-dsn-hidden'] })
			hpLine = `${anchor.outerHTML} ${game.i18n.format('DOLMEN.Rest.HPRestored', { hp: '' })}`
		} else {
			hpLine = game.i18n.format('DOLMEN.Rest.HPRestored', { hp: 1 })
		}

		let details = `<li>${hpLine}</li>`
		details += `<li>${game.i18n.localize('DOLMEN.Rest.TraitsReset')}</li>`

		const hasSpells = system.arcaneMagic?.enabled || system.holyMagic?.enabled
		if (hasSpells) {
			details += `<li>${game.i18n.localize('DOLMEN.Rest.SpellsReminder')}</li>`
		}

		const content = `
			<div class="dolmen rest-card">
				<div class="rest-header">
					<i class="fa-duotone fa-bed-front"></i>
					<h3>${restLabel}</h3>
				</div>
				<ul class="rest-details">${details}</ul>
			</div>`

		await createChatMessage({
			speaker: ChatMessage.getSpeaker({ actor: this }),
			content,
			rolls: healRoll ? [healRoll] : [],
			sound: healRoll ? CONFIG.sounds.dice : undefined,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER
		})
	}

	/**
	 * Check if item size is compatible with actor size.
	 * @param {Item} item - The item to check
	 * @returns {boolean} True if compatible
	 */
	isItemSizeCompatible(item) {
		if (!['Armor', 'Weapon'].includes(item.type)) return true

		const actorSize = this.system.size
		const itemSize = item.type === 'Armor' ? item.system.fit : item.system.size

		// Small actors can only use small items
		if (actorSize === 'small') return itemSize === 'small'
		// Medium actors can use small or medium items
		if (actorSize === 'medium') return ['small', 'medium'].includes(itemSize)
		// Large actors can use any size
		return true
	}

	/**
	 * Warn if an item is size-incompatible when equipped.
	 * @param {Item} item - The item being equipped
	 */
	warnIfIncompatibleSize(item) {
		if (!this.isItemSizeCompatible(item)) {
			const itemSize = item.type === 'Armor' ? item.system.fit : item.system.size
			ui.notifications.warn(game.i18n.format('DOLMEN.Traits.SizeIncompatible', {
				itemName: item.name,
				itemSize: game.i18n.localize(`DOLMEN.Item.Size.${itemSize}`),
				actorSize: game.i18n.localize(`DOLMEN.Item.Size.${this.system.size}`)
			}))
		}
	}

	/**
	 * Get the embedded Kindred item for this actor.
	 * @returns {Item|null} The Kindred item, or null if not found
	 */
	getKindredItem() {
		return this.items.find(i => i.type === 'Kindred') || null
	}

	/**
	 * Get the embedded Class item for this actor.
	 * @returns {Item|null} The Class item, or null if not found
	 */
	getClassItem() {
		return this.items.find(i => i.type === 'Class') || null
	}

	/**
	 * Set the actor's kindred by creating/replacing the embedded Kindred item.
	 * @param {string} kindredId - The kindred ID to set (e.g., "grimalkin", "human")
	 * @param {object} [options]
	 * @param {boolean} [options.autoRoll] - False to never roll the kindred's details, whatever the Auto Roll setting
	 * @returns {Promise<void>}
	 */
	async setKindred(kindredId, { autoRoll = true } = {}) {
		if (!kindredId) return

		const existing = this.getKindredItem()

		// Find the kindred: system compendium > "New Player Options" packs > world items
		let kindredDoc = null
		const pack = game.packs.get('dolmenwood.kindreds')
		if (pack) {
			const index = await pack.getIndex({ fields: ['system.kindredId'] })
			const entry = index.find(e => e.system?.kindredId === kindredId)
			if (entry) kindredDoc = await pack.getDocument(entry._id)
		}
		if (!kindredDoc) {
			for (const p of game.packs.filter(p => p.metadata.label === 'New Player Options' && p.metadata.type === 'Item')) {
				const index = await p.getIndex({ fields: ['system.kindredId'] })
				const entry = index.find(e => e.type === 'Kindred' && e.system?.kindredId === kindredId)
				if (entry) {
					kindredDoc = await p.getDocument(entry._id)
					break
				}
			}
		}
		if (!kindredDoc) {
			kindredDoc = game.items.find(i => i.type === 'Kindred' && i.system?.kindredId === kindredId)
		}
		if (!kindredDoc) {
			ui.notifications.warn(game.i18n.format('DOLMEN.Notifications.KindredNotFound', { id: kindredId }))
			return
		}

		// Check if current class is a kindred-class and incompatible with new kindred
		const currentClass = this.getClassItem()
		if (currentClass && currentClass.system.requiredKindred) {
			if (currentClass.system.requiredKindred !== kindredId) {
				// Incompatible - change class to Fighter
				await this.setClass('fighter')
				ui.notifications.warn(game.i18n.format('DOLMEN.KindredClassIncompatible', {
					newKindred: game.i18n.localize(`DOLMEN.Kindreds.${kindredId}`),
					className: game.i18n.localize(`DOLMEN.Classes.${currentClass.system.classId}`)
				}))
			}
		}

		// Create new item FIRST, then delete old one
		// This prevents the sheet from showing null during the transition
		await this.createEmbeddedDocuments('Item', [kindredDoc.toObject()])

		if (existing) {
			await existing.delete()
		}

		// Update languages based on new kindred
		const newLanguages = kindredDoc.system.languages || ['woldish']
		await this.update({ 'system.languages': newLanguages })

		// with Auto Roll Abilities and Details on, roll the new kindred's details and send them to chat
		if (autoRoll && game.settings.get('dolmenwood', 'autoRollCharacter')) await this.rollCharacteristics()
	}

	/**
	 * Set the actor's class by creating/replacing the embedded Class item.
	 * If the class requires a specific kindred (kindred-class), enforce it.
	 * Automatically adds class-specific skills to the character.
	 * @param {string} classId - The class ID to set (e.g., "fighter", "elf")
	 * @param {object} [options]
	 * @param {boolean} [options.autoRoll] - Passed to setKindred when the class sets the kindred
	 * @returns {Promise<void>}
	 */
	async setClass(classId, { autoRoll = true } = {}) {
		if (!classId) return

		const existing = this.getClassItem()

		// Find the class: system compendium > "New Player Options" packs > world items
		let classDoc = null
		const pack = game.packs.get('dolmenwood.classes')
		if (pack) {
			const index = await pack.getIndex({ fields: ['system.classId'] })
			const entry = index.find(e => e.system?.classId === classId)
			if (entry) classDoc = await pack.getDocument(entry._id)
		}
		if (!classDoc) {
			for (const p of game.packs.filter(p => p.metadata.label === 'New Player Options' && p.metadata.type === 'Item')) {
				const index = await p.getIndex({ fields: ['system.classId'] })
				const entry = index.find(e => e.type === 'Class' && e.system?.classId === classId)
				if (entry) {
					classDoc = await p.getDocument(entry._id)
					break
				}
			}
		}
		if (!classDoc) {
			classDoc = game.items.find(i => i.type === 'Class' && i.system?.classId === classId)
		}
		if (!classDoc) {
			ui.notifications.warn(game.i18n.format('DOLMEN.Notifications.ClassNotFound', { id: classId }))
			return
		}

		// Create new item FIRST, then delete old one
		// This prevents the sheet from showing null during the transition
		await this.createEmbeddedDocuments('Item', [classDoc.toObject()])

		if (existing) {
			await existing.delete()
		}

		// If this class requires a specific kindred (kindred-class), enforce it
		if (classDoc.system.requiredKindred) {
			await this.setKindred(classDoc.system.requiredKindred, { autoRoll })
		}

		// Reset skills to match new class progression
		await this._resetSkillsForClassChange(classDoc)
	}

	/**
	 * Reset skill targets when changing class.
	 * When customizeSkills is disabled: Reset all skills to class progression defaults (or 6 if no progression).
	 * When customizeSkills is enabled: Reset all skills to 6 (base value for spending expertise points).
	 * @param {Item} classDoc - The new class item document
	 * @private
	 */
	async _resetSkillsForClassChange(classDoc) {
		const progression = classDoc.system
		const level = this.system.level || 1
		const updateData = { 'system.skills': {}, 'system.extraSkills': [] }

		// Reset base skills (listen, search, survival)
		const baseSkills = ['listen', 'search', 'survival']
		for (const skill of baseSkills) {
			if (this.system.customizeSkills) {
				// Customize mode: always reset to 6
				updateData['system.skills'][skill] = 6
			} else {
				// Use progression value or default to 6
				const progressionValue = progression.skillProgressions?.[skill]?.[level - 1]
				updateData['system.skills'][skill] = progressionValue !== undefined ? progressionValue : 6
			}
		}

		// Reset extra skills to match new class
		const newClassSkills = progression.classSkills || []
		const finalSkills = []
		for (const skillId of newClassSkills) {
			if (this.system.customizeSkills) {
				// Customize mode: always reset to 6
				finalSkills.push({ id: skillId, target: 6 })
			} else {
				// Use progression value or default to 6
				const progressionTarget = progression.skillProgressions?.[skillId]?.[level - 1]
				finalSkills.push({
					id: skillId,
					target: progressionTarget !== undefined ? progressionTarget : 6
				})
			}
		}

		const maxSkills = CONFIG.DOLMENWOOD.maxExtraSkills || 6
		updateData['system.extraSkills'] = finalSkills.slice(0, maxSkills)

		// Apply attack bonus from progression table
		if (progression.attackProgression?.[level - 1] !== undefined) {
			updateData['system.attack'] = progression.attackProgression[level - 1]
		}

		// Apply saving throws from progression tables
		if (progression.saveProgressions) {
			for (const save of ['doom', 'ray', 'hold', 'blast', 'spell']) {
				if (progression.saveProgressions[save]?.[level - 1] !== undefined) {
					updateData[`system.saves.${save}`] = progression.saveProgressions[save][level - 1]
				}
			}
		}

		await this.update(updateData)
	}

	/**
	 * Roll all character characteristics when kindred is set.
	 * Rolls age, lifespan, height, weight, birthday, background, and appearance traits.
	 * Sends results to chat and updates actor.
	 * @returns {Promise<object|null>} The rolled values, or null without a kindred
	 */
	async rollCharacteristics() {
		const kindredItem = this.getKindredItem()
		if (!kindredItem) return null

		const kindredName = kindredItem.name
		const results = {}
		const allRolls = []

		// Roll age
		const ageFormula = kindredItem.system.ageFormula
		if (ageFormula) {
			const ageRoll = await new Roll(ageFormula).evaluate()
			allRolls.push(ageRoll)
			results.age = ageRoll.total
		}

		// Roll lifespan
		const lifespanFormula = kindredItem.system.lifespanFormula
		if (lifespanFormula && lifespanFormula !== '0') {
			const lifespanRoll = await new Roll(lifespanFormula).evaluate()
			allRolls.push(lifespanRoll)
			results.lifespan = lifespanRoll.total
		} else {
			results.lifespan = 0 // Immortal
		}

		// Roll height (in inches)
		const heightFormula = kindredItem.system.heightFormula
		if (heightFormula) {
			const heightRoll = await new Roll(heightFormula).evaluate()
			allRolls.push(heightRoll)
			const totalInches = heightRoll.total
			const feet = Math.floor(totalInches / 12)
			const inches = totalInches % 12
			results.heightInches = totalInches
			results.heightFeet = `${feet}'${inches}"`
			results.heightCm = Math.round(totalInches * 2.54)
		}

		// Roll weight
		const weightFormula = kindredItem.system.weightFormula
		if (weightFormula) {
			const weightRoll = await new Roll(weightFormula).evaluate()
			allRolls.push(weightRoll)
			results.weightLbs = weightRoll.total
			results.weightKg = Math.round(weightRoll.total * 0.453592)
		}

		// Roll birthday
		const months = Object.keys(CONFIG.DOLMENWOOD.months)
		const monthRoll = await new Roll('1d12').evaluate()
		allRolls.push(monthRoll)
		const monthIndex = monthRoll.total - 1
		results.birthMonth = months[monthIndex]

		const monthData = CONFIG.DOLMENWOOD.months[results.birthMonth]
		const dayRoll = await new Roll(`1d${monthData.days}`).evaluate()
		allRolls.push(dayRoll)
		results.birthDay = dayRoll.total

		// Roll background and appearance traits from RollTables
		const hasFur = kindredItem.system.hasFur
		const bodyField = hasFur ? 'Fur' : 'Body'
		results.background = await drawFromTableSilent(kindredTableNames(kindredItem, 'Backgrounds')) || ''
		results.head = await drawFromTableSilent(kindredTableNames(kindredItem, 'Head')) || ''
		results.face = await drawFromTableSilent(kindredTableNames(kindredItem, 'Face')) || ''
		results.body = await drawFromTableSilent(kindredTableNames(kindredItem, bodyField)) || ''
		results.demeanour = await drawFromTableSilent(kindredTableNames(kindredItem, 'Demeanour')) || ''
		results.dress = await drawFromTableSilent(kindredTableNames(kindredItem, 'Dress')) || ''
		results.speech = await drawFromTableSilent(kindredTableNames(kindredItem, 'Speech')) || ''
		results.beliefs = await drawFromTableSilent(kindredTableNames(kindredItem, 'Beliefs')) || ''
		results.desires = await drawFromTableSilent(kindredTableNames(kindredItem, 'Desires')) || ''

		// Update actor with rolled values
		await this.update({
			'system.physical.age': results.age || 0,
			'system.physical.lifespan': results.lifespan || 0,
			'system.physical.heightFeet': results.heightFeet || "0'0\"",
			'system.physical.heightCm': results.heightCm || 0,
			'system.physical.weightLbs': results.weightLbs || 0,
			'system.physical.weightKg': results.weightKg || 0,
			'system.birthMonth': results.birthMonth || '',
			'system.birthDay': results.birthDay || 0,
			'system.background.profession': results.background || '',
			'system.details.head': results.head || '',
			'system.details.face': results.face || '',
			'system.details.body': results.body || '',
			'system.details.demeanour': results.demeanour || '',
			'system.details.dress': results.dress || '',
			'system.details.speech': results.speech || '',
			'system.details.beliefs': results.beliefs || '',
			'system.details.desires': results.desires || ''
		})

		// Send results to chat
		await this._sendCharacteristicsToChat(kindredName, results, hasFur, allRolls)
		return results
	}

	/** The old name of rollCharacteristics, which published macros call. */
	_rollCharacteristics() {
		return this.rollCharacteristics()
	}

	/**
	 * Send character characteristics to chat.
	 * @param {string} kindredName - Name of the kindred
	 * @param {object} results - Rolled characteristics
	 * @private
	 */
	async _sendCharacteristicsToChat(kindredName, results, hasFur, allRolls = []) {
		const loc = (key) => game.i18n.localize(key)
		const fmt = (key, data) => game.i18n.format(key, data)
		const monthName = loc(`DOLMEN.Months.${results.birthMonth}`)
		const lifespanText = results.lifespan === 0
			? loc('DOLMEN.Immortal')
			: fmt('DOLMEN.KindredDetails.ValueYears', { value: results.lifespan })
		const ageText = fmt('DOLMEN.KindredDetails.ValueYears', { value: results.age })
		const heightText = fmt('DOLMEN.KindredDetails.HeightFormat', { feet: results.heightFeet, cm: results.heightCm })
		const weightText = fmt('DOLMEN.KindredDetails.WeightFormat', { lbs: results.weightLbs, kg: results.weightKg })

		const content = `
			<div class="dolmen-roll-card">
				<div class="card-content">
					<p><strong>${fmt('DOLMEN.RolledKindredDetails', { kindred: kindredName })}:</strong></p>
					<div class="characteristic-group">
						<h4>${loc('DOLMEN.Kindred.PhysicalCharacteristics')}</h4>
						<p><strong>${loc('DOLMEN.KindredDetails.CurrentAge')}:</strong> ${ageText}</p>
						<p><strong>${loc('DOLMEN.KindredDetails.Lifespan')}:</strong> ${lifespanText}</p>
						<p><strong>${loc('DOLMEN.KindredDetails.Height')}:</strong> ${heightText}</p>
						<p><strong>${loc('DOLMEN.KindredDetails.Weight')}:</strong> ${weightText}</p>
						<p><strong>${loc('DOLMEN.Birthday')}:</strong> ${monthName} ${results.birthDay}</p>
					</div>
					<div class="characteristic-group">
						<h4>${loc('DOLMEN.Background')}</h4>
						<p>${results.background}</p>
					</div>
					<div class="characteristic-group">
						<h4>${loc('DOLMEN.ExtraDetails.Appearance')}</h4>
						<p><strong>${loc('DOLMEN.ExtraDetails.Head')}:</strong> ${results.head}</p>
						<p><strong>${loc('DOLMEN.ExtraDetails.Face')}:</strong> ${results.face}</p>
						<p><strong>${loc(hasFur ? 'DOLMEN.ExtraDetails.Fur' : 'DOLMEN.ExtraDetails.Body')}:</strong> ${results.body}</p>
						<p><strong>${loc('DOLMEN.ExtraDetails.Dress')}:</strong> ${results.dress}</p>
					</div>
					<div class="characteristic-group">
						<h4>${loc('DOLMEN.ExtraDetails.Mannerisms')}</h4>
						<p><strong>${loc('DOLMEN.ExtraDetails.Demeanour')}:</strong> ${results.demeanour}</p>
						<p><strong>${loc('DOLMEN.ExtraDetails.Speech')}:</strong> ${results.speech}</p>
						<p><strong>${loc('DOLMEN.ExtraDetails.Beliefs')}:</strong> ${results.beliefs}</p>
						<p><strong>${loc('DOLMEN.ExtraDetails.Desires')}:</strong> ${results.desires}</p>
					</div>
				</div>
			</div>
		`

		await createChatMessage({
			speaker: ChatMessage.getSpeaker({ actor: this }),
			content,
			rolls: allRolls,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER
		})
	}

}
export default DolmenActor