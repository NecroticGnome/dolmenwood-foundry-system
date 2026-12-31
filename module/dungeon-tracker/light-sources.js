/**
 * Torch and lantern rules (Player's Book p117): which items give light, how far, and what they burn.
 */

import { matchesName } from '../utils/original-names.js'

const LIGHT_ITEMS = {
	torch: /^torch(es)?( \(\d+\))?$/i,
	lantern: /^lantern( \((hooded|bullseye)\))?$/i
}

const FUEL_ITEMS = {
	torch: LIGHT_ITEMS.torch,
	lantern: /^oil flasks?( \(\d+\))?$/i
}

// "Torch" and "Oil Flask" can also be weapons, which are not the carried supply
const matching = (items, pattern) => items.filter(i => ['Item', 'Consumable'].includes(i.type) && i.system.quantity !== 0 && matchesName(i, pattern))

/**
 * The torches or lanterns among the items.
 * @param {string} type 'torch' or 'lantern'
 * @param {Item[]} items
 * @returns {Item[]}
 */
export function findLightItems(type, items) {
	return matching(items, LIGHT_ITEMS[type])
}

/**
 * The light a torch or lantern casts, in feet and degrees.
 * @param {string} type 'torch' or 'lantern'
 * @param {Item} [lantern] The lantern lit
 * @returns {{ dim: number, bright: number, angle: number }}
 */
export function getLight(type, lantern) {
	const bullseye = type === 'lantern' && !!lantern && matchesName(lantern, /bullseye/i)
	// 19 degrees is 20' wide at 60'
	return bullseye ? { dim: 60, bright: 60, angle: 19 } : { dim: 30, bright: 30, angle: 360 }
}

/**
 * The stack a burnt-out light takes its fuel from, and how many are left in it.
 * @param {string} type 'torch' or 'lantern'
 * @param {Item[]} items
 * @returns {{ item: Item, left: number }|null} null when there is no fuel
 */
export function getSpentFuel(type, items) {
	const [item] = matching(items, FUEL_ITEMS[type]).sort((a, b) => a.system.quantity - b.system.quantity)
	return item ? { item, left: item.system.quantity - 1 } : null
}
