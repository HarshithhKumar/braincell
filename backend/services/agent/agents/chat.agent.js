import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages"
import { getModel } from "../config/llmModels.js"
import { getMemory } from "../config/memory.js"
import { deductCredits } from "../utils/deductCredits.js"
import { checkAgentLimit } from "../config/agentLimit.js"
import { ConversationHistoryError } from "../utils/getMessages.js"

export const chatAgent = async (state, dependencies = {}) => {
    const loadMemory = dependencies.getMemory || getMemory
    const resolveModel = dependencies.getModel || getModel
    const enforceLimit = dependencies.checkAgentLimit || checkAgentLimit
    const chargeCredits = dependencies.deductCredits || deductCredits

    try {
        await enforceLimit(state.userId, "chat")
        const llm = await resolveModel("chat")
        const history = await loadMemory(state.conversationId, state.userId, state.prompt)

        if (!Array.isArray(history)) {
            throw new ConversationHistoryError("Conversation history is unavailable. Please retry.", {
                code: "CONVERSATION_HISTORY_INVALID_RESPONSE"
            })
        }

        const searchContext = state.searchResults ? `
Web Search Results:

${JSON.stringify(state.searchResults)}

Answer the user using only the above search results.
` : ""

        const systemPrompt = `
You are Braincell, an intelligent AI assistant.

${searchContext}

If searchContext exists:
- Use search results to answer.
- Do not mention internal tools.

Rules:
- For simple questions, greetings, and short queries, respond naturally in plain text.
- For technical, educational, coding, or detailed topics, use clean Markdown.
- Use # for titles and ## for sections.
- Leave a blank line after headings.
- Use bullet points for lists.
- Use numbered lists for steps.
- Use fenced code blocks with language tags for code.
- Keep paragraphs short and readable.
- Never write headings and content on the same line.
- Never generate large walls of text.
`

        const messages = [new SystemMessage(systemPrompt)]

        history.forEach(msg => {
            if (msg.role === "user") messages.push(new HumanMessage(msg.content))
            if (msg.role === "assistant") messages.push(new AIMessage(msg.content))
        })

        messages.push(new HumanMessage(state.prompt))

        const response = await llm.invoke(messages)
        await chargeCredits(state.userId, "chat")

        return {
            ...state,
            aiResponse: response.content
        }
    } catch (error) {
        if (error instanceof ConversationHistoryError || error?.code?.startsWith("CONVERSATION_HISTORY_")) {
            throw error
        }

        console.error("chat agent failed", error)
        return {
            ...state,
            aiResponse: error?.data?.message || "Failed to generate chat."
        }
    }
}
