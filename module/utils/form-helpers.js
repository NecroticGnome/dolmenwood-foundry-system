/* global foundry, game, ui */
/**
 * Split comma-separated text into trimmed, non-empty entries.
 * @param {string} text
 * @returns {string[]}
 */
export function parseCSV(text) {
	return (text || '').split(',').map(s => s.trim()).filter(Boolean)
}

/**
 * Rewrite a comma-separated string in a flat object as indexed entries.
 * e.g. "system.languages" = "woldish, elvish" → "system.languages.0" = "woldish", "system.languages.1" = "elvish"
 * @param {object} obj - Flat key-value object to modify in-place
 * @param {string} key - The field key to rewrite
 */
export function rewriteCSV(obj, key) {
	if (typeof obj[key] !== 'string') return
	const items = parseCSV(obj[key])
	delete obj[key]
	items.forEach((item, i) => {
		obj[`${key}.${i}`] = item
	})
}

/**
 * Extract JSON string fields from a flat object, parse them, and return as an object.
 * Removes the keys from the flat object so expandObject won't corrupt arrays into objects.
 * @param {object} flat - Flat key-value object to modify in-place
 * @param {string[]} fields - Field names (without prefix)
 * @param {string} prefix - Key prefix (e.g. 'system')
 * @param {Function} [onError] - Called with (field, error) for invalid JSON, which is dropped so the rest still saves
 * @returns {object} Parsed values keyed by field name
 */
export function extractJSON(flat, fields, prefix, onError) {
	const result = {}
	for (const field of fields) {
		const key = `${prefix}.${field}`
		if (typeof flat[key] !== 'string') continue
		try {
			result[field] = JSON.parse(flat[key])
		} catch (err) {
			onError?.(field, err)
		}
		delete flat[key]
	}
	return result
}

/**
 * Assign changed values so an update replaces them instead of merging, so keys removed in the editor are removed.
 * Unchanged values are skipped: a forced replacement always re-renders the sheet, which would wipe invalid text in another box.
 * v14 has ForcedReplacement; v13 uses "==" keys.
 * @param {object} target - e.g. the update's system object
 * @param {object} values
 * @param {object} current - the document's current values
 */
export function assignReplacing(target, values, current) {
	const Replace = foundry.data.operators?.ForcedReplacement
	for (const [key, value] of Object.entries(values)) {
		if (foundry.utils.objectsEqual(value, current[key])) continue
		if (Replace) target[key] = Replace.create(value)
		else target[`==${key}`] = value
	}
}

/**
 * Warn that a JSON field wasn't saved, and show the error beside its Save button until the text changes.
 * @param {HTMLElement} root
 * @param {string} field - Field name under system
 * @param {Error} err
 */
export function warnInvalidJSON(root, field, err) {
	const message = game.i18n.format('DOLMEN.Item.InvalidJSON', { field, error: err.message })
	ui.notifications.warn(message)
	const errorEl = root.querySelector(`[name="system.${field}"]`)?.closest('.form-group')?.querySelector('.json-error')
	if (errorEl) errorEl.textContent = message
}

/**
 * Mark .json-input textareas invalid while their text doesn't parse, and disable the Save button beside them.
 * @param {HTMLElement} root
 */
export function watchJSONInputs(root) {
	for (const input of root.querySelectorAll('.json-input')) {
		const group = input.closest('.form-group')
		const save = group?.querySelector('.json-save')
		const errorEl = group?.querySelector('.json-error')
		input.addEventListener('input', () => {
			if (errorEl) errorEl.textContent = ''
			let error = ''
			try {
				JSON.parse(input.value)
			} catch (err) {
				error = err.message
			}
			input.classList.toggle('invalid', !!error)
			input.title = error ? game.i18n.format('DOLMEN.Item.InvalidJSONHint', { error }) : ''
			if (save) save.disabled = !!error
		})
	}
}
