import test from "node:test"
import assert from "node:assert/strict"
import { createGetMessagesHandler } from "../controllers/chat.controller.js"

const invokeHandler = async (handler, { userId = "user-1", conversationId = "conversation-1" } = {}) => {
    const response = {
        statusCode: 200,
        body: undefined,
        status(code) {
            this.statusCode = code
            return this
        },
        json(value) {
            this.body = value
            return this
        }
    }

    await handler({
        headers: userId ? { "x-user-id": userId } : {},
        params: { conversationId }
    }, response)

    return response
}

test("returns messages only after verifying conversation ownership", async () => {
    let ownershipQuery
    let messageQuery
    const history = [
        { role: "user", content: "First" },
        { role: "assistant", content: "Second" }
    ]
    const handler = createGetMessagesHandler({
        ConversationModel: {
            exists: async query => {
                ownershipQuery = query
                return { _id: "conversation-1" }
            }
        },
        MessageModel: {
            find: query => {
                messageQuery = query
                return {
                    sort: sort => {
                        assert.deepEqual(sort, { createdAt: 1, _id: 1 })
                        return Promise.resolve(history)
                    }
                }
            }
        }
    })

    const response = await invokeHandler(handler)

    assert.equal(response.statusCode, 200)
    assert.deepEqual(ownershipQuery, { _id: "conversation-1", userId: "user-1" })
    assert.deepEqual(messageQuery, { conversationId: "conversation-1" })
    assert.deepEqual(response.body, history)
})

test("returns 404 when the conversation does not belong to the requesting user", async () => {
    let messageQueryCalled = false
    const handler = createGetMessagesHandler({
        ConversationModel: { exists: async () => null },
        MessageModel: {
            find: () => {
                messageQueryCalled = true
                return { sort: async () => [] }
            }
        }
    })

    const response = await invokeHandler(handler, { userId: "different-user" })

    assert.equal(response.statusCode, 404)
    assert.deepEqual(response.body, { message: "Conversation not found." })
    assert.equal(messageQueryCalled, false)
})

test("rejects a missing user identity", async () => {
    let databaseCalled = false
    const handler = createGetMessagesHandler({
        ConversationModel: { exists: async () => { databaseCalled = true; return null } },
        MessageModel: { find: () => ({ sort: async () => [] }) }
    })

    const response = await invokeHandler(handler, { userId: "" })

    assert.equal(response.statusCode, 401)
    assert.equal(databaseCalled, false)
})

test("returns an empty array when an owned conversation has no messages", async () => {
    const handler = createGetMessagesHandler({
        ConversationModel: { exists: async () => ({ _id: "conversation-1" }) },
        MessageModel: { find: () => ({ sort: async () => [] }) }
    })

    const response = await invokeHandler(handler)

    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.body, [])
})
