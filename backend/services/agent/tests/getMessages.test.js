import test from "node:test"
import assert from "node:assert/strict"
import { getMessages, ConversationHistoryError } from "../utils/getMessages.js"

process.env.CHAT_SERVICE = "http://chat.test"

test("retrieves history using the authenticated user header", async () => {
    let request
    const expected = [{ role: "user", content: "Hello" }]
    const client = {
        get: async (url, options) => {
            request = { url, options }
            return { data: expected }
        }
    }

    const result = await getMessages("conversation-1", "user-1", client)

    assert.deepEqual(result, expected)
    assert.equal(request.url, "http://chat.test/get-messages/conversation-1")
    assert.equal(request.options.headers["x-user-id"], "user-1")
})

test("returns an empty array for a conversation with no messages", async () => {
    const client = { get: async () => ({ data: [] }) }
    assert.deepEqual(await getMessages("conversation-1", "user-1", client), [])
})

test("maps an ownership failure to a safe not-found error", async () => {
    const client = {
        get: async () => {
            const error = new Error("upstream detail must not leak")
            error.response = { status: 404, data: { message: "private detail" } }
            throw error
        }
    }

    await assert.rejects(
        getMessages("conversation-1", "user-2", client),
        error => error instanceof ConversationHistoryError
            && error.status === 404
            && error.code === "CONVERSATION_HISTORY_NOT_FOUND"
            && error.message === "Conversation not found."
    )
})

test("maps an upstream outage to a safe gateway error", async () => {
    const client = {
        get: async () => {
            const error = new Error("provider secret")
            error.response = { status: 503 }
            throw error
        }
    }

    await assert.rejects(
        getMessages("conversation-1", "user-1", client),
        error => error instanceof ConversationHistoryError
            && error.status === 502
            && error.message === "Unable to load conversation history. Please try again."
    )
})

test("rejects missing user identity before making an upstream request", async () => {
    let called = false
    const client = { get: async () => { called = true; return { data: [] } } }

    await assert.rejects(
        getMessages("conversation-1", "", client),
        error => error.status === 401
    )
    assert.equal(called, false)
})
