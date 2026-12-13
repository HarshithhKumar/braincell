import test, { after } from "node:test"
import assert from "node:assert/strict"
import { ConversationHistoryError } from "../utils/getMessages.js"

process.env.GROQ_API_KEY ||= "test-key"
process.env.GOOGLE_API_KEY ||= "test-key"
process.env.OPENROUTER_API_KEY ||= "test-key"
process.env.REDIS_URL ||= "redis://127.0.0.1:6379"

const redis = (await import("../../../shared/redis/redis.js")).default
const { chatAgent } = await import("../agents/chat.agent.js")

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
