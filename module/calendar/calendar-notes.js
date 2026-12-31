/**
 * Apply a subject/details edit to a calendar note.
 * @param {object} notes - The calendarNotes setting: note lists by date key. Changed in place.
 * @param {string} key - The date key the note is stored under
 * @param {string} noteId
 * @param {{text: string, details: string}} changes - An empty subject keeps the old one
 * @returns {boolean} False if the note no longer exists
 */
export function applyNoteEdit(notes, key, noteId, { text, details }) {
	const note = Object.hasOwn(notes, key) && notes[key].find(n => n.id === noteId)
	if (!note) return false
	note.text = String(text ?? '').trim() || note.text
	const html = String(details ?? '').trim()
	// The editor returns an empty paragraph when nothing is written
	note.details = /^<p>\s*<\/p>$/.test(html) ? '' : html
	return true
}
