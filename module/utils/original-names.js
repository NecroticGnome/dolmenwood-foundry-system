/* global game */

/**
 * The English text behind documents that Babele translated, for the features that go by it.
 * Copies keep the original name when renamed, so try the current name first.
 */

/**
 * A document's or index entry's name before Babele translated it.
 * @param {object} doc - A document or compendium index entry
 * @returns {string|undefined}
 */
export function originalName(doc) {
	return doc.flags?.babele?.originalName ?? doc.originalName
}

/**
 * A table result's description before Babele translated it.
 * @param {TableResult} result
 * @returns {string|undefined}
 */
export function originalDescription(result) {
	return result.flags?.babele?.originalPayload?.description
}

/**
 * Whether a document's current or original name matches a pattern.
 * @param {object} doc
 * @param {RegExp} pattern
 * @returns {boolean}
 */
export function matchesName(doc, pattern) {
	return [doc.name, originalName(doc)].some(name => name && pattern.test(name.trim()))
}

/**
 * Read how many pieces a bundle such as "Arrow (20)" holds from its name.
 * @param {Item} item
 * @param {RegExp} pattern - Matches the name's ending, with the count as its first group
 * @returns {{count: number, name: string, originalName: string|undefined}|null} The count, and the names
 *   without it; null when the item isn't a bundle
 */
export function findBundle(item, pattern) {
	const original = originalName(item)
	// outside a compendium the original name can be out of date: a split bundle keeps it
	const match = item.name.match(pattern) ?? (item.pack ? original?.match(pattern) : null)
	if (!match) return null
	const ending = pattern.test(item.name) ? pattern : /\s*\([^()]*\d[^()]*\)\s*$/
	return {
		count: parseInt(match[1]) || 1,
		name: item.name.replace(ending, '').trim(),
		originalName: original?.replace(pattern, '').trim()
	}
}

/**
 * The modules' Item compendiums that add kindreds and classes, known by their label.
 * @returns {CompendiumCollection[]}
 */
export function playerOptionPacks() {
	return game.packs.filter(({ metadata }) => metadata.type === 'Item'
		&& [metadata.label, metadata.originalLabel].includes('New Player Options'))
}
