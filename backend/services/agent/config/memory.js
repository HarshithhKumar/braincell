import redis from "../../../shared/redis/redis.js"
import { getMessages } from "../utils/getMessages.js"

const getMemoryKey = (conversationId, userId) => `messages:${userId}:${conversationId}`

export const getMemory = async (conversationId, userId, currentPrompt, dependencies = {}) => {
    if (!conversationId || !userId) {
        throw new Error("A user and conversation are required to load memory.")
    }

    const cache = dependencies.redis || redis
    const loadMessages = dependencies.getMessages || getMessages
    const key = getMemoryKey(conversationId, userId)
    const cached = await cache.get(key)

    if (cached) {
        try {
            const messages = JSON.parse(cached)
            if (Array.isArray(messages)) {
                return messages
            }
        } catch {
            // Discard malformed cache data and rebuild it from the chat service.
        }
        await cache.del(key)
    }

    let messages = await loadMessages(conversationId, userId)
    if (!Array.isArray(messages)) {
        throw new Error("Conversation history must be an array.")
    }

    // The agent controller persists the current user message before invoking
    // LangGraph. Remove that pending message from a cache-miss history because
    // chatAgent appends the current prompt to the model input itself.
    const lastMessage = messages[messages.length - 1]
    if (currentPrompt && lastMessage?.role === "user" && lastMessage.content === currentPrompt) {
        messages = messages.slice(0, -1)
    }

    await cache.set(key, JSON.stringify(messages), "EX", 24 * 60 * 60)
    return messages
}

export const addMessage = async (conversationId, userId, role, content, dependencies = {}) => {
    if (!conversationId || !userId) {
        throw new Error("A user and conversation are required to update memory.")
    }

    const cache = dependencies.redis || redis
    const key = getMemoryKey(conversationId, userId)
    const rawMessages = await cache.get(key)
    let messages = []

    if (rawMessages) {
        try {
            const parsed = JSON.parse(rawMessages)
            if (Array.isArray(parsed)) messages = parsed
        } catch {
            messages = []
        }
    }

    messages.push({ role, content })
    if (messages.length > 20) messages = messages.slice(-20)

    await cache.set(key, JSON.stringify(messages), "EX", 24 * 60 * 60)
}
