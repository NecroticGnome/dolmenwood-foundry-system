/* global Hooks, game, ui */
import { partyChangeBlocked } from './party-rules.js'

/**
 * Only GMs change a party's system data (stash coins, XP pool, members, options) and its items.
 * Players who own a party can still write its notes, rename it, change its image and move its token. Player takes
 * and deposits are carried out by the active GM (see party-transfer.js).
 */
export function registerPartyGuard() {
	const refuse = () => {
		ui.notifications.warn('DOLMEN.Party.GMOnly', { localize: true })
		return false
	}
	Hooks.on('preUpdateActor', (actor, changes) => {
		if (actor.type === 'Party' && partyChangeBlocked({ isGM: game.user.isGM, changes })) return refuse()
	})
	for (const hook of ['preCreateItem', 'preUpdateItem', 'preDeleteItem']) {
		Hooks.on(hook, (item) => {
			if (item.parent?.type === 'Party' && !game.user.isGM) return refuse()
		})
	}
}
