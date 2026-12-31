import { BOOLEAN_TARGETS } from '../effect-fields.js'

/**
 * Merge the effect rows submitted by an item's Effects tab into its saved ones. The form has only
 * some of each effect's fields, and Foundry would reset the others to their defaults.
 * @param {object[]} saved - The item's saved statEffects
 * @param {object} submitted - Submitted fields, by row index
 * @returns {object[]} The complete statEffects to save
 */
export function mergeStatEffects(saved, submitted) {
	return saved.map((effect, i) => {
		const merged = { ...effect, ...submitted[i] }
		return { ...merged, effectType: BOOLEAN_TARGETS.has(merged.target) ? 'boolean' : 'numeric' }
	})
}
