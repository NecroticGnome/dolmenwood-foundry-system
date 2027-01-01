/* global game, ChatMessage */

// v13 and v14 names; v14's 'ic' posts rolls publicly
const PUBLIC_MODES = ['publicroll', 'public', 'ic']

/**
 * Create a chat message respecting the current roll mode setting.
 * Applies whisper/blind flags based on the core rollMode dropdown.
 * IMPORTANT: For blind rolls to work, pass evaluated Roll objects in `rolls` array.
 * @param {object} messageData - Data passed to ChatMessage.create()
 * @param {object} [options]
 * @param {boolean} [options.blind] - Force a blind roll, regardless of the user's roll mode
 * @param {boolean} [options.gmOnly] - Show a roll that would be public to the GMs only
 * @returns {Promise<ChatMessage>}
 */
export async function createChatMessage(messageData, { blind = false, gmOnly = false } = {}) {
	const isV14 = game.settings.settings.has('core.messageMode')
	let messageMode = blind
		? (isV14 ? 'blind' : 'blindroll')
		: game.settings.get('core', isV14 ? 'messageMode' : 'rollMode')
	if (gmOnly && PUBLIC_MODES.includes(messageMode)) messageMode = isV14 ? 'gm' : 'gmroll'
	if (!PUBLIC_MODES.includes(messageMode)) {
		delete messageData.style
	}
	const applyMode = ChatMessage.applyMode ?? ChatMessage.applyRollMode
	applyMode(messageData, messageMode)
	return ChatMessage.create(messageData)
}
