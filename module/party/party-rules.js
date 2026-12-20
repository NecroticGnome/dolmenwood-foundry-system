/**
 * Party rules, kept free of Foundry calls so they can be tested: which party is active, how coins
 * and XP are shared, how banked treasure travels with coins, when chat cards merge, and who may
 * change a party.
 */

// Denomination order from highest to lowest, with conversion to next lower
export const DENOM_ORDER = [
	{ key: 'pellucidium', abbr: 'pp', icon: 'coin-pellucidium', toLower: 10 },
	{ key: 'gold', abbr: 'gp', icon: 'coin-gold', toLower: 10 },
	{ key: 'silver', abbr: 'sp', icon: 'coin-silver', toLower: 10 },
	{ key: 'copper', abbr: 'cp', icon: 'coin-copper', toLower: 0 }
]

/**
 * The active party: the only one if there is one, else the one the GM chose (if it still exists).
 * @param {{id: string}[]} parties - The world's Party actors
 * @param {string|null} activeId - The `activeParty` setting
 * @returns {object|null}
 */
export function resolveActiveParty(parties, activeId) {
	if (parties.length === 1) return parties[0]
	return parties.find(p => p.id === activeId) ?? null
}

/**
 * When a party is about to be created: the id to record as active so the world's only party stays
 * active once there are two (it was active only by being the only one), or null to leave the setting.
 * @param {{id: string}[]} parties - The world's Party actors before the new one
 * @param {string|null} activeId - The `activeParty` setting
 * @returns {string|null}
 */
export function keepActiveOnCreate(parties, activeId) {
	return parties.length === 1 && parties[0].id !== activeId ? parties[0].id : null
}

/**
 * Compute per-member coin distribution with weighted shares.
 * @param {Object} totals       {pellucidium, gold, silver, copper}
 * @param {number[]} weights    share weight per member (e.g. [1, 1, 0.5])
 * @param {boolean} denominate  convert remainders to lower denomination
 * @returns {{ grants: Object[], extras: Object }} extras: what could not be split (stays in the stash)
 */
export function computeCoinShares(totals, weights, denominate) {
	const totalShares = weights.reduce((s, w) => s + w, 0)
	const count = weights.length
	const grants = weights.map(() => ({ copper: 0, silver: 0, gold: 0, pellucidium: 0 }))
	const extras = { copper: 0, silver: 0, gold: 0, pellucidium: 0 }
	const pool = { ...totals }

	for (let d = 0; d < DENOM_ORDER.length; d++) {
		const denom = DENOM_ORDER[d]
		const available = pool[denom.key] || 0
		if (available <= 0 || totalShares <= 0) {
			extras[denom.key] = Math.max(0, available)
			continue
		}

		// Per-share amount (one full share)
		const perShare = available / totalShares
		let distributed = 0
		for (let i = 0; i < count; i++) {
			const amount = Math.floor(perShare * weights[i])
			grants[i][denom.key] = amount
			distributed += amount
		}

		let remainder = available - distributed
		if (remainder > 0 && denominate && denom.toLower > 0) {
			const next = DENOM_ORDER[d + 1]
			pool[next.key] = (pool[next.key] || 0) + remainder * denom.toLower
			remainder = 0
		}
		extras[denom.key] = remainder
	}

	return { grants, extras }
}

/**
 * Format a coin bag as a string like "3 gp, 5 sp".
 * @param {object} bag
 * @returns {string}
 */
export function formatCoins(bag) {
	const parts = []
	for (const d of DENOM_ORDER) {
		if (bag[d.key]) parts.push(`${bag[d.key]} ${d.abbr}`)
	}
	return parts.join(', ') || '0'
}

/**
 * Requested coins, never more than the stash holds and never negative.
 * @param {object} requested
 * @param {object} stash
 * @returns {object}
 */
export function capToStash(requested, stash) {
	const out = {}
	for (const { key } of DENOM_ORDER) out[key] = Math.max(0, Math.min(requested[key] || 0, stash[key] || 0))
	return out
}

/**
 * What an amount becomes after typing in its box: a number replaces it, "+40" or "-50" changes it.
 * @param {string} text
 * @param {number} current
 * @returns {number|null} Negative when more is taken than there is; null when the text isn't an amount
 */
export function typedAmount(text, current) {
	const typed = text.trim()
	if (!typed) return 0
	const [, sign, digits] = /^([+-]?)\s*(\d+)$/.exec(typed) ?? []
	if (!digits) return null
	return sign ? current + Number(sign + digits) : Number(digits)
}

/**
 * Each member's XP share of an amount, capped at the pool. XP is divided evenly between members
 * who earn it (townsfolk retainers with no XP share do not count), then their share % and bonus apply.
 * @param {object} args
 * @param {number} args.amount
 * @param {number} args.pool
 * @param {{basePct: number, bonusPct: number}[]} args.members
 * @returns {{ distributed: number, shares: number[] }} distributed: what leaves the pool (XP that can't be
 *   divided evenly stays in it)
 */
export function xpShares({ amount, pool, members }) {
	const offered = Math.max(0, Math.min(amount, pool))
	const headcount = members.filter(m => m.basePct > 0).length
	const perHead = headcount > 0 ? Math.floor(offered / headcount) : 0
	const shares = members.map(m => Math.floor(Math.floor(perHead * m.basePct / 100) * (100 + m.bonusPct) / 100))
	return { distributed: perHead * headcount, shares }
}

/**
 * The value of a coin bag in gold pieces.
 * @param {object} coins
 * @returns {number}
 */
export function coinsGold(coins) {
	return (coins.copper || 0) * 0.01 + (coins.silver || 0) * 0.1 + (coins.gold || 0) + (coins.pellucidium || 0) * 10
}

/** Gold pieces per coin, by item cost denomination. */
const GOLD_PER = { cp: 0.01, sp: 0.1, gp: 1, pp: 10 }

/**
 * What someone holds that hasn't been counted for XP yet: treasure items not marked banked, and
 * coin value above what's already banked.
 * @param {object} args
 * @param {object} args.coins
 * @param {number} args.bankedGold
 * @param {Iterable<object>} args.items - Every item they hold; only Treasure counts
 * @returns {{ coins: number, items: {name: string, gold: number}[], total: number }} In gold pieces
 */
export function newTreasure({ coins, bankedGold, items }) {
	const found = [...items].filter(i => i.type === 'Treasure' && !i.system.banked)
		.map(i => ({ name: i.name, gold: (i.system.cost || 0) * (i.system.quantity || 1) * (GOLD_PER[i.system.costDenomination || 'gp'] || 1) }))
	const newCoins = Math.max(0, coinsGold(coins) - (bankedGold || 0))
	return { coins: newCoins, items: found, total: newCoins + found.reduce((sum, i) => sum + i.gold, 0) }
}

/**
 * The banked (already awarded XP) gold value that moves with some coins: the moved coins carry
 * the source's banked fraction.
 * @param {object} args
 * @param {object} args.sourceCoins - The source's coins before the move
 * @param {number} args.sourceBanked - The source's bankedGold
 * @param {object} args.moved - The coins moved
 * @returns {number}
 */
export function carryBanked({ sourceCoins, sourceBanked, moved }) {
	const sourceGold = coinsGold(sourceCoins)
	if (sourceGold <= 0) return 0
	return coinsGold(moved) * Math.min(1, (sourceBanked || 0) / sourceGold)
}

/**
 * Why a take from a party is refused, or null if it may go ahead. The GM may always take.
 * @param {object} args
 * @returns {string|null} An i18n key
 */
export function validateTake({ playersMayTake, isGM, ownsTarget, available, requested }) {
	if (!isGM && !playersMayTake) return 'DOLMEN.Party.TakeDisabled'
	if (!isGM && !ownsTarget) return 'DOLMEN.Party.NotYourActor'
	if (!(requested > 0) || requested > available) return 'DOLMEN.Party.NotEnough'
	return null
}

/**
 * Whether a new move line should be added to the last chat message rather than a new card.
 * @param {object} [last] - The newest chat message
 * @param {{kind: string, userId: string, partyId: string}} move
 * @returns {boolean}
 */
export function mergeTarget(last, { kind, userId, partyId }) {
	const flag = last?.flags?.dolmenwood?.partyMove
	return !!flag && flag.kind === kind && flag.userId === userId && flag.partyId === partyId
}

/**
 * Whether a change to a party must be refused: only GMs change its system data and items, except the
 * notes, which players who own the party may write too.
 * @param {{isGM: boolean, changes: object}} args
 * @returns {boolean}
 */
export function partyChangeBlocked({ isGM, changes }) {
	if (isGM) return false
	return Object.entries(changes ?? {}).some(([key, value]) => {
		if (key === 'system') return Object.keys(value ?? {}).some(field => field !== 'description')
		return /^(-=|==)?system(\.|$)/.test(key) && key !== 'system.description'
	})
}

/**
 * A queue that runs async jobs one after another, so a party's stash is re-read only after the
 * previous move has finished writing. A failed job doesn't stop the next.
 * @returns {(job: () => Promise<any>) => Promise<any>}
 */
export function createSerialQueue() {
	let tail = Promise.resolve()
	return (job) => {
		const run = tail.then(job, job)
		tail = run.catch(() => {})
		return run
	}
}

// every party write on this client goes through this queue (moves, Divide Coins/XP, pool changes)
export const partyWrites = createSerialQueue()

/**
 * The default order of a party's members: by name, players first, then retainers, mounts and creatures.
 * @param {Actor[]} members
 * @param {string} [lang] - Language to sort names in
 * @returns {Actor[]} A new array
 */
export function sortMembers(members, lang) {
	const rank = a => (a.type === 'Adventurer' ? (a.system.retainer ? 1 : 0) : a.type === 'Horse' ? 2 : 3)
	return [...members].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, lang))
}

/**
 * Move a member before or after another.
 * @param {string[]} ids - The members in order
 * @param {string} id - The member to move
 * @param {string|null} targetId - The member to put it beside; null for the end of the list
 * @param {boolean} after
 * @returns {string[]}
 */
export function moveMember(ids, id, targetId, after) {
	if (id === targetId || !ids.includes(id)) return ids
	const rest = ids.filter(other => other !== id)
	const target = rest.indexOf(targetId)
	rest.splice(target < 0 ? rest.length : target + (after ? 1 : 0), 0, id)
	return rest
}
