/**
 * Torch, lantern and candle rules (Player's Book p117): which items give light, how far, how long, and what they burn.
 */

import { matchesName } from '../utils/original-names.js'

/**
 * The lights of the dungeon tracker. A light without fuel burns itself up.
 * The label is the part of the language keys that names the light, such as LightTorch.
 */
export const LIGHTS = {
	torch: {
		label: 'Torch',
		icon: 'fa-solid fa-fire-flame-curved',
		color: '#ff8800',
		items: /^torch(es)?( \(\d+\))?$/i,
		dim: 30,
		bright: 30,
		turns: 6
	},
	lantern: {
		label: 'Lantern',
		icon: 'fa-solid fa-lightbulb',
		color: '#ffb84d',
		items: /^lantern( \((hooded|bullseye)\))?$/i,
		fuel: /^oil flasks?( \(\d+\))?$/i,
		dim: 30,
		bright: 30,
		turns: 24
	},
	candle: {
		label: 'Candle',
		icon: 'fa-solid fa-candle-holder',
		color: '#ffd080',
		items: /^candles?( \(\d+\))?$/i,
		dim: 5,
		bright: 0,
		turns: 6
	}
}

// "Torch" and "Oil Flask" can also be weapons, which are not the carried supply
const matching = (items, pattern) => items.filter(i => ['Item', 'Consumable'].includes(i.type) && i.system.quantity !== 0 && matchesName(i, pattern))

/**
 * The lights of one type among the items.
 * @param {string} type A key of LIGHTS
 * @param {Item[]} items
 * @returns {Item[]}
 */
export function findLightItems(type, items) {
	return matching(items, LIGHTS[type].items)
}

/**
 * The light a torch, lantern or candle casts, in feet and degrees.
 * @param {string} type A key of LIGHTS
 * @param {Item} [lantern] The lantern lit
 * @returns {{ dim: number, bright: number, angle: number }}
 */
export function getLight(type, lantern) {
	const { dim, bright } = LIGHTS[type]
	const bullseye = type === 'lantern' && !!lantern && matchesName(lantern, /bullseye/i)
	// 19 degrees is 20' wide at 60'
	return bullseye ? { dim: 60, bright: 60, angle: 19 } : { dim, bright, angle: 360 }
}

/**
 * The stack a burnt-out light takes its fuel from, and how many are left in it.
 * @param {string} type A key of LIGHTS
 * @param {Item[]} items
 * @returns {{ item: Item, left: number }|null} null when there is no fuel
 */
export function getSpentFuel(type, items) {
	const [item] = matching(items, LIGHTS[type].fuel ?? LIGHTS[type].items).sort((a, b) => a.system.quantity - b.system.quantity)
	return item ? { item, left: item.system.quantity - 1 } : null
}

/**
 * Which of an actor's burning lights shows on the token: the last one lit, but a candle adds nothing to a brighter light.
 * @param {object[]} burning Timers, in the order they were lit
 * @returns {object|undefined}
 */
export function pickLight(burning) {
	return burning.findLast(s => s.type !== 'candle') ?? burning.at(-1)
}
