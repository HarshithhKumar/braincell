import DocumentModel from "../models/document.model.js"
import DocumentChunkModel from "../models/documentChunk.model.js"
import { getModel } from "../config/llmModels.js"
import { getVectorStore } from "../config/vectorDb.js"
import { ragConfig } from "../config/rag.js"
import { checkAgentLimit } from "../config/agentLimit.js"
import { deductCredits } from "../utils/deductCredits.js"
import { answerFromDocuments } from "./answer.js"
import { createDocumentService } from "./documentService.js"
import { httpError } from "./errors.js"
import { buildLlmReranker, createHybridRetriever } from "./retrieval.js"

export const documentService=createDocumentService({
    DocumentModel,
    ChunkModel:DocumentChunkModel,
    vectorStoreFactory:getVectorStore
})

const retrieve=createHybridRetriever({
    DocumentModel,
    ChunkModel:DocumentChunkModel,
    vectorStoreFactory:getVectorStore,
    reranker:buildLlmReranker(getModel),
    config:ragConfig
})

export const queryDocumentLibrary=async ({query,userId,checkRateLimit=true})=>{
    if(typeof userId!=="string" || !userId.trim()){
        throw httpError(401,"Authentication is required.")
    }
    if(checkRateLimit){
        await checkAgentLimit(userId,"pdf")
    }
    const {ranked}=await retrieve({query,userId})
    const result=await answerFromDocuments(query,ranked,{getModel})
    if(ranked.length>0){
        await deductCredits(userId,"pdf")
    }
    return {...result,retrievalCount:ranked.length}
}
