import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import dotenv from "dotenv"
dotenv.config()

let provider
let providerApiKey

const getProvider=()=>{
  const apiKey=process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
  if(!apiKey){
    throw new Error("Gemini embeddings require GOOGLE_API_KEY or GEMINI_API_KEY.")
  }
  if(!provider || providerApiKey!==apiKey){
    provider=new GoogleGenerativeAIEmbeddings({
      apiKey,
      model:"gemini-embedding-001"
    })
    providerApiKey=apiKey
  }
  return provider
}

export const embeddings={
  embedDocuments(texts){
    return getProvider().embedDocuments(texts)
  },
  embedQuery(text){
    return getProvider().embedQuery(text)
  }
}
