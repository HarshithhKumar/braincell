import { QdrantVectorStore } from "@langchain/qdrant";
import { embeddings } from "./embeddings.js";
import { ragConfig } from "./rag.js"
import dotenv from "dotenv"
dotenv.config()

const qdrantConfig=()=>({
        url: process.env.QDRANT_URL,
        apiKey:process.env.QDRANT_API_KEY,
        collectionName:ragConfig.collectionName
})

export const getVectorStore=async ()=>{
    return QdrantVectorStore.fromExistingCollection(embeddings,qdrantConfig())
}
