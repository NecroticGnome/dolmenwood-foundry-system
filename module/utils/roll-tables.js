/* global game, ui */

/**
 * A document's or index entry's name before Babele translated it.
 * Copies keep it when renamed, so try the current name first.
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
 * The names a kindred's table can have, for findRollTable: by its current name, then its original one.
 * @param {Item} kindredItem
 * @param {string} suffix - What the table is for (e.g. "Names", "Backgrounds")
 * @returns {string[]}
 */
export function kindredTableNames(kindredItem, suffix) {
	const names = new Set([kindredItem.name, originalName(kindredItem)].filter(Boolean))
	return [...names].map(name => `${name} ${suffix}`)
}

/**
 * Find a RollTable by name, checking world tables first, then compendium packs.
 * Each checks current names, then the original names of translated tables.
 * @param {string|string[]} name - The table name to search for, or several in order of preference
 * @param {object} [options]
 * @param {boolean} [options.quiet] - Don't warn when there is no such table
 * @returns {Promise<RollTable|null>}
 */
export async function findRollTable(name, { quiet = false } = {}) {
	const names = [name].flat()
	const packs = game.packs.filter(p => p.documentName === 'RollTable')
	for (const wanted of names) {
		const table = game.tables.getName(wanted) ?? game.tables.find(t => originalName(t) === wanted)
		if (table) return table
		for (const nameOf of [e => e.name, originalName]) {
			for (const pack of packs) {
				const index = await pack.getIndex()
				const entry = index.find(e => nameOf(e) === wanted)
				if (entry) return pack.getDocument(entry._id)
			}
		}
	}
	if (!quiet) ui.notifications.warn(game.i18n.format('DOLMEN.RollTable.NotFound', { name: names[0] }))
	return null
}

/**
 * Draw from a named RollTable silently (no chat message).
 * Returns both the result object and the Roll for custom chat messages.
 * @param {string|string[]} tableName - The table name to find and draw from, or several in order of preference
 * @returns {Promise<{result: object, roll: Roll}|null>}
 */
export async function drawFromTableRaw(tableName) {
	const table = await findRollTable(tableName)
	if (!table) return null
	const draw = await table.draw({ displayChat: false })
	const result = draw.results[0]
	if (!result) return null
	return { result, roll: draw.roll }
}

/**
 * Draw from a named RollTable and return the result text.
 * Posts the draw to chat via Foundry's standard table draw message.
 * @param {string|string[]} tableName - The table name to find and draw from, or several in order of preference
 * @returns {Promise<string|null>} The result text, or null if table not found
 */
export async function drawFromTable(tableName) {
	const table = await findRollTable(tableName)
	if (!table) return null
	const draw = await table.draw({ displayChat: true })
	const result = draw.results[0]
	if (!result) return null
	return result.description || result.name || null
}

/**
 * Draw from a named RollTable silently and return just the result text.
 * @param {string|string[]} tableName - The table name to find and draw from, or several in order of preference
 * @returns {Promise<string|null>} The result text, or null if table not found
 */
export async function drawFromTableSilent(tableName) {
	const draw = await drawFromTableRaw(tableName)
	if (!draw) return null
	return draw.result.description || draw.result.name || null
}

/**
 * Parse a column value from a RollTable result's HTML description.
 * Description format: <table><tbody><tr><th>Column</th><td>Value</td></tr>...</tbody></table>
 * @param {string} html - The result description HTML
 * @param {string} column - The column header to extract (e.g. "Male", "Surname", "Rustic")
 * @param {string} [originalHtml] - The untranslated description, to find a translated column by its position
 * @returns {string|null} The extracted value, or null if not found
 */
export function parseNameColumn(html, column, originalHtml) {
	const parser = new DOMParser()
	const parseRows = source => [...parser.parseFromString(source, 'text/html').querySelectorAll('tr')]
		.map(row => ({ th: row.querySelector('th')?.textContent.trim(), td: row.querySelector('td')?.textContent.trim() }))
		.filter(row => row.th !== undefined && row.td !== undefined)
	const rows = parseRows(html)
	const row = rows.find(r => r.th === column)
	if (row || !originalHtml) return row?.td ?? null

	const originalRows = parseRows(originalHtml)
	const index = originalRows.findIndex(r => r.th === column)
	if (index === -1) return null
	return (rows.length === originalRows.length ? rows : originalRows)[index].td
}
