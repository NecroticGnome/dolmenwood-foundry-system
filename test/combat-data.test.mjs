/* global game */
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.CONST = { TOKEN_DISPOSITIONS: { FRIENDLY: 1, NEUTRAL: 0, HOSTILE: -1, SECRET: -2 } }
globalThis.Combatant = class {}
globalThis.game = { user: {}, release: { generation: 14 }, i18n: { localize: key => key } }
const { prepareTrackerGroups, diceIcon } = await import('../module/combat/combat-data.js')

const PARTY = 0
const A = -2
const D = -1

/** The tracker as one user sees it: [group, [name, declaration] of each combatant]. */
function tracker(isGM) {
	game.user.isGM = isGM
	const member = (name, dispositionGroup, data = {}) => ({
		id: name, name, dispositionGroup, initiative: 3, isDefeated: false, hidden: false,
		isOwner: isGM, declaration: 'magic', actor: { hasPlayerOwner: false }, ...data,
		get visible() {
			return this.isOwner || !this.hidden
		}
	})
	const combatants = [
		member('Mine', PARTY, { isOwner: true, actor: { hasPlayerOwner: true } }),
		member('Theirs', PARTY, { actor: { hasPlayerOwner: true } }),
		member('Goblin', A, { initiative: null }),
		member('Sneak', A, { hidden: true }),
		member('Ghost', D, { hidden: true })
	]
	return prepareTrackerGroups({ combatants }, true)
}
const summary = groups => groups.map(g => [g.groupId, g.combatants.map(c => [c.name, c.declaration])])

test('players don\'t see hidden combatants, or what creatures declare', () => {
	assert.deepEqual(summary(tracker(false)), [
		[PARTY, [['Mine', 'magic'], ['Theirs', 'magic']]],
		[A, [['Goblin', null]]]
	])
})

test('the GM sees everything', () => {
	assert.deepEqual(summary(tracker(true)), [
		[PARTY, [['Mine', 'magic'], ['Theirs', 'magic']]],
		[A, [['Goblin', 'magic'], ['Sneak', 'magic']]],
		[D, [['Ghost', 'magic']]]
	])
})

test('a group keeps its initiative when the member who has it is hidden', () => {
	assert.equal(tracker(false)[1].initiative, 3)
})

test('a roll is shown as a die face only when a d6 can show it', () => {
	assert.equal(diceIcon(1), 'fa-dice-one')
	assert.equal(diceIcon(6), 'fa-dice-six')
	for (const roll of [null, 0, 7, 3.5]) assert.equal(diceIcon(roll), 'fa-dice-d6')
})
