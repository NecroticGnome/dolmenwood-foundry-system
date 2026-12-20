/* global foundry, ui */
import { partyWrites, typedAmount } from '../party/party-rules.js'

const isAmount = name => name === 'system.xpPool' || name?.startsWith('system.coins.')

/**
 * For actor sheets with coins: their boxes (and a party's XP pool) take "+40" and "-50" as well as a number.
 * Amounts are worked out from what was typed, and saved on their own.
 */
export const TypedAmountsMixin = Sheet => class extends Sheet {
	_onChangeForm(formConfig, event) {
		if (isAmount(event.target.name)) return this.#setAmount(event.target)
		super._onChangeForm(formConfig, event)
	}

	/** Leave the amounts out of everything else the form saves: the boxes may hold a "+40" by then. */
	_processFormData(event, form, formData) {
		for (const name of Object.keys(formData.object)) if (isAmount(name)) delete formData.object[name]
		return super._processFormData(event, form, formData)
	}

	/** Save a typed amount, counting from what the actor has by then. */
	#setAmount(input) {
		const { name, value } = input
		return partyWrites(async () => {
			const current = foundry.utils.getProperty(this.actor, name) || 0
			const amount = typedAmount(value, current)
			if (amount < 0) ui.notifications.warn('DOLMEN.Party.NotEnough', { localize: true })
			if (amount === null || amount < 0 || amount === current) input.value = current
			else await this.actor.update({ [name]: amount })
		})
	}
}
