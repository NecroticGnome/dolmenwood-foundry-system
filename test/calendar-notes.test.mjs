import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyNoteEdit } from '../module/calendar/calendar-notes.js'

const key = '1077-grimvold-5'
const make = () => ({ [key]: [{ id: 'a', text: 'Old', gmOnly: true, recurrence: 'yearly' }, { id: 'b', text: 'Other' }] })

test('edits only the subject and details of the matching note', () => {
	const notes = make()
	assert.equal(applyNoteEdit(notes, key, 'a', { text: ' New ', details: '<p>More</p>', gmOnly: false }), true)
	assert.deepEqual(notes[key], [
		{ id: 'a', text: 'New', details: '<p>More</p>', gmOnly: true, recurrence: 'yearly' },
		{ id: 'b', text: 'Other' }
	])
})

test('an empty subject keeps the old one, and an empty paragraph is no details', () => {
	const notes = make()
	applyNoteEdit(notes, key, 'a', { text: ' ', details: '<p></p>' })
	assert.equal(notes[key][0].text, 'Old')
	assert.equal(notes[key][0].details, '')
})

test('a deleted note or unknown date is left alone', () => {
	const notes = make()
	assert.equal(applyNoteEdit(notes, key, 'gone', { text: 'x' }), false)
	assert.equal(applyNoteEdit(notes, 'constructor', 'a', { text: 'x' }), false)
	assert.deepEqual(notes, make())
})
