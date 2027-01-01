import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.CONST = { TOKEN_DISPOSITIONS: { FRIENDLY: 1, NEUTRAL: 0, HOSTILE: -1, SECRET: -2 } }
globalThis.Combatant = class {}
globalThis.CONFIG = { sounds: { dice: 'dice' } }
globalThis.Roll = class {
	total = 4
	async evaluate() {}
	async toAnchor() {
		return { outerHTML: '4' }
	}
}
globalThis.game = {
	user: { isGM: true },
	i18n: { localize: key => key.split('.').at(-1) },
	settings: { settings: new Map([['core.messageMode', {}]]), get: () => 'public' }
}
let posted = []
globalThis.ChatMessage = {
	applyMode: (data, mode) => {
		data.mode = mode
	},
	create: async data => posted.push(data)
}
const { rollGroupInitiativeForCombat, rollInitiativeForGroup, setGroupInitiative, rollSurprise } = await import('../module/combat/combat-rolls.js')

const PARTY = 0
const A = -2
const D = -1

/** The cards posted for a combat of [group, hidden] members. */
async function cards(run, members) {
	posted = []
	const combatants = members.map(([dispositionGroup, hidden], id) => ({ id, dispositionGroup, hidden, isDefeated: false }))
	combatants.size = combatants.length
	await run({ round: 0, combatants, updateEmbeddedDocuments: async () => {} })
	return posted.map(m => ({
		mode: m.mode,
		groups: [...m.content.matchAll(/<strong>(\w+):/g)].map(x => x[1]),
		rolls: m.rolls?.length ?? null,
		alias: m.speaker.alias
	}))
}
const mixed = [[PARTY, false], [A, false], [A, true], [D, true]]

test('a fully hidden group is only on the GM\'s card, which carries no rolls', async () => {
	assert.deepEqual(await cards(c => rollGroupInitiativeForCombat(c), mixed), [
		{ mode: 'public', groups: ['Friendly', 'GroupA'], rolls: 2, alias: 'Encounter' },
		{ mode: 'gm', groups: ['Friendly', 'GroupA', 'GroupD'], rolls: null, alias: 'Encounter' }
	])
})

test('with nothing hidden there is one public card', async () => {
	assert.deepEqual(await cards(c => rollGroupInitiativeForCombat(c), [[PARTY, false], [D, false]]), [
		{ mode: 'public', groups: ['Friendly', 'GroupD'], rolls: 2, alias: 'Encounter' }
	])
})

test('rolling or entering initiative for one group', async () => {
	for (const [run, rolls] of [[rollInitiativeForGroup, 1], [(c, id) => setGroupInitiative(c, id, 4), null]]) {
		assert.deepEqual(await cards(c => run(c, D), mixed), [{ mode: 'gm', groups: ['GroupD'], rolls: null, alias: 'GroupD' }])
		assert.deepEqual(await cards(c => run(c, A), mixed), [{ mode: 'public', groups: ['GroupA'], rolls, alias: 'GroupA' }])
	}
})

test('the surprise card leaves out creatures the players can\'t see', async () => {
	const both = ['Friendly', 'GroupA']
	const open = [{ mode: 'public', groups: both, rolls: 2, alias: 'Encounter' }]
	const secret = [
		{ mode: 'public', groups: ['Friendly'], rolls: 1, alias: 'Encounter' },
		{ mode: 'gm', groups: both, rolls: null, alias: 'Encounter' }
	]
	assert.deepEqual(await cards(rollSurprise, [[PARTY, false], [A, true], [D, false]]), secret, 'Group A hidden')
	assert.deepEqual(await cards(rollSurprise, [[PARTY, false], [D, true]]), secret, 'only another group, hidden')
	assert.deepEqual(await cards(rollSurprise, mixed), open, 'Group A partly hidden')
	assert.deepEqual(await cards(rollSurprise, [[PARTY, false]]), open, 'nobody faces the party yet')
})
