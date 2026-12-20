import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
	resolveActiveParty, keepActiveOnCreate, computeCoinShares, capToStash, xpShares, carryBanked,
	validateTake, mergeTarget, partyChangeBlocked, formatCoins, createSerialQueue, newTreasure
} from '../module/party/party-rules.js'

const coins = (gold, extra = {}) => ({ copper: 0, silver: 0, gold, pellucidium: 0, ...extra })

test('one party is active whatever the setting says', () => {
	assert.equal(resolveActiveParty([{ id: 'a' }], 'zzz').id, 'a')
})

test('several parties: the chosen one, else none', () => {
	assert.equal(resolveActiveParty([{ id: 'a' }, { id: 'b' }], 'b').id, 'b')
	assert.equal(resolveActiveParty([{ id: 'a' }, { id: 'b' }], 'gone'), null)
	assert.equal(resolveActiveParty([], null), null)
})

test('coin remainders stay as extras (kept in the stash)', () => {
	const { grants, extras } = computeCoinShares(coins(10), [1, 1, 1], false)
	assert.deepEqual(grants.map(g => g.gold), [3, 3, 3])
	assert.equal(extras.gold, 1)
})

test('formatCoins lists denominations high to low', () => {
	assert.equal(formatCoins(coins(3, { silver: 5 })), '3 gp, 5 sp')
	assert.equal(formatCoins(coins(0)), '0')
})

test('capToStash never exceeds the stash', () => {
	assert.deepEqual(
		capToStash({ copper: 5, silver: 50, gold: 2, pellucidium: -1 }, { copper: 10, silver: 20, gold: 2, pellucidium: 0 }),
		{ copper: 5, silver: 20, gold: 2, pellucidium: 0 })
})

test('XP is capped at the pool and townsfolk get nothing', () => {
	const r = xpShares({ amount: 900, pool: 600, members: [{ basePct: 100, bonusPct: 10 }, { basePct: 100, bonusPct: 0 }, { basePct: 0, bonusPct: 0 }] })
	assert.equal(r.distributed, 600)
	assert.deepEqual(r.shares, [330, 300, 0])
})

test('XP that does not divide evenly stays in the pool, in whole points', () => {
	const full = { basePct: 100, bonusPct: 0 }
	const half = { basePct: 50, bonusPct: 0 }
	const r = xpShares({ amount: 30, pool: 100, members: [full, full, full, half] })
	assert.deepEqual(r.shares, [7, 7, 7, 3])
	assert.equal(r.distributed, 28) // 7 a head; the retainer's unpaid half is still used up
	assert.equal(xpShares({ amount: 3, pool: 3, members: [full, full, full, full] }).distributed, 0)
})

test('banked value moves in proportion', () => {
	assert.equal(carryBanked({ sourceCoins: coins(100), sourceBanked: 50, moved: coins(40) }), 20)
	assert.equal(carryBanked({ sourceCoins: coins(10), sourceBanked: 99, moved: coins(10) }), 10)
	assert.equal(carryBanked({ sourceCoins: coins(0), sourceBanked: 5, moved: coins(0) }), 0)
})

test('takes: disabled, not owner, not enough; GM bypasses permission', () => {
	assert.equal(validateTake({ playersMayTake: false, isGM: false, ownsTarget: true, available: 3, requested: 1 }), 'DOLMEN.Party.TakeDisabled')
	assert.equal(validateTake({ playersMayTake: true, isGM: false, ownsTarget: false, available: 3, requested: 1 }), 'DOLMEN.Party.NotYourActor')
	assert.equal(validateTake({ playersMayTake: true, isGM: false, ownsTarget: true, available: 3, requested: 4 }), 'DOLMEN.Party.NotEnough')
	assert.equal(validateTake({ playersMayTake: false, isGM: true, ownsTarget: false, available: 3, requested: 3 }), null)
	assert.equal(validateTake({ playersMayTake: false, isGM: true, ownsTarget: false, available: 2, requested: 3 }), 'DOLMEN.Party.NotEnough')
})

test('cards merge only with the same kind, user and party', () => {
	const last = { flags: { dolmenwood: { partyMove: { kind: 'take', userId: 'u', partyId: 'p' } } } }
	assert.equal(mergeTarget(last, { kind: 'take', userId: 'u', partyId: 'p' }), true)
	assert.equal(mergeTarget(last, { kind: 'deposit', userId: 'u', partyId: 'p' }), false)
	assert.equal(mergeTarget(last, { kind: 'take', userId: 'v', partyId: 'p' }), false)
	assert.equal(mergeTarget(undefined, { kind: 'take', userId: 'u', partyId: 'p' }), false)
})

test('only GMs change party system data', () => {
	assert.equal(partyChangeBlocked({ isGM: false, changes: { system: { coins: {} } } }), true)
	assert.equal(partyChangeBlocked({ isGM: false, changes: { name: 'X' } }), false)
	// players who own the party may write its notes, and only those
	assert.equal(partyChangeBlocked({ isGM: false, changes: { system: { description: '<p>Hi</p>' } } }), false)
	assert.equal(partyChangeBlocked({ isGM: false, changes: { system: { description: '', xpPool: 9 } } }), true)
	assert.equal(partyChangeBlocked({ isGM: false, changes: { system: { '-=description': null } } }), true)
	assert.equal(partyChangeBlocked({ isGM: false, changes: { 'system.xpPool': 9 } }), true)
	assert.equal(partyChangeBlocked({ isGM: false, changes: { '==system': {} } }), true)
	assert.equal(partyChangeBlocked({ isGM: true, changes: { system: {} } }), false)
})

test('denominated coin shares plus what goes back to the stash equal what was offered', () => {
	const offered = coins(10)
	const { grants, extras } = computeCoinShares(offered, [1, 1, 1], true)
	assert.deepEqual(grants[0], { copper: 3, silver: 3, gold: 3, pellucidium: 0 })
	const value = bag => bag.copper + bag.silver * 10 + bag.gold * 100 + bag.pellucidium * 1000
	assert.equal(grants.reduce((s, g) => s + value(g), 0) + value(extras), value(offered))
})

test('party writes queued on one client never interleave (no loot from two takes at once)', async () => {
	const serial = createSerialQueue()
	const stash = { rope: 3 }
	let taken = 0
	const tick = () => new Promise(r => setTimeout(r, 1))
	// each take reads, waits on the server, then writes: unqueued, both would see 3
	const take = () => serial(async () => {
		const available = stash.rope
		await tick()
		if (available < 3) return
		taken += 3
		await tick()
		stash.rope = available - 3
	})
	await Promise.all([take(), take()])
	assert.equal(taken + stash.rope, 3)
})

test('a failed queued write does not block the next one', async () => {
	const serial = createSerialQueue()
	await assert.rejects(serial(async () => {
		throw new Error('boom') 
	}))
	assert.equal(await serial(async () => 'ok'), 'ok')
})

test('creating a second party keeps the only one active', () => {
	assert.equal(keepActiveOnCreate([{ id: 'a' }], ''), 'a')
	assert.equal(keepActiveOnCreate([{ id: 'a' }], 'gone'), 'a')
	assert.equal(keepActiveOnCreate([{ id: 'a' }], 'a'), null) // already recorded
	assert.equal(keepActiveOnCreate([], ''), null) // the first party needs nothing
	assert.equal(keepActiveOnCreate([{ id: 'a' }, { id: 'b' }], 'b'), null) // the GM already chose
})

test('new treasure lists uncounted coins and treasure items, and skips what is already banked', () => {
	const item = (name, cost, extra = {}) => ({ name, type: 'Treasure', system: { cost, costDenomination: 'gp', quantity: 1, banked: false, ...extra } })
	const found = newTreasure({
		coins: coins(100),
		bankedGold: 60,
		items: [item('Chalice', 50), item('Pearls', 5, { quantity: 3, costDenomination: 'sp' }), item('Old ring', 20, { banked: true }), { name: 'Rope', type: 'Item', system: { cost: 1 } }]
	})
	assert.equal(found.coins, 40)
	assert.deepEqual(found.items, [{ name: 'Chalice', gold: 50 }, { name: 'Pearls', gold: 1.5 }])
	assert.equal(found.total, 91.5)
	// spending banked coins never makes a negative
	assert.equal(newTreasure({ coins: coins(10), bankedGold: 60, items: [] }).total, 0)
})
