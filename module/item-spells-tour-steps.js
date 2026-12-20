// Steps of the magic items tour (see item-spells-tour.js). `sheet` is the example sheet a step is
// on, and `tab` the tab it needs open on the adventurer's.
const step = (id, key, rest = {}) => ({ id, title: `DOLMEN.Magic.Items.Tour.${key}Title`, content: `DOLMEN.Magic.Items.Tour.${key}`, ...rest })
const on = (sheet, selector, tooltipDirection, tab) => ({ sheet, selector, tooltipDirection, tab })

export const ITEM_SPELLS_TOUR_STEPS = [
	step('welcome', 'Welcome', { sheet: 'wand' }),
	step('casts', 'Casts', on('wand', '.quality-option:has([name="system.castsSpells"])', 'UP')),
	step('spells', 'Spells', on('wand', '.item-spells .spell-list', 'UP')),
	step('rank', 'Rank', on('wand', '.item-spell-rank', 'UP')),
	step('charges', 'Charges', on('wand', '.quality-option:has(.has-charges)', 'UP')),
	step('remove', 'Remove', on('wand', '.quality-option:has([name="system.removeWhenEmpty"])', 'UP')),
	step('level', 'Level', on('wand', '.form-field:has([name="system.casterLevel"])', 'UP')),
	step('scroll', 'Scroll', on('scroll', '.item-spells', 'UP')),
	step('magic', 'Magic', on('adventurer', '.magic-tab-content[data-tab="items"] .item-spells', 'DOWN', 'magic')),
	step('cast', 'Cast', on('adventurer', '[data-action="castItemSpell"]', 'DOWN', 'magic')),
	step('counter', 'Counter', on('adventurer', '.item-charges-icon', 'DOWN', 'inventory'))
]

/**
 * The adventurer the tour shows, carrying a wand and a scroll.
 * @param {(key: string) => string} localize
 * @returns {object} Actor data
 */
export function exampleAdventurerData(localize) {
	const name = key => localize(`DOLMEN.Magic.Items.Tour.Example.${key}`)
	const fly = { name: name('SpellOne'), type: 'Spell', img: 'systems/dolmenwood/assets/icons/quickstart/spell-book.svg', system: { rank: 3 } }
	const knock = { name: name('SpellTwo'), type: 'Spell', img: 'systems/dolmenwood/assets/icons/quickstart/spell-book.svg', system: { rank: 2 } }
	return {
		name: name('Adventurer'),
		type: 'Adventurer',
		system: { level: 3 },
		items: [
			{ name: name('Wand'), type: 'Treasure', img: 'icons/weapons/wands/wand-gem-blue.webp', system: { castsSpells: true, casterLevel: 6, charges: { max: 10, value: 3 }, spells: [fly, knock] } },
			{ name: name('Scroll'), type: 'Consumable', img: 'systems/dolmenwood/assets/icons/quickstart/scroll-unfurled.svg', system: { castsSpells: true, casterLevel: 6, charges: { max: 1, value: 0 }, spells: [knock], removeWhenEmpty: true } }
		]
	}
}
