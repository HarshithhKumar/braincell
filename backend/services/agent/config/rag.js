import dotenv from "dotenv"

dotenv.config()

const integerSetting=(name,fallback,min,max)=>{
    const value=Number.parseInt(process.env[name] || "",10)
    if(!Number.isFinite(value) || value<min || value>max){
        return fallback
    }
    return value
}

const numberSetting=(name,fallback,min,max)=>{
    const value=Number.parseFloat(process.env[name] || "")
    if(!Number.isFinite(value) || value<min || value>max){
        return fallback
    }
    return value
}

const chunkSize=integerSetting("RAG_CHUNK_SIZE",1000,100,10000)

export const ragConfig={
    collectionName:process.env.RAG_QDRANT_COLLECTION || "braincell_documents",
    chunkSize,
    chunkOverlap:Math.min(
        integerSetting("RAG_CHUNK_OVERLAP",200,0,5000),
        chunkSize-1
    ),
    semanticThreshold:numberSetting("RAG_SEMANTIC_THRESHOLD",0.58,-1,1),
    topK:integerSetting("RAG_TOP_K",8,1,50),
    rerankLimit:integerSetting("RAG_RERANK_LIMIT",6,1,30),
    contextBudget:integerSetting("RAG_CONTEXT_BUDGET_CHARS",12000,500,50000),
    rrfConstant:integerSetting("RAG_RRF_CONSTANT",60,1,1000),
    maxFilesPerUpload:integerSetting("RAG_MAX_FILES_PER_UPLOAD",5,1,10),
    processingLockMs:integerSetting("RAG_PROCESSING_LOCK_MS",15*60*1000,60*1000,24*60*60*1000)
}
