import assert from "node:assert/strict"
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai"

const apiKey=process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
if(!apiKey){
    throw new Error("Set GOOGLE_API_KEY or GEMINI_API_KEY to run the optional Gemini smoke test.")
}

const embeddings=new GoogleGenerativeAIEmbeddings({
    model:"gemini-embedding-001",
    apiKey
})
const vector=await embeddings.embedQuery("Braincell Gemini embedding smoke test.")
assert.ok(Array.isArray(vector) && vector.length>0,"Gemini returned no embedding vector.")
assert.ok(vector.every(Number.isFinite),"Gemini returned a non-numeric embedding vector.")
console.log(`Gemini embedding smoke test passed (${vector.length} dimensions).`)
