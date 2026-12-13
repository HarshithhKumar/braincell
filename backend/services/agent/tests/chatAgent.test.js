import test, { after } from "node:test"
import assert from "node:assert/strict"
import { ConversationHistoryError } from "../utils/getMessages.js"

process.env.GROQ_API_KEY ||= "test-key"
process.env.GOOGLE_API_KEY ||= "test-key"
process.env.OPENROUTER_API_KEY ||= "test-key"
process.env.REDIS_URL ||= "redis://127.0.0.1:6379"

const redis = (await import("../../../shared/redis/redis.js")).default
const { chatAgent } = await import("../agents/chat.agent.js")
const { getMemory } = await import("../config/memory.js")

after(() => {
    redis.disconnect()
})

test("does not generate an answer when conversation history retrieval fails", async () => {
    const historyError = new ConversationHistoryError(
        "Unable to load conversation history. Please try again.",
        { code: "CONVERSATION_HISTORY_UNAVAILABLE" }
    )
    let modelInvoked = false

    await assert.rejects(
        chatAgent(
            { userId: "user-1", conversationId: "conversation-1", prompt: "Continue" },
            {
                checkAgentLimit: async () => ({}),
                getModel: async () => ({
                    invoke: async () => {
                        modelInvoked = true
                        return { content: "should not be generated" }
                    }
                }),
                getMemory: async () => { throw historyError },
                deductCredits: async () => ({})
            }
        ),
        error => error === historyError
    )

    assert.equal(modelInvoked, false)
})

test("scopes Redis history by user and excludes the already-persisted current prompt on cache miss", async () => {
    const values = new Map()
    let requestedKey
    const fakeRedis = {
        get: async key => {
            requestedKey = key
            return values.get(key) || null
        },
        set: async (key, value) => values.set(key, value),
        del: async key => values.delete(key)
    }
    const storedHistory = [
        { role: "user", content: "Earlier question" },
        { role: "assistant", content: "Earlier answer" },
        { role: "user", content: "Current question" }
    ]

    const result = await getMemory(
        "conversation-1",
        "user-42",
        "Current question",
        {
            redis: fakeRedis,
            getMessages: async (conversationId, userId) => {
                assert.equal(conversationId, "conversation-1")
                assert.equal(userId, "user-42")
                return storedHistory
            }
        }
    )

    assert.equal(requestedKey, "messages:user-42:conversation-1")
    assert.deepEqual(result, storedHistory.slice(0, -1))
    assert.deepEqual(JSON.parse(values.get(requestedKey)), storedHistory.slice(0, -1))
})
