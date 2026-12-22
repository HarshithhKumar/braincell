import assert from "node:assert/strict"
import test from "node:test"
import { embeddings } from "../config/embeddings.js"

test("Gemini embeddings can be imported without credentials and fail only when used",()=>{
    const originalGoogleApiKey=process.env.GOOGLE_API_KEY
    const originalGeminiApiKey=process.env.GEMINI_API_KEY
    delete process.env.GOOGLE_API_KEY
    delete process.env.GEMINI_API_KEY

    try{
        assert.throws(
            ()=>embeddings.embedQuery("offline test"),
            /Gemini embeddings require GOOGLE_API_KEY or GEMINI_API_KEY/
        )
    }finally{
        if(originalGoogleApiKey===undefined){
            delete process.env.GOOGLE_API_KEY
        }else{
            process.env.GOOGLE_API_KEY=originalGoogleApiKey
        }
        if(originalGeminiApiKey===undefined){
            delete process.env.GEMINI_API_KEY
        }else{
            process.env.GEMINI_API_KEY=originalGeminiApiKey
        }
    }
})
