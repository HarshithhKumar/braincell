import dotenv from "dotenv"
dotenv.config()
import { ChatGroq } from "@langchain/groq"
import { ChatGoogleGenerativeAI } from "@langchain/google-genai"
import { ChatOpenRouter } from "@langchain/openrouter";

let groq
let gemini
let openrouter

const getGroq=()=>groq ||= new ChatGroq({
    model:"openai/gpt-oss-120b"
})

const getGemini=()=>gemini ||= new ChatGoogleGenerativeAI({
    model:"gemini-2.5-flash",
    apiKey:process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
})

const getOpenRouter=()=>openrouter ||= new ChatOpenRouter({
    model:"deepseek/deepseek-chat",
    temperature:0,
    maxTokens:2500
})


export const getModel=async (agent)=>{
    switch (agent) {
        case "chat":
            return getGroq();
        case "search" :    
           return getGroq();
        case "coding": 
           return getOpenRouter();
        case "imageAnalyzer": 
           return getGemini();
    
        default:
            return getGroq();
    }
}

