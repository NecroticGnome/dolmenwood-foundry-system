/**
 * Move the round-based effects of everyone in a combat by one round. Going back a round gives the
 * round back, but can't restore an effect that has already expired.
 * @param {Iterable<Combatant>} combatants - The combat's combatants
 * @param {number} direction - 1 for the next round, -1 for the previous one
 */
export async function tickRoundEffects(combatants, direction) {
	// a linked actor can have several combatants
	const actors = new Set(Array.from(combatants, c => c.actor).filter(Boolean))
	for (const actor of actors) {
		const toDelete = []
		const toUpdate = []
		for (const item of actor.items) {
			if (item.type !== 'Effect' || !item.system.enabled || item.system.duration !== 'rounds') continue
			const remaining = item.system.durationValue - direction
			if (remaining <= 0) toDelete.push(item.id)
			else toUpdate.push({ _id: item.id, 'system.durationValue': remaining })
		}
		if (toUpdate.length) await actor.updateEmbeddedDocuments('Item', toUpdate)
		if (toDelete.length) await actor.deleteEmbeddedDocuments('Item', toDelete)
	}
}
