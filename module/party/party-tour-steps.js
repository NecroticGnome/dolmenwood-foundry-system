// Steps of the party sheet tour (see party-tour.js). `tab` is the sheet tab a step needs open.
const step = (id, key, rest = {}) => ({ id, title: `DOLMEN.Party.Tour.${key}Title`, content: `DOLMEN.Party.Tour.${key}`, ...rest })
const viewerStep = (id, key, selector) => step(id, key, { selector: `#dolmen-party-viewer${selector}`, tooltipDirection: 'LEFT' })

export const PARTY_TOUR_STEPS = [
	step('welcome', 'Welcome', { tab: 'members' }),
	step('members', 'Members', { tab: 'members', selector: '.party-members', tooltipDirection: 'UP' }),
	step('active', 'Active', { selector: '.party-header-status', tooltipDirection: 'DOWN' }),
	step('stash', 'Stash', { tab: 'stash', selector: '.stowed-items', tooltipDirection: 'LEFT' }),
	step('coins', 'Coins', { tab: 'stash', selector: '.vehicle-coins', tooltipDirection: 'RIGHT' }),
	step('share-coins', 'ShareCoins', { selector: '[data-action="divideCoins"]', tooltipDirection: 'DOWN' }),
	step('xp-pool', 'XPPool', { selector: '.party-xp-pool', tooltipDirection: 'RIGHT' }),
	step('treasure', 'Treasure', { selector: '[data-action="addTreasureXP"]', tooltipDirection: 'DOWN' }),
	step('share-xp', 'ShareXP', { selector: '[data-action="divideXP"]', tooltipDirection: 'DOWN' }),
	step('notes', 'Notes', { tab: 'notes', selector: '.tab-notes', tooltipDirection: 'UP' }),
	viewerStep('viewer', 'Viewer', ''),
	viewerStep('viewer-party', 'ViewerParty', ' .party-viewer-header'),
	viewerStep('viewer-card', 'ViewerCard', ' .party-member-card'),
	viewerStep('viewer-names', 'ViewerNames', ' .party-member-list'),
	viewerStep('viewer-divide', 'ViewerDivide', ' [data-control="divideXP"]'),
	viewerStep('viewer-add', 'ViewerAdd', ' [data-control="addSelected"]'),
	viewerStep('viewer-clear', 'ViewerClear', ' [data-control="clear"]'),
	viewerStep('viewer-open', 'ViewerOpen', ' [data-control="openSheet"]'),
	step('end', 'End')
]

/**
 * The party the tour shows: a wounded adventurer among its members, and gear, coins and XP to share.
 * @param {(key: string) => string} localize
 * @returns {{party: object, members: object[]}} Actor data
 */
export function examplePartyData(localize) {
	const name = key => localize(`DOLMEN.Party.Tour.Example.${key}`)
	const hp = (value, max) => ({ value, max })
	return {
		party: {
			name: name('Party'),
			type: 'Party',
			system: { xpPool: 450, coins: { copper: 30, silver: 85, gold: 120, pellucidium: 2 } },
			items: [
				{ name: name('Treasure'), type: 'Treasure', system: { cost: 100, quantity: 2 } },
				{ name: name('Gear'), type: 'Item' }
			]
		},
		members: [
			{ name: name('Adventurer'), type: 'Adventurer', system: { hp: hp(8, 8) } },
			{ name: name('Wounded'), type: 'Adventurer', system: { hp: hp(2, 7) } },
			{ name: name('Retainer'), type: 'Adventurer', system: { hp: hp(3, 5), retainer: true } },
			{ name: name('Horse'), type: 'Horse', system: { hp: hp(13, 13) } },
			{ name: name('Creature'), type: 'Creature', system: { hp: hp(6, 6) } }
		]
	}
}
