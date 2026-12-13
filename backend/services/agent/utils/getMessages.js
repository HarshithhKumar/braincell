import axios from "axios"

export class ConversationHistoryError extends Error {
    constructor(message, { status = 502, code = "CONVERSATION_HISTORY_UNAVAILABLE", cause } = {}) {
        super(message, { cause })
        this.name = "ConversationHistoryError"
        this.status = status
        this.code = code
        this.data = {
            success: false,
            message
        }
    }
}

export const getMessages = async (conversationId, userId, httpClient = axios) => {
    if (!conversationId || !userId) {
        throw new ConversationHistoryError("Authentication and a conversation are required.", {
            status: 401,
            code: "CONVERSATION_HISTORY_UNAUTHORIZED"
        })
    }

    try {
        const { data } = await httpClient.get(
            `${process.env.CHAT_SERVICE}/get-messages/${encodeURIComponent(conversationId)}`,
            { headers: { "x-user-id": userId } }
        )

        if (!Array.isArray(data)) {
            throw new ConversationHistoryError("The chat service returned an invalid conversation history.", {
                code: "CONVERSATION_HISTORY_INVALID_RESPONSE"
            })
        }

        return data
    } catch (error) {
        if (error instanceof ConversationHistoryError) {
            throw error
        }

        const upstreamStatus = error.response?.status
        const status = upstreamStatus === 401 ? 401 : upstreamStatus === 404 ? 404 : 502
        const message = status === 404
            ? "Conversation not found."
            : status === 401
                ? "Authentication is required to load this conversation."
                : "Unable to load conversation history. Please try again."

        throw new ConversationHistoryError(message, {
            status,
            code: status === 404
                ? "CONVERSATION_HISTORY_NOT_FOUND"
                : status === 401
                    ? "CONVERSATION_HISTORY_UNAUTHORIZED"
                    : "CONVERSATION_HISTORY_UNAVAILABLE",
            cause: error
        })
    }
}
