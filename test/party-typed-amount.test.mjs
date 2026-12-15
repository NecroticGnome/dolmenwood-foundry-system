import test from 'node:test'
import assert from 'node:assert/strict'
import { typedAmount } from '../module/party/party-rules.js'

test('a plain number replaces the amount', () => {
	assert.equal(typedAmount('25', 100), 25)
	assert.equal(typedAmount(' 0 ', 100), 0)
})

test('+ and - change the amount', () => {
	assert.equal(typedAmount('+40', 100), 140)
	assert.equal(typedAmount('-50', 100), 50)
	assert.equal(typedAmount('- 50', 100), 50)
})

test('taking more than there is gives a negative result, for the caller to refuse', () => {
	assert.equal(typedAmount('-50', 30), -20)
})

test('an emptied box means 0', () => {
	assert.equal(typedAmount('', 100), 0)
})

test('anything else is not an amount', () => {
	for (const text of ['abc', '1.5', '+', '-', '--5', '5+5']) assert.equal(typedAmount(text, 100), null, text)
})
