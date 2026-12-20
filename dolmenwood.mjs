/* global CONFIG, game, Hooks, foundry, Handlebars, ui, Roll, Actor */

import DOLMENWOOD from './module/config.js'
import DolmenSheet from './module/dolmen-sheet.js'
import DolmenCreatureSheet from './module/dolmen-creature-sheet.js'
import DolmenHorseSheet from './module/dolmen-horse-sheet.js'
import DolmenVehicleSheet from './module/dolmen-vehicle-sheet.js'
import DolmenPartySheet from './module/dolmen-party-sheet.js'
import { registerPartyGuard } from './module/party/party-guard.js'
import { registerPartyTour } from './module/party/party-tour.js'
import { recordDefeatedCreature, partyMigration, registerActivePartyKeeper, registerPartySheetRefresh } from './module/party/party.js'
import { handlePartySocket } from './module/party/party-transfer.js'
import DolmenItemSheet from './module/dolmen-item-sheet.js'
import DolmenKindredSheet from './module/dolmen-kindred-sheet.js'
import DolmenClassSheet from './module/dolmen-class-sheet.js'
import DolmenActor from './module/dolmen-actor.js'
import DolmenItem from './module/dolmen-item.js'
import { AdventurerDataModel, CreatureDataModel, HorseDataModel, VehicleDataModel, PartyDataModel, GenericItemDataModel, ContainerDataModel, TreasureDataModel, WeaponDataModel, SpellDataModel, HolySpellDataModel, ArmorDataModel, ForagedDataModel, ConsumableDataModel, GlamourDataModel, RuneDataModel, KindredDataModel, ClassDataModel, EffectDataModel } from './module/data-models.mjs'
import { setupDamageContextMenu, autoApplyDamage, handleDamageSocket } from './module/chat-damage.js'
import { createSaveLinkEnricher, createChanceLinkEnricher, openInlineSaveModifierPanel, rollChance, rollSaveForControlled } from './module/chat-save.js'
import { createAbilityLinkEnricher, createSkillLinkEnricher, onInlineCheckClick } from './module/chat-checks.js'
import WelcomeDialog from './module/welcome-dialog.js'
import { initCalendarWidget, toggleWidget, handleCalendarSocket } from './module/calendar/calendar-widget.js'
import { worldTimeToCalendar, calendarToWorldTime, dateKeyToEpochDay, getSeason, getDaylightHours, getDayName, getHoliday, getMoonForDay } from './module/calendar/calendar-time.js'
import { findRollTable, drawFromTable, drawFromTableSilent } from './module/utils/roll-tables.js'
import { rollReaction, rollSurprise, rollMoraleCheck, rollEncounterDistance } from './module/combat/combat-rolls.js'
import { getReactionCategory } from './module/combat/combat-data.js'
import { DolmenwoodCalendar, buildCalendarConfig } from './module/calendar/calendar-data.js'
import { getFaSymbol, getRuneUsage } from './module/sheet/data-context.js'
import { registerCombatSystem, registerCombatSettings } from './module/combat/combat.js'
import { initDungeonTracker, toggleDungeonTracker, onLightSourcesChanged, onTrackerPausedChanged, onTurnCounterChanged, onRestBaselineChanged, onTokenLightsChanged, handleLightSocket } from './module/dungeon-tracker/dungeon-tracker.js'
import { initPartyViewer, togglePartyViewer, onActivePartyChanged } from './module/party-viewer/party-viewer.js'
import { registerItemSpellsTour } from './module/item-spells-tour.js'
import { openCreatureImportDialog, importCreatureStatblock } from './module/creature-importer.js'
import { runMigrations, fillCreatureTreasure } from './module/migrations.js'
import { rollCreatureTreasure, rollTreasure, registerTreasureLinks } from './module/sheet/treasure.js'
import { executeMacroAttack } from './module/attack-macros.js'
import { rollTravelProcedure, openTravelProcedureDialog } from './module/travel/travel-procedure.js'
import { registerJournalArt } from './module/journal-art.js'
import DolmenEffectSheet from './module/dolmen-effect-sheet.js'
import { EFFECT_FIELDS } from './module/effect-fields.js'
import { registerClassDataSetting, migrateClassData } from './module/class-data-migration.js'
import { registerItemPilesIntegration } from './module/item-piles.js'
import { registerEditorLinkMenu } from './module/editor-links.js'

const { Actors, Items } = foundry.documents.collections

let themePreview = null
let lastRuneRefreshDay = null

function isFoundryDark() {
	return document.documentElement.classList.contains('theme-dark')
		|| document.body?.classList.contains('theme-dark')
}

let activeTheme = 'auto'

function applyTheme(theme) {
	activeTheme = theme
	const resolved = theme === 'auto'
		? (isFoundryDark() ? 'coldironaxe' : 'silverdagger')
		: theme
	document.documentElement.setAttribute('data-dolmen-theme', resolved)
}

function applyUiTheme(enabled) {
	document.documentElement.toggleAttribute('data-dolmen-ui', enabled)
}

/**
 * Read a JSON value from this browser's storage, or undefined.
 * @param {string} key - The storage key
 * @returns {*}
 */
function readStored(key) {
	try {
		const raw = localStorage.getItem(key)
		return raw === null ? undefined : JSON.parse(raw)
	} catch {
		return undefined
	}
}

/**
 * The value a theme setting had when it was stored per browser (before 2.1.6), or undefined.
 * @param {string} key - The setting key
 * @returns {*}
 */
function legacyThemeSetting(key) {
	return readStored(`dolmenwood.${key}`)
}

// The player's themes, kept in this browser so the next load can apply them before the player's
// settings arrive (they load after init)
const THEME_CACHE = 'dolmenwood.themeCache'

/**
 * The themes this client shows: the GM's forced themes when "Force theme for all players" is on,
 * otherwise this player's own choice.
 * @returns {{ colorTheme: string, uiTheme: boolean }}
 */
function effectiveThemes() {
	const forced = game.settings.get('dolmenwood', 'forceTheme')
	return {
		colorTheme: game.settings.get('dolmenwood', forced ? 'forcedColorTheme' : 'colorTheme'),
		uiTheme: game.settings.get('dolmenwood', forced ? 'forcedUiTheme' : 'uiTheme')
	}
}

/**
 * Apply the effective themes and cache them for the next load.
 */
function refreshThemes() {
	const { colorTheme, uiTheme } = effectiveThemes()
	if (themePreview === null) applyTheme(colorTheme)
	applyUiTheme(uiTheme)
	cacheThemes()
}

/**
 * While themes are forced, the GM's own theme choice is the one every player sees.
 * @param {string} [userId] - The user who changed the setting
 */
async function syncForcedThemes(userId) {
	if (!game.user.isGM || (userId && userId !== game.userId)) return
	if (!game.settings.get('dolmenwood', 'forceTheme')) return
	await game.settings.set('dolmenwood', 'forcedColorTheme', game.settings.get('dolmenwood', 'colorTheme'))
	await game.settings.set('dolmenwood', 'forcedUiTheme', game.settings.get('dolmenwood', 'uiTheme'))
}

function cacheThemes() {
	try {
		localStorage.setItem(THEME_CACHE, JSON.stringify(effectiveThemes()))
	} catch {
		// storage unavailable: the themes still apply on ready
	}
}

/**
 * Theme settings are per player since 2.1.6. Carry this browser's old choice over to the player's
 * setting once, unless the player has already picked one.
 */
async function migrateThemeSettings() {
	for (const key of ['colorTheme', 'uiTheme']) {
		const legacy = legacyThemeSetting(key)
		if (legacy === undefined) continue
		const setting = game.settings.settings.get(`dolmenwood.${key}`)
		if (game.settings.get('dolmenwood', key) === setting.default && legacy !== setting.default) {
			await game.settings.set('dolmenwood', key, legacy)
		}
		localStorage.removeItem(`dolmenwood.${key}`)
	}
}

Hooks.on('initializeDynamicTokenRingConfig', ringConfig => {
	const dolmenwoodRing = new foundry.canvas.placeables.tokens.DynamicRingData({
		id: 'dolmenwoodRing',
		label: 'Dolmenwood',
		effects: {
			RING_PULSE: 'TOKEN.RING.EFFECTS.RING_PULSE',
			RING_GRADIENT: 'TOKEN.RING.EFFECTS.RING_GRADIENT',
			BKG_WAVE: 'TOKEN.RING.EFFECTS.BKG_WAVE',
			INVISIBILITY: 'TOKEN.RING.EFFECTS.INVISIBILITY',
			COLOR_OVER_SUBJECT: 'TOKEN.RING.EFFECTS.COLOR_OVER_SUBJECT'
		},
		spritesheet: 'systems/dolmenwood/assets/dynamic-token-ring/dynamic-dolmen-spritesheet.json'
	})
	ringConfig.addConfig('dolmenwoodRing', dolmenwoodRing)
	// the Dolmenwood ring is the default (a world that has picked a ring keeps it)
	const setting = game.settings.settings.get('core.dynamicTokenRing')
	if (setting) {
		setting.default = 'dolmenwoodRing'
		if (setting.type?.initial !== undefined) setting.type.initial = 'dolmenwoodRing'
	}
})

Hooks.once('init', function () {
	CONFIG.DOLMENWOOD = DOLMENWOOD
	CONFIG.DOLMENWOOD.effectFields = EFFECT_FIELDS

	// Expose the Dolmenwood calendar through the core time API
	// (game.time.calendar / game.time.components) for module interoperability
	CONFIG.time.worldCalendarClass = DolmenwoodCalendar
	CONFIG.time.worldCalendarConfig = buildCalendarConfig()
	CONFIG.time.formatters.timestamp = DolmenwoodCalendar.formatTimestamp
	// Public API for macros and modules: use these rather than importing system files by path
	game.dolmenwood = {
		isReady: false, // true once the system's ready work is done, see the dolmenwood.ready hook
		executeMacroAttack,
		// encounter rolls and checks (post to chat)
		rollReaction,
		rollSurprise,
		rollMoraleCheck,
		rollEncounterDistance,
		rollChance,
		/** Roll a save for the controlled tokens: rollSaveForControlled(saveKey, bonus = 0) */
		rollSaveForControlled: (saveKey, bonus = 0) => rollSaveForControlled(saveKey, bonus),
		getReactionCategory,
		// roll tables, by name
		findRollTable,
		drawFromTable,
		drawFromTableSilent,
		// calendar
		worldTimeToCalendar,
		calendarToWorldTime,
		getSeason,
		getDaylightHours,
		getDayName,
		getHoliday,
		getMoonForDay,
		// travel: rollTravelProcedure({ route, chance, noRisk, poorVisibility, darkness, hunter, guide, camp, fire, travelPoints, forcedMarch, impeded })
		rollTravelProcedure,
		openTravelProcedureDialog,
		// creatures
		importCreatureStatblock,
		openCreatureImportDialog,
		/** Roll a creature's treasure list to chat: rollCreatureTreasure(actor, 'hoard' | 'carried') */
		rollCreatureTreasure,
		/** Roll a treasure code or keyword through the modules' resolvers: rollTreasure('C3', { actor, quantity }) → { html } */
		rollTreasure,
		/** Helpers for world data migrations (see module/migrations.js) */
		migrations: {
			/** Fill empty world creatures' treasure from the compendium creature each came from (GM). Returns the count updated. */
			fillCreatureTreasure
		},
		/** @returns {string|null} The active unseason's key, or null */
		getUnseason: () => game.settings.get('dolmenwood', 'activeUnseason') || null,
		/** @returns {{ text: string, effects: string, roll: number }} Today's weather */
		getWeather: () => game.settings.get('dolmenwood', 'currentWeather'),
		// a module's wilderness encounter roll (CONFIG.DOLMENWOOD.wildernessEncounter)
		/** @returns {boolean} Whether a module provides the wilderness encounter roll */
		hasWildernessEncounter: () => !!CONFIG.DOLMENWOOD.wildernessEncounter,
		/** @returns {Promise<number|null>} The current location's X-in-6 chance, or null (none known or no module) */
		getWildernessEncounterChance: async (options = {}) => (await CONFIG.DOLMENWOOD.wildernessEncounter?.chance?.(options)) ?? null,
		/** @returns {Promise<*|null>} Roll and post a wilderness encounter; null without a module's roll */
		rollWildernessEncounter: async (options = {}) => (await CONFIG.DOLMENWOOD.wildernessEncounter?.roll?.(options)) ?? null
	}

	game.settings.register('dolmenwood', 'colorTheme', {
		name: 'DOLMEN.Settings.ColorTheme',
		hint: 'DOLMEN.Settings.ColorThemeHint',
		scope: 'user',
		config: true,
		type: String,
		default: 'auto',
		choices: {
			auto: 'DOLMEN.Settings.ThemeAuto',
			playerbook: 'DOLMEN.Settings.ThemePlayerbook',
			drunealtar: 'DOLMEN.Settings.ThemeDruneAltar',
			wintersdaughter: 'DOLMEN.Settings.ThemeWintersDaughter',
			coldprince: 'DOLMEN.Settings.ThemeColdPrince',
			grimalkin: 'DOLMEN.Settings.ThemeGrimalkin',
			naglord: 'DOLMEN.Settings.ThemeNagLord',
			woodgrue: 'DOLMEN.Settings.ThemeWoodgrue',
			mosslingden: 'DOLMEN.Settings.ThemeMosslingDen',
			bregglehorns: 'DOLMEN.Settings.ThemeBreggleHorns',
			mortalsend: 'DOLMEN.Settings.ThemeMortalsEnd',
			silverdagger: 'DOLMEN.Settings.ThemeSilverDagger',
			coldironaxe: 'DOLMEN.Settings.ThemeColdIronAxe',
			highcontrast: 'DOLMEN.Settings.ThemeHighContrast'
		},
		// user settings reach every client (the GM sees all players' settings), so re-read this
		// player's own value instead of applying the changed one
		onChange: (value, options, userId) => {
			refreshThemes()
			syncForcedThemes(userId)
		}
	})

	game.settings.register('dolmenwood', 'uiTheme', {
		name: 'DOLMEN.Settings.UiTheme',
		hint: 'DOLMEN.Settings.UiThemeHint',
		scope: 'user',
		config: true,
		type: Boolean,
		default: true,
		onChange: (value, options, userId) => {
			refreshThemes()
			syncForcedThemes(userId)
		}
	})

	game.settings.register('dolmenwood', 'forceTheme', {
		name: 'DOLMEN.Settings.ForceTheme',
		hint: 'DOLMEN.Settings.ForceThemeHint',
		scope: 'world',
		config: true,
		restricted: true,
		type: Boolean,
		default: false,
		onChange: async (value, options, userId) => {
			await syncForcedThemes(userId)
			refreshThemes()
		}
	})

	// The GM's themes while forceTheme is on
	game.settings.register('dolmenwood', 'forcedColorTheme', {
		scope: 'world',
		config: false,
		type: String,
		default: 'auto',
		onChange: () => refreshThemes()
	})

	game.settings.register('dolmenwood', 'forcedUiTheme', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true,
		onChange: () => refreshThemes()
	})

	game.settings.register('dolmenwood', 'showCalendar', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true,
		onChange: toggleWidget
	})

	game.settings.register('dolmenwood', 'showDungeonTracker', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true,
		onChange: toggleDungeonTracker
	})

	game.settings.register('dolmenwood', 'showPartyViewer', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: false,
		onChange: togglePartyViewer
	})

	game.settings.register('dolmenwood', 'partyMembers', {
		scope: 'world',
		config: false,
		type: Array,
		// read only by the Party sheet migration (module/party/party.js) - the party viewer now reads Party actors
		default: []
	})

	// The Party actor the viewer, Add Party and travel use when the world has several (see module/party/party.js)
	game.settings.register('dolmenwood', 'activeParty', {
		scope: 'world',
		config: false,
		type: String,
		default: '',
		onChange: onActivePartyChanged
	})

	game.settings.register('dolmenwood', 'defeatedCreatures', {
		scope: 'world',
		config: false,
		type: Array,
		default: []
	})

	game.settings.register('dolmenwood', 'encounterChance', {
		scope: 'world',
		config: false,
		type: Number,
		default: 1
	})

	game.settings.register('dolmenwood', 'encounterDie', {
		scope: 'world',
		config: false,
		type: Number,
		default: 6
	})

	game.settings.register('dolmenwood', 'encounterInterval', {
		scope: 'world',
		config: false,
		type: Number,
		default: 2
	})

	game.settings.register('dolmenwood', 'restInterval', {
		scope: 'world',
		config: false,
		type: Number,
		default: 6
	})

	game.settings.register('dolmenwood', 'encounterTable', {
		scope: 'world',
		config: false,
		type: String,
		default: ''
	})

	game.settings.register('dolmenwood', 'encounterTablePrefix', {
		name: 'DOLMEN.DungeonTracker.EncounterTablePrefix',
		hint: 'DOLMEN.DungeonTracker.EncounterTablePrefixHint',
		scope: 'world',
		config: true,
		type: String,
		default: ''
	})

	game.settings.register('dolmenwood', 'tokenLights', {
		name: 'DOLMEN.DungeonTracker.TokenLights',
		hint: 'DOLMEN.DungeonTracker.TokenLightsHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true,
		onChange: onTokenLightsChanged
	})

	game.settings.register('dolmenwood', 'playerLights', {
		name: 'DOLMEN.DungeonTracker.PlayerLights',
		hint: 'DOLMEN.DungeonTracker.PlayerLightsHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false
	})

	const lightAnimations = { '': 'DOLMEN.DungeonTracker.LightAnimationNone' }
	for (const [key, { label }] of Object.entries(CONFIG.Canvas.lightAnimations)) lightAnimations[key] = label
	for (const [type, color] of [['torch', '#ff8800'], ['lantern', '#ffb84d']]) {
		const label = type[0].toUpperCase() + type.slice(1)
		game.settings.register('dolmenwood', `${type}Color`, {
			name: `DOLMEN.DungeonTracker.${label}Color`,
			hint: `DOLMEN.DungeonTracker.${label}ColorHint`,
			scope: 'world',
			config: true,
			type: new foundry.data.fields.ColorField({ initial: color }),
			onChange: onTokenLightsChanged
		})
		game.settings.register('dolmenwood', `${type}Animation`, {
			name: `DOLMEN.DungeonTracker.${label}Animation`,
			scope: 'world',
			config: true,
			type: String,
			default: 'torch',
			choices: lightAnimations,
			onChange: onTokenLightsChanged
		})
	}

	game.settings.register('dolmenwood', 'encounterAutoRoll', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'encounterPublicRoll', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'tableAutoRoll', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'tablePublicRoll', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true
	})

	// Register combat system (group initiative, tracker, declarations)
	registerCombatSystem()

	// Register custom text enrichers for save, ability, skill and chance links
	CONFIG.TextEditor.enrichers.push({
		pattern: /\[([^\]]+)\]\(save:(\w+)\)/g,
		enricher: createSaveLinkEnricher
	})
	CONFIG.TextEditor.enrichers.push({
		pattern: /\[([^\]]+)\]\(ability:(\w+)\)/g,
		enricher: createAbilityLinkEnricher
	})
	CONFIG.TextEditor.enrichers.push({
		pattern: /\[([^\]]+)\]\(skill:(\w+)\)/g,
		enricher: createSkillLinkEnricher
	})
	CONFIG.TextEditor.enrichers.push({
		pattern: /\[([^\]]+)\]\(chance:(\d+)(?:\/(\d+))?\)/g,
		enricher: createChanceLinkEnricher
	})
	registerTreasureLinks()
	registerEditorLinkMenu()

	// Register Handlebars helpers
	Handlebars.registerHelper('add', (a, b) => (a || 0) + (b || 0))
	Handlebars.registerHelper('mul', (a, b) => (a || 0) * (b || 1))
	Handlebars.registerHelper('stackWeight', (weight, qty, stackSize) => {
		const w = weight || 0
		const q = qty || 1
		const s = stackSize || 1
		return s > 1 ? w * Math.ceil(q / s) : w * q
	})
	Handlebars.registerHelper('join', (array, separator) => {
		if (!array || !Array.isArray(array)) return ''
		return array.join(separator || ', ')
	})

	// Register Handlebars partials. Not awaited: Foundry doesn't wait for init, so anything after an
	// await here could run after Foundry has set up sheets, and the sheets would never register.
	foundry.applications.handlebars.loadTemplates([
		'systems/dolmenwood/templates/shared/item-group.html',
		'systems/dolmenwood/templates/shared/container-list.html',
		'systems/dolmenwood/templates/shared/coins-grid.html'
	])

	CONFIG.Actor.documentClass = DolmenActor
	CONFIG.Item.documentClass = DolmenItem

	// Register Actor data models
	CONFIG.Actor.dataModels = {
		Adventurer: AdventurerDataModel,
		Creature: CreatureDataModel,
		Horse: HorseDataModel,
		Vehicle: VehicleDataModel,
		Party: PartyDataModel
	}
	CONFIG.Item.dataModels = {
		Item: GenericItemDataModel,
		Treasure: TreasureDataModel,
		Weapon: WeaponDataModel,
		Armor: ArmorDataModel,
		Foraged: ForagedDataModel,
		Consumable: ConsumableDataModel,
		Container: ContainerDataModel,
		Spell: SpellDataModel,
		HolySpell: HolySpellDataModel,
		Glamour: GlamourDataModel,
		Rune: RuneDataModel,
		Kindred: KindredDataModel,
		Class: ClassDataModel,
		Effect: EffectDataModel
	}

	game.settings.register('dolmenwood', 'encumbranceMethod', {
		name: 'DOLMEN.Encumbrance.Method',
		hint: 'DOLMEN.Encumbrance.MethodHint',
		scope: 'world',
		config: true,
		type: String,
		default: 'weight',
		choices: {
			weight: 'DOLMEN.Encumbrance.weight',
			treasure: 'DOLMEN.Encumbrance.treasure',
			slots: 'DOLMEN.Encumbrance.slots',
			disabled: 'DOLMEN.Encumbrance.disabled'
		},
		onChange: () => {
			ui.items?.render()
			Object.values(ui.windows).forEach(app => {
				if (app.collection?.documentName === 'Item') app.render()
			})
			foundry.applications.instances?.forEach(app => {
				if (app.collection?.documentName === 'Item') app.render()
			})
			// Recompute derived data and re-render open actor sheets
			const affectedTypes = ['Adventurer', 'Horse', 'Vehicle']
			game.actors.filter(a => affectedTypes.includes(a.type)).forEach(a => a.prepareData())
			Object.values(ui.windows).forEach(app => {
				if (affectedTypes.includes(app.document?.type)) app.render()
			})
			foundry.applications.instances?.forEach(app => {
				if (affectedTypes.includes(app.document?.type)) app.render()
			})
		}
	})

	game.settings.register('dolmenwood', 'significantLoad', {
		name: 'DOLMEN.Encumbrance.SignificantLoad',
		hint: 'DOLMEN.Encumbrance.SignificantLoadHint',
		scope: 'world',
		config: true,
		type: Number,
		default: 50,
		range: {
			min: 0,
			max: 100,
			step: 1
		}
	})

	game.settings.register('dolmenwood', 'coinsPerSlot', {
		name: 'DOLMEN.Encumbrance.CoinsPerSlot',
		hint: 'DOLMEN.Encumbrance.CoinsPerSlotHint',
		scope: 'world',
		config: true,
		type: Number,
		default: 100,
		range: {
			min: 1,
			max: 1000,
			step: 1
		}
	})

	game.settings.register('dolmenwood', 'customSkills', {
		name: 'DOLMEN.Settings.CustomSkills',
		hint: 'DOLMEN.Settings.CustomSkillsHint',
		scope: 'world',
		config: true,
		type: String,
		default: ''
	})

	game.settings.register('dolmenwood', 'refereeOnlyChecks', {
		name: 'DOLMEN.Settings.RefereeOnlyChecks',
		hint: 'DOLMEN.Settings.RefereeOnlyChecksHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true
	})

	registerCombatSettings()

	game.settings.register('dolmenwood', 'randomizeCreatureHP', {
		name: 'DOLMEN.Settings.RandomizeCreatureHP',
		hint: 'DOLMEN.Settings.RandomizeCreatureHPHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'autoApplyDamage', {
		name: 'DOLMEN.Settings.AutoApplyDamage',
		hint: 'DOLMEN.Settings.AutoApplyDamageHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false
	})

	game.settings.register('dolmenwood', 'autoConsumeAmmo', {
		name: 'DOLMEN.Settings.AutoConsumeAmmo',
		hint: 'DOLMEN.Settings.AutoConsumeAmmoHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'autoMissileRange', {
		name: 'DOLMEN.Settings.AutoMissileRange',
		hint: 'DOLMEN.Settings.AutoMissileRangeHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false
	})

	game.settings.register('dolmenwood', 'autoMarkDefeated', {
		name: 'DOLMEN.Settings.AutoMarkDefeated',
		hint: 'DOLMEN.Settings.AutoMarkDefeatedHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'automatedKillLog', {
		name: 'DOLMEN.Settings.AutomatedKillLog',
		hint: 'DOLMEN.Settings.AutomatedKillLogHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: true
	})

	game.settings.register('dolmenwood', 'autoRollCharacter', {
		name: 'DOLMEN.Settings.AutoRollCharacter',
		hint: 'DOLMEN.Settings.AutoRollCharacterHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false
	})

	game.settings.register('dolmenwood', 'poorVisibilityOnTracks', {
		name: 'DOLMEN.Travel.VisibilitySettingName',
		hint: 'DOLMEN.Travel.VisibilitySettingHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false
	})

	game.settings.register('dolmenwood', 'travelProcedureLast', {
		scope: 'client',
		config: false,
		type: Object,
		default: {}
	})

	game.settings.register('dolmenwood', 'autoWeather', {
		name: 'DOLMEN.Calendar.Weather.AutoSettingName',
		hint: 'DOLMEN.Calendar.Weather.AutoSettingHint',
		scope: 'world',
		config: true,
		type: Boolean,
		default: false
	})

	registerJournalArt()

	game.settings.register('dolmenwood', 'showWelcomeDialog', {
		name: 'DOLMEN.Welcome.SettingName',
		hint: 'DOLMEN.Welcome.SettingHint',
		scope: 'client',
		config: true,
		type: Boolean,
		default: true
	})

	registerClassDataSetting()
	registerItemPilesIntegration()
	registerPartyGuard()
	registerActivePartyKeeper()
	registerPartySheetRefresh()
	CONFIG.DOLMENWOOD.migrations.push(partyMigration)

	// The version each package's data is at in this world, and the migration ids it has run (see module/migrations.js)
	game.settings.register('dolmenwood', 'dataVersions', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	})
	game.settings.register('dolmenwood', 'migrationsDone', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	})

	game.settings.register('dolmenwood', 'effectsMigrationDone', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: false
	})

	game.settings.register('dolmenwood', 'activeUnseason', {
		scope: 'world',
		config: false,
		type: String,
		default: ''
	})

	game.settings.register('dolmenwood', 'currentWeather', {
		scope: 'world',
		config: false,
		type: Object,
		default: { text: '', effects: '', roll: 0 }
	})

	game.settings.register('dolmenwood', 'calendarNotes', {
		scope: 'world',
		config: false,
		type: Object,
		default: {}
	})

	game.settings.register('dolmenwood', 'lightSources', {
		scope: 'world',
		config: false,
		type: Array,
		default: [],
		onChange: onLightSourcesChanged
	})

	game.settings.register('dolmenwood', 'trackerPaused', {
		scope: 'world',
		config: false,
		type: Boolean,
		default: true,
		onChange: onTrackerPausedChanged
	})

	game.settings.register('dolmenwood', 'trackerTurn', {
		scope: 'world',
		config: false,
		type: Number,
		default: 1,
		onChange: onTurnCounterChanged
	})

	game.settings.register('dolmenwood', 'trackerRestBaseline', {
		scope: 'world',
		config: false,
		type: Number,
		default: 0,
		onChange: onRestBaselineChanged
	})

	// Add scene control toolbar buttons for calendar and dungeon tracker
	Hooks.on('getSceneControlButtons', (controls) => {
		controls.dolmenwood = {
			name: 'dolmenwood',
			title: 'DOLMEN.ToolsTitle',
			icon: 'dolmen-tools-icon',
			visible: game.user.isGM,
			activeTool: 'select',
			tools: {
				select: {
					name: 'select',
					title: 'DOLMEN.ToolsTitle',
					icon: 'dolmen-tools-icon'
				},
				calendar: {
					name: 'calendar',
					title: 'DOLMEN.Calendar.SettingName',
					icon: 'fa-solid fa-calendar',
					toggle: true,
					active: game.settings.get('dolmenwood', 'showCalendar'),
					onChange: (event, active) => {
						game.settings.set('dolmenwood', 'showCalendar', active)
					}
				},
				dungeonTracker: {
					name: 'dungeonTracker',
					title: 'DOLMEN.DungeonTracker.SettingName',
					icon: 'fa-solid fa-dungeon',
					toggle: true,
					active: game.settings.get('dolmenwood', 'showDungeonTracker'),
					onChange: (event, active) => {
						game.settings.set('dolmenwood', 'showDungeonTracker', active)
					}
				},
				partyViewer: {
					name: 'partyViewer',
					title: 'DOLMEN.PartyViewer.SettingName',
					icon: 'fa-solid fa-users',
					toggle: true,
					active: game.settings.get('dolmenwood', 'showPartyViewer'),
					onChange: (event, active) => {
						game.settings.set('dolmenwood', 'showPartyViewer', active)
					}
				},
				// tools modules register once, in their init hook (see CONFIG.DOLMENWOOD.extraTools)
				...CONFIG.DOLMENWOOD.extraTools
			}
		}
		// then a hook for tools that change from render to render (state, permissions, the scene):
		// Hooks.on('getDolmenwoodTools', tools => { tools.myTool = {...} })
		Hooks.callAll('getDolmenwoodTools', controls.dolmenwood.tools)
		// v13 only fix: Tile#_refreshState throws an error when it reads the active group's foreground
		// tool after leaving a tile-layer group (the premium module's map tools).
		// Non-enumerable, so it is neither rendered nor removed as a tool. v14 and above does not need
		// this fix.
		if (game.release.generation < 14) {
			Object.defineProperty(controls.dolmenwood.tools, 'foreground', { value: { active: false } })
		}
	})

	// Player settings load after init: until then, use the themes this browser last applied
	const cached = readStored(THEME_CACHE) ?? {}
	applyTheme(cached.colorTheme ?? legacyThemeSetting('colorTheme') ?? 'auto')
	applyUiTheme(cached.uiTheme ?? legacyThemeSetting('uiTheme') ?? true)
	Hooks.once('ready', async () => {
		await migrateThemeSettings()
		refreshThemes()
	})

	// Re-apply auto theme when Foundry's own light/dark mode changes
	const themeObserver = new MutationObserver(() => {
		const active = themePreview ?? activeTheme
		if (active === 'auto') applyTheme('auto')
	})
	themeObserver.observe(document.documentElement, { attributeFilter: ['class'] })
	if (document.body) {
		themeObserver.observe(document.body, { attributeFilter: ['class'] })
	}

	Actors.registerSheet('dolmen', DolmenSheet, {
		types: ['Adventurer'],
		label: 'DOLMEN.SheetTitle',
		makeDefault: true
	})

	Actors.registerSheet('dolmen', DolmenCreatureSheet, {
		types: ['Creature'],
		label: 'DOLMEN.CreatureSheetTitle',
		makeDefault: true
	})

	Actors.registerSheet('dolmen', DolmenHorseSheet, {
		types: ['Horse'],
		label: 'DOLMEN.HorseSheetTitle',
		makeDefault: true
	})

	Actors.registerSheet('dolmen', DolmenVehicleSheet, {
		types: ['Vehicle'],
		label: 'DOLMEN.VehicleSheetTitle',
		makeDefault: true
	})
	Actors.registerSheet('dolmen', DolmenPartySheet, {
		types: ['Party'],
		label: 'DOLMEN.PartySheetTitle',
		makeDefault: true
	})

	Items.registerSheet('dolmen', DolmenItemSheet, {
		types: ['Item', 'Treasure', 'Weapon', 'Armor', 'Foraged', 'Consumable', 'Container', 'Spell', 'HolySpell', 'Glamour', 'Rune'],
		label: 'DOLMEN.ItemSheetTitle',
		makeDefault: true
	})

	Items.registerSheet('dolmen', DolmenEffectSheet, {
		types: ['Effect'],
		label: 'DOLMEN.EffectSheetTitle',
		makeDefault: true
	})

	Items.registerSheet('dolmen', DolmenKindredSheet, {
		types: ['Kindred'],
		label: 'DOLMEN.KindredSheetTitle',
		makeDefault: true
	})

	Items.registerSheet('dolmen', DolmenClassSheet, {
		types: ['Class'],
		label: 'DOLMEN.ClassSheetTitle',
		makeDefault: true
	})
})

/**
 * Get the legacy kindred/class string field updates needed to match an
 * Adventurer's embedded Kindred/Class items. These fields are only read as a
 * fallback when no item exists, but stale values would make that fallback wrong.
 * @param {Actor} actor - An Adventurer actor
 * @returns {object} Update data (empty if already in sync)
 */
function getLegacyKindredClassUpdates(actor) {
	const updates = {}
	const kindredId = actor.items.find(i => i.type === 'Kindred')?.system?.kindredId
	const classId = actor.items.find(i => i.type === 'Class')?.system?.classId
	if (kindredId && actor.system.kindred !== kindredId) updates['system.kindred'] = kindredId
	if (classId && actor.system.class !== classId) updates['system.class'] = classId
	return updates
}

/**
 * Bring the legacy kindred/class fields of world Adventurers in line with
 * their embedded items (fixes actors created before these were kept in sync).
 */
async function syncLegacyKindredClassFields() {
	for (const actor of game.actors.filter(a => a.type === 'Adventurer')) {
		const updates = getLegacyKindredClassUpdates(actor)
		if (Object.keys(updates).length) await actor.update(updates)
	}
}

// Keep the legacy kindred/class fields in sync when a Kindred/Class item is added.
// Uses the new item directly: setKindred/setClass create the new item before
// deleting the old one, so both briefly coexist on the actor.
Hooks.on('createItem', (item, options, userId) => {
	if (userId !== game.user.id) return
	const actor = item.parent
	if (actor?.type !== 'Adventurer') return
	const [field, id] = item.type === 'Kindred' ? ['kindred', item.system.kindredId]
		: item.type === 'Class' ? ['class', item.system.classId]
			: []
	if (id && actor.system[field] !== id) actor.update({ [`system.${field}`]: id })
})

/**
 * Migrate existing manual adjustments on Adventurer actors to Effect items.
 * Walks the adjustments object tree, creates an Effect for each non-zero/non-false value,
 * then zeroes out the source adjustments.
 */
async function migrateAdjustmentsToEffects() {
	const MIGRATION_KEY = 'effectsMigrationDone'
	if (game.settings.get('dolmenwood', MIGRATION_KEY)) return

	console.log('Dolmenwood | Migrating manual adjustments to Effect items...')
	const { BOOLEAN_TARGETS } = await import('./module/effect-fields.js')

	// Recursively collect non-zero adjustment values as { path, value } entries
	function collectAdjustments(obj, prefix = '') {
		const entries = []
		for (const [key, val] of Object.entries(obj)) {
			const path = prefix ? `${prefix}.${key}` : key
			if (val && typeof val === 'object' && !Array.isArray(val)) {
				entries.push(...collectAdjustments(val, path))
			} else if (typeof val === 'boolean' && val === true) {
				entries.push({ path, value: 0, effectType: 'boolean' })
			} else if (typeof val === 'number' && val !== 0) {
				entries.push({ path, value: val, effectType: BOOLEAN_TARGETS.has(path) ? 'boolean' : 'numeric' })
			}
		}
		return entries
	}

	let totalEffects = 0
	for (const actor of game.actors.filter(a => a.type === 'Adventurer')) {
		// Read from source data since prepareDerivedData may have already zeroed adjustments
		const adj = actor._source?.system?.adjustments
		if (!adj) continue

		const entries = collectAdjustments(adj)
		if (!entries.length) continue

		// Create Effect items for each non-zero adjustment
		const effectsData = entries.map(e => ({
			name: `Migrated: ${e.path}`,
			type: 'Effect',
			system: {
				enabled: true,
				target: e.path,
				value: e.value,
				effectType: e.effectType
			}
		}))

		await actor.createEmbeddedDocuments('Item', effectsData)

		// Zero out the source adjustments so they don't double-apply if schema is ever read raw
		const resetUpdates = {}
		for (const e of entries) {
			const fullPath = `system.adjustments.${e.path}`
			resetUpdates[fullPath] = e.effectType === 'boolean' ? false : 0
		}
		await actor.update(resetUpdates)

		totalEffects += effectsData.length
		console.log(`Dolmenwood | Migrated ${effectsData.length} adjustments for "${actor.name}"`)
	}

	await game.settings.set('dolmenwood', MIGRATION_KEY, true)
	if (totalEffects > 0) {
		console.log(`Dolmenwood | Migration complete: created ${totalEffects} Effect items total`)
		ui.notifications.info(game.i18n.format('DOLMEN.Notifications.MigratedAdjustments', { count: totalEffects }))
	} else {
		console.log('Dolmenwood | Migration complete: no adjustments to migrate')
	}
}

Hooks.once('ready', async function () {
	// Add custom skills to effect target fields (from settings + all actors)
	if (EFFECT_FIELDS.skills?.fields) {
		const customNames = new Set()
		const customSkillsSetting = game.settings.get('dolmenwood', 'customSkills') || ''
		for (const name of customSkillsSetting.split(',').map(s => s.trim()).filter(Boolean)) {
			customNames.add(name)
		}
		for (const actor of game.actors) {
			for (const skill of actor.system?.extraSkills || []) {
				if (skill.customName) customNames.add(skill.customName)
			}
		}
		for (const name of customNames) {
			EFFECT_FIELDS.skills.fields[`skills.custom.${name}`] = name
		}
	}

	console.log(game.i18n.localize('DOLMEN.WelcomeMessage'))

	if (game.user.isGM && game.settings.get('dolmenwood', 'showWelcomeDialog')) {
		new WelcomeDialog().render(true)
	}

	// Run one-time migration of manual adjustments to Effect items
	if (game.user.isGM) {
		await migrateAdjustmentsToEffects()
		await syncLegacyKindredClassFields()
		await migrateClassData()
		await runMigrations()
	}

	initCalendarWidget()
	initDungeonTracker()
	initPartyViewer()
	registerPartyTour()
	registerItemSpellsTour()

	// Set turn marker to system image
	if (game.user.isGM) {
		const markerSrc = 'systems/dolmenwood/assets/turn_tracker.webp'
		const config = game.settings.get('core', 'combatTrackerConfig')
		if (!config.turnMarker?.src || config.turnMarker.src.includes('turn_tracker')) {
			await game.settings.set('core', 'combatTrackerConfig', foundry.utils.mergeObject(config, {
				turnMarker: { src: markerSrc }
			}))
		}
	}

	// Socket listeners for player operations that require GM permission
	game.socket.on('system.dolmenwood', handleCalendarSocket)
	game.socket.on('system.dolmenwood', handleDamageSocket)
	game.socket.on('system.dolmenwood', handlePartySocket)
	game.socket.on('system.dolmenwood', handleLightSocket)

	// Initialize rune refresh day tracking
	const initCal = worldTimeToCalendar(game.time.worldTime)
	lastRuneRefreshDay = `${initCal.year}-${initCal.monthKey}-${initCal.day}`

	// Foundry doesn't wait for async ready handlers, so modules' ready hooks can run before the system
	// is ready.
	// Module creators should use: Hooks.once('dolmenwood.ready', api => ...), or check game.dolmenwood.isReady
	game.dolmenwood.isReady = true
	Hooks.callAll('dolmenwood.ready', game.dolmenwood)
})

// Decrement round-based effect durations when combat round advances
Hooks.on('combatRound', async (combat) => {
	if (game.user !== game.users.activeGM) return
	for (const combatant of combat.combatants) {
		const actor = combatant.actor
		if (!actor) continue
		const roundEffects = actor.items.filter(i =>
			i.type === 'Effect' && i.system.enabled && i.system.duration === 'rounds'
		)
		const toDelete = []
		const toUpdate = []
		for (const effect of roundEffects) {
			const remaining = effect.system.durationValue - 1
			if (remaining <= 0) {
				toDelete.push(effect.id)
			} else {
				toUpdate.push({ _id: effect.id, 'system.durationValue': remaining })
			}
		}
		if (toUpdate.length) await actor.updateEmbeddedDocuments('Item', toUpdate)
		if (toDelete.length) await actor.deleteEmbeddedDocuments('Item', toDelete)
	}
})

// Compute expiry timestamp for time-based effect durations
function computeExpiresAt(duration, durationValue) {
	const SECONDS = { turns: 600, hours: 3600, days: 86400 }
	const perUnit = SECONDS[duration]
	if (!perUnit) return null
	return game.time.worldTime + (durationValue * perUnit)
}

// Stamp expiresAt when a time-based effect is created on an actor
Hooks.on('preCreateItem', (item, data) => {
	if (!item.isEmbedded || item.type !== 'Effect') return
	const dur = data.system?.duration || item.system.duration
	const noExpiry = ['permanent', 'rounds', 'untilRest', 'untilNextDay']
	if (!dur || noExpiry.includes(dur)) return
	const val = data.system?.durationValue || item.system.durationValue || 1
	item.updateSource({ 'system.expiresAt': computeExpiresAt(dur, val) })
})

// Update expiresAt when duration type or value changes on an existing effect
Hooks.on('preUpdateItem', (item, changes) => {
	if (item.type !== 'Effect') return
	// Skip if expiresAt is already explicitly set (system-managed update from updateWorldTime)
	if (changes.system?.expiresAt !== undefined) return
	// Recalculate expiresAt when re-enabling a time-based effect
	const enabling = changes.system?.enabled === true && !item.system.enabled
	const durChanged = changes.system?.duration !== undefined
	const valChanged = changes.system?.durationValue !== undefined
	if (!durChanged && !valChanged && !enabling) return
	const dur = changes.system?.duration ?? item.system.duration
	const val = changes.system?.durationValue ?? item.system.durationValue
	const noExpiry = ['permanent', 'rounds', 'untilRest', 'untilNextDay']
	if (noExpiry.includes(dur)) {
		changes.system = changes.system || {}
		changes.system.expiresAt = null
	} else {
		changes.system = changes.system || {}
		changes.system.expiresAt = computeExpiresAt(dur, val)
	}
})

// Expire and decrement time-based effects when world time advances
const DURATION_SECONDS = { turns: 600, hours: 3600, days: 86400 }
Hooks.on('updateWorldTime', async () => {
	if (game.user !== game.users.activeGM) return
	const now = game.time.worldTime
	for (const actor of game.actors) {
		const toDelete = []
		const toUpdate = []
		for (const item of actor.items) {
			if (item.type !== 'Effect' || !item.system.enabled) continue
			// Round-based effects expire when time advances (combat is over)
			if (item.system.duration === 'rounds') {
				toDelete.push(item.id)
				continue
			}
			// Time-based effects: check expiry and update remaining display value
			if (item.system.expiresAt == null) continue
			if (now >= item.system.expiresAt) {
				toDelete.push(item.id)
			} else {
				const remainingSec = item.system.expiresAt - now
				let dur = item.system.duration
				// Cascade: days → hours when less than 1 day remains
				if (dur === 'days' && remainingSec < 86400) dur = 'hours'
				// Cascade: hours → turns when less than 1 hour remains
				if (dur === 'hours' && remainingSec < 3600) dur = 'turns'
				const perUnit = DURATION_SECONDS[dur]
				if (!perUnit) continue
				const remaining = Math.max(1, Math.ceil(remainingSec / perUnit))
				if (remaining !== item.system.durationValue || dur !== item.system.duration) {
					toUpdate.push({
						_id: item.id,
						'system.duration': dur,
						'system.durationValue': remaining,
						'system.expiresAt': item.system.expiresAt
					})
				}
			}
		}
		if (toUpdate.length) await actor.updateEmbeddedDocuments('Item', toUpdate)
		if (toDelete.length) await actor.deleteEmbeddedDocuments('Item', toDelete)
	}
})

// Randomize HP for unlinked creature tokens placed on canvas
Hooks.on('createToken', async (tokenDoc) => {
	if (!game.user.isGM) return
	if (!game.settings.get('dolmenwood', 'randomizeCreatureHP')) return

	const actor = tokenDoc.actor
	if (!actor || !['Creature', 'Horse'].includes(actor.type)) return
	if (tokenDoc.actorLink) return

	const hpDice = actor.system.hpDice
	if (!hpDice) return

	const roll = await new Roll(hpDice).evaluate()
	const hp = Math.max(1, roll.total)
	await tokenDoc.update({
		'delta.system.hp.value': hp,
		'delta.system.hp.max': hp
	})
})

// Ensure unlinked tokens are created with a valid ActorDelta containing all
// required fields. Without this, the server's delta source is null, and any
// subsequent delta update (e.g. HP randomization) constructs a new ActorDelta
// with clean:false — which skips cleanData and fails validation on required
// fields (items, effects, flags). Must use updateSource() because Foundry sends
// document._source to the server, not the raw data parameter.
Hooks.on('preCreateToken', (tokenDoc) => {
	if (tokenDoc.actorLink) return
	const delta = tokenDoc._source.delta ?? {}
	tokenDoc.updateSource({ delta: {
		items: delta.items ?? [],
		effects: delta.effects ?? [],
		flags: delta.flags ?? {}
	}})
})

function actorHasDefeatedStatus(actor) {
	const defeatedId = CONFIG.specialStatusEffects?.DEFEATED ?? 'dead'
	return actor?.statuses?.has(defeatedId) ?? false
}

Hooks.on('preUpdateActor', (actor, changes) => {
	if (!game.user.isGM || actor.type !== 'Creature') return
	if (!game.settings.get('dolmenwood', 'automatedKillLog')) return
	const newHP = changes?.system?.hp?.value
	if (newHP === undefined || newHP > 0) return
	if (actor.system.hp.value <= 0) return
	if (actorHasDefeatedStatus(actor)) return
	recordDefeatedCreature(actor)
})

Hooks.on('preUpdateToken', (tokenDoc, changes) => {
	if (!game.user.isGM) return
	if (!game.settings.get('dolmenwood', 'automatedKillLog')) return
	if (tokenDoc.actorLink) return
	if (tokenDoc.actor?.type !== 'Creature') return
	const newHP = changes?.delta?.system?.hp?.value
	if (newHP === undefined || newHP > 0) return
	if (tokenDoc.actor.system.hp.value <= 0) return
	if (actorHasDefeatedStatus(tokenDoc.actor)) return
	recordDefeatedCreature(tokenDoc.actor)
})

// Catches both the Combat Tracker "Mark Defeated" path (toggleStatusEffect)
// and the Token HUD skull-icon path. Both create an ActiveEffect with the
// 'dead' status on the actor. Skip if HP is already 0 — the HP-path hook
// already recorded the kill (or chose not to).
Hooks.on('createActiveEffect', (effect) => {
	// only the active GM records the kill
	if (game.user !== game.users.activeGM) return
	if (!game.settings.get('dolmenwood', 'automatedKillLog')) return
	const defeatedId = CONFIG.specialStatusEffects?.DEFEATED ?? 'dead'
	if (!effect.statuses?.has(defeatedId)) return
	const actor = effect.parent
	if (!actor || !(actor instanceof Actor) || actor.type !== 'Creature') return
	if (actor.system.hp.value <= 0) return
	recordDefeatedCreature(actor)
})

Hooks.on('updateActor', async (actor, changes) => {
	if (game.user !== game.users.activeGM) return
	if (!game.settings.get('dolmenwood', 'autoMarkDefeated')) return
	if (actor.type !== 'Adventurer' && actor.type !== 'Creature') return
	const newHP = changes?.system?.hp?.value
	if (newHP === undefined) return
	const shouldBeDefeated = newHP <= 0
	if (shouldBeDefeated === actorHasDefeatedStatus(actor)) return
	const defeatedId = CONFIG.specialStatusEffects?.DEFEATED ?? 'dead'
	await actor.toggleStatusEffect(defeatedId, { overlay: true, active: shouldBeDefeated })
	// Accounts for if the referee manually marks a combatant as alive
	if (!shouldBeDefeated) {
		for (const c of game.combat?.getCombatantsByActor(actor) ?? []) {
			if (c.defeated) await c.update({ defeated: false })
		}
	}
})

// Refresh rune usage on day change (x/day, x/week, x/year)
Hooks.on('updateWorldTime', async () => {
	if (game.user !== game.users.activeGM) return

	const cal = worldTimeToCalendar(game.time.worldTime)
	const dayKey = `${cal.year}-${cal.monthKey}-${cal.day}`
	const dayChanged = lastRuneRefreshDay !== null && dayKey !== lastRuneRefreshDay
	lastRuneRefreshDay = dayKey
	if (!dayChanged) return

	// Remove "until next day" effects from all actors
	for (const actor of game.actors) {
		const dayEffects = actor.items.filter(i =>
			i.type === 'Effect' && i.system.duration === 'untilNextDay'
		)
		if (dayEffects.length) {
			await actor.deleteEmbeddedDocuments('Item', dayEffects.map(e => e.id))
		}
	}

	const currentEpochDay = dateKeyToEpochDay(dayKey)

	for (const actor of game.actors.filter(a => a.type === 'Adventurer' && a.system.fairyMagic?.enabled)) {
		const runeUsage = actor.system.runeUsage || {}
		const level = actor.system.level
		const resetUsage = {}
		let anyChange = false
		const notesToRemove = []

		for (const [runeId, data] of Object.entries(runeUsage)) {
			if (!data.used || data.used <= 0) continue
			const rune = actor.items.get(runeId)
			if (!rune || rune.type !== 'Rune') continue
			const magnitude = rune.system.magnitude || 'lesser'
			const usage = getRuneUsage(magnitude, level)

			if (usage.frequencyType === 'day') {
				// x/day: refresh all
				resetUsage[runeId] = { used: 0, max: data.max }
				anyChange = true
			} else if (usage.frequencyType === 'week' || usage.frequencyType === 'year') {
				// x/week or x/year: check individual refresh dates
				const refreshDates = data.refreshDates || []
				const refreshNoteIds = data.refreshNoteIds || []
				const newDates = []
				const newNoteIds = []
				let newUsed = data.used

				for (let i = 0; i < refreshDates.length; i++) {
					const refreshEpochDay = dateKeyToEpochDay(refreshDates[i])
					if (currentEpochDay >= refreshEpochDay) {
						// This slot has refreshed
						newUsed--
						if (refreshNoteIds[i]) {
							notesToRemove.push({ dateKey: refreshDates[i], noteId: refreshNoteIds[i] })
						}
					} else {
						// Not yet refreshed, keep it
						newDates.push(refreshDates[i])
						newNoteIds.push(refreshNoteIds[i] || null)
					}
				}

				if (newUsed !== data.used) {
					resetUsage[runeId] = {
						used: Math.max(0, newUsed),
						max: data.max,
						refreshDates: newDates,
						refreshNoteIds: newNoteIds
					}
					anyChange = true
				}
			}
		}

		if (anyChange) {
			const merged = foundry.utils.mergeObject(foundry.utils.deepClone(runeUsage), resetUsage)
			await actor.update({ 'system.runeUsage': merged })
		}

		// Clean up calendar notes for refreshed runes
		if (notesToRemove.length > 0) {
			const notes = foundry.utils.deepClone(game.settings.get('dolmenwood', 'calendarNotes'))
			for (const { dateKey: ndk, noteId } of notesToRemove) {
				if (!notes[ndk]) continue
				notes[ndk] = notes[ndk].filter(n => n.id !== noteId)
				if (notes[ndk].length === 0) delete notes[ndk]
			}
			await game.settings.set('dolmenwood', 'calendarNotes', notes)
		}
	}
})

// Live-preview theme when dropdown changes in settings
Hooks.on('renderSettingsConfig', (app, html) => {
	const select = html.querySelector('[name="dolmenwood.colorTheme"]')
	if (!select) return
	// players can't pick their own themes while the GM forces them
	if (game.settings.get('dolmenwood', 'forceTheme') && !game.user.isGM) {
		const uiToggle = html.querySelector('[name="dolmenwood.uiTheme"]')
		for (const input of [select, uiToggle]) {
			if (!input) continue
			input.disabled = true
			input.closest('.form-group')?.querySelector('.hint')
				?.insertAdjacentHTML('beforeend', ` <strong>${game.i18n.localize('DOLMEN.Settings.ThemeForced')}</strong>`)
		}
		return
	}
	select.addEventListener('change', () => {
		themePreview = select.value
		applyTheme(select.value)
	})
	app.addEventListener('close', () => {
		themePreview = null
		refreshThemes()
	})
})

// Add context menu to damage rolls in chat
Hooks.on('renderChatMessageHTML', (message, html) => {
	setupDamageContextMenu(html, message)
})

// Auto-apply attack damage to the targeted token (GM setting)
Hooks.on('createChatMessage', (message) => {
	autoApplyDamage(message)
})

// Global delegated listener for inline save links (chat, journals, item descriptions, etc.)
document.addEventListener('click', (event) => {
	const link = event.target.closest('.inline-save-link')
	if (!link) return
	event.preventDefault()
	event.stopPropagation()
	const saveKey = link.dataset.save
	if (!saveKey) return
	const position = { top: event.clientY, left: event.clientX }
	openInlineSaveModifierPanel(saveKey, position)
})

// Global delegated listener for inline ability and skill check links
document.addEventListener('click', (event) => {
	const link = event.target.closest('.inline-ability-link, .inline-skill-link')
	if (!link) return
	event.preventDefault()
	event.stopPropagation()
	const type = link.classList.contains('inline-ability-link') ? 'ability' : 'skill'
	const key = link.dataset[type]
	if (!key) return
	onInlineCheckClick(type, key, { top: event.clientY, left: event.clientX })
})

// Global delegated listener for inline chance links
document.addEventListener('click', (event) => {
	const link = event.target.closest('.inline-chance-link')
	if (!link) return
	event.preventDefault()
	event.stopPropagation()
	const target = parseInt(link.dataset.target)
	if (isNaN(target)) return
	rollChance(target, parseInt(link.dataset.die) || 6)
})

// Sync embedded Kindred/Class items when source items are updated (world or compendium)
Hooks.on('updateItem', (item) => {
	if (item.isEmbedded) return
	if (!['Kindred', 'Class'].includes(item.type)) return

	const matchField = item.type === 'Kindred' ? 'kindredId' : 'classId'
	const matchValue = item.system[matchField]
	if (!matchValue) return

	for (const actor of game.actors) {
		const embedded = actor.items.find(i =>
			i.type === item.type && i.system[matchField] === matchValue
		)
		if (embedded) {
			embedded.update({
				name: item.name,
				img: item.img,
				system: item.toObject().system
			})
		}
	}
})

// Build item tag HTML for directory entries
function buildItemTags(item) {
	const tags = []
	if (item.type === 'Weapon') {
		if (item.system?.damage) {
			const dmgLabel = game.i18n.localize('DOLMEN.Attack.DamageRoll')
			tags.push(`<span class="compendium-tag tooltip"><i class="fa-sharp-duotone fa-light fa-burst"></i> ${item.system.damage}<span class="tooltiptext">${dmgLabel}</span></span>`)
		}
		if (item.system?.qualities?.length) {
			for (const q of item.system.qualities) {
				tags.push(`<span class="compendium-tag">${getFaSymbol(q, item)}</span>`)
			}
		}
	} else if (item.type === 'Armor') {
		if (item.system?.ac != null) {
			const acLabel = game.i18n.localize('DOLMEN.Combat.AC')
			const acPrefix = item.system?.armorType === 'shield' ? '+' : ''
			tags.push(`<span class="compendium-tag tooltip"><i class="fas fa-shield"></i> ${acPrefix}${item.system.ac}<span class="tooltiptext">${acLabel}</span></span>`)
		}
		if (item.system?.armorType === 'shield') {
			const shieldLabel = game.i18n.localize('DOLMEN.Item.ArmorType.shield')
			tags.push(`<span class="compendium-tag"><i class="fa-regular fa-shield"></i> ${shieldLabel}</span>`)
		} else if (item.system?.bulk) {
			const bulkLabel = game.i18n.localize(`DOLMEN.Item.Bulk.${item.system.bulk}`)
			const bulkIcons = { none: 'fa-regular fa-helmet-battle', light: 'fa-regular fa-helmet-battle', medium: 'fa-duotone fa-solid fa-helmet-battle', heavy: 'fa-solid fa-helmet-battle' }
			const icon = bulkIcons[item.system.bulk] || 'fa-solid fa-helmet-battle'
			tags.push(`<span class="compendium-tag"><i class="${icon}"></i> ${bulkLabel}</span>`)
		}
	}
	return tags.length ? tags.join('') : null
}

// Build weight/cost stats HTML for directory entries
function buildItemStats(item) {
	const stats = []
	const method = game.settings.get('dolmenwood', 'encumbranceMethod')
	const weight = method === 'slots' ? item.system?.weightSlots : item.system?.weightCoins
	if (weight) {
		const wtLabel = game.i18n.localize(method === 'slots' ? 'DOLMEN.Item.WeightSlots' : 'DOLMEN.Item.WeightCoins')
		stats.push(`<span class="compendium-stat tooltip"><i class="fas fa-weight-hanging"></i> <span class="stat-value">${weight}</span><span class="tooltiptext">${wtLabel}</span></span>`)
	}
	if (item.system?.cost) {
		const costLabel = game.i18n.localize('DOLMEN.Item.Cost')
		stats.push(`<span class="compendium-stat tooltip"><i class="fas fa-coins"></i> <span class="stat-value stat-cost">${item.system.cost}${item.system.costDenomination}</span><span class="tooltiptext">${costLabel}</span></span>`)
	}
	return stats.length ? stats.join('') : null
}

// Inject item tags into a directory listing
function injectItemTags(el, getItem) {
	el.classList.add('dolmen')
	for (const entry of el.querySelectorAll('.directory-item')) {
		const id = entry.dataset.documentId || entry.dataset.entryId
		const item = getItem(id)
		if (!item) continue
		const tagsHtml = buildItemTags(item)
		const statsHtml = buildItemStats(item)
		if (!tagsHtml && !statsHtml) continue
		const nameEl = entry.querySelector('.entry-name')
		if (nameEl) {
			const wrapper = document.createElement('div')
			wrapper.className = 'compendium-entry-wrapper'
			nameEl.parentNode.insertBefore(wrapper, nameEl)
			wrapper.appendChild(nameEl)
			if (tagsHtml) {
				const tagDiv = document.createElement('div')
				tagDiv.className = 'compendium-item-tags'
				tagDiv.innerHTML = tagsHtml
				wrapper.appendChild(tagDiv)
			}
			if (statsHtml) {
				const statsDiv = document.createElement('div')
				statsDiv.className = 'compendium-item-stats'
				statsDiv.innerHTML = statsHtml
				wrapper.appendChild(statsDiv)
			}
		}
	}
}

// Inject item property tags into compendium listings
Hooks.on('renderCompendium', async (app, html) => {
	const pack = app.collection
	if (pack.documentName !== 'Item') return
	const el = html instanceof HTMLElement ? html : html[0] || html
	const index = await pack.getIndex({
		fields: ['system.qualities', 'system.damage', 'system.rangeShort', 'system.rangeMedium', 'system.rangeLong', 'system.ac', 'system.bulk', 'system.armorType', 'system.weightSlots', 'system.weightCoins', 'system.cost', 'system.costDenomination']
	})
	injectItemTags(el, id => index.get(id))
})

// Inject item property tags into the Items sidebar directory
Hooks.on('renderItemDirectory', (app, html) => {
	const el = html instanceof HTMLElement ? html : html[0] || html
	injectItemTags(el, id => game.items.get(id))
})

// Add "Import Statblock" button to Actors directory (GM only)
Hooks.on('renderActorDirectory', (app, html) => {
	if (!game.user.isGM) return
	const el = html instanceof HTMLElement ? html : html[0] || html
	if (el.querySelector('.import-statblock')) return
	const actions = el.querySelector('.header-actions')
	if (!actions) return
	const btn = document.createElement('button')
	btn.type = 'button'
	btn.className = 'import-statblock'
	btn.innerHTML = `<i class="fas fa-file-import"></i> ${game.i18n.localize('DOLMEN.CreatureImport.ImportStatblock')}`
	btn.addEventListener('click', () => openCreatureImportDialog())
	actions.appendChild(btn)
})

// Re-render item listings when a world/compendium item is updated so tags refresh
Hooks.on('updateItem', (item) => {
	if (!item.isEmbedded) ui.items?.render()
	// Re-render any open Item compendium windows
	foundry.applications.instances?.forEach(app => {
		if (app.collection?.documentName === 'Item') app.render()
	})
	Object.values(ui.windows).forEach(app => {
		if (app.collection?.documentName === 'Item') app.render()
	})
})

// Helper: re-prepare data and re-render open sheets for horses linked to a given rider actor
function refreshHorsesForRider(riderId) {
	for (const horse of game.actors.filter(a => a.type === 'Horse' && a.system.riderActorId === riderId)) {
		horse.prepareData()
		horse.sheet?.render()
	}
}

// When rider actor is updated (e.g. size change), refresh linked horse sheets
Hooks.on('updateActor', (actor) => {
	if (actor.type !== 'Adventurer') return
	refreshHorsesForRider(actor.id)
})

// When rider actor's items change, refresh linked horse sheets
Hooks.on('createItem', (item) => {
	if (!item.isEmbedded || item.parent?.type !== 'Adventurer') return
	refreshHorsesForRider(item.parent.id)
})
Hooks.on('updateItem', (item) => {
	if (!item.isEmbedded || item.parent?.type !== 'Adventurer') return
	refreshHorsesForRider(item.parent.id)
})
Hooks.on('deleteItem', (item) => {
	if (!item.isEmbedded || item.parent?.type !== 'Adventurer') return
	refreshHorsesForRider(item.parent.id)
})

