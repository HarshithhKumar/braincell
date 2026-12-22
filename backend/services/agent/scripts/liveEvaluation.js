import "dotenv/config"
import { randomUUID } from "node:crypto"
import { performance } from "node:perf_hooks"
import mongoose from "mongoose"
import { Document } from "@langchain/core/documents"
import { QdrantVectorStore } from "@langchain/qdrant"
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai"
import DocumentModelSchema from "../models/document.model.js"
import DocumentChunkModelSchema from "../models/documentChunk.model.js"
import { ragConfig } from "../config/rag.js"
import { chunkPages } from "../rag/chunking.js"
import { buildLlmReranker, createHybridRetriever } from "../rag/retrieval.js"
import {
    calculateCitationMetrics,
    calculateRetrievalMetrics,
    summarizeLatency
} from "./evaluationMetrics.js"
import { configurations, topK } from "./benchmarkConfig.js"

const evaluationDatabasePrefix="braincell_rag_eval_"
const evaluationCollectionPrefix="braincell_rag_eval_"

const mongoDatabaseName=(uri)=>{
    const parsed=new URL(uri)
    return decodeURIComponent(parsed.pathname.replace(/^\/+/,"").split("/")[0] || "")
}

const candidateFromVector=(document)=>({
    id:document.metadata?.chunkId || document.id,
    documentId:document.metadata?.documentId,
    filename:document.metadata?.filename,
    pageNumbers:document.metadata?.pageNumbers || [],
    pageContent:document.pageContent
})

const logicalDocumentId=(documentId,strategy)=>
    String(documentId).replace(`${strategy}:`,"")

const publicChunk=(candidate,rank,strategy)=>({
    rank,
    chunkId:candidate.id,
    documentId:logicalDocumentId(candidate.documentId,strategy),
    filename:candidate.filename,
    pageNumbers:candidate.pageNumbers,
    score:candidate.rrfScore ?? candidate.score ?? null,
    passage:candidate.pageContent
})

const uniqueDocumentIds=(ranked,strategy)=>[
    ...new Set(ranked.map(candidate=>
        logicalDocumentId(candidate.documentId,strategy)
    ))
].slice(0,topK)

const skip=(reason)=>({
    status:"skipped",
    reason,
    results:{},
    models:{
        embeddings:"Gemini gemini-embedding-001 (not called)",
        reranker:"Configured pdf-rag chat model (not called)"
    },
    faithfulness:{
        status:"not_measured",
        evaluator:"Live evaluation did not run."
    },
    tokenUsage:{
        status:"unavailable",
        reason:"No live provider calls were made."
    },
    estimatedModelCost:{
        status:"unavailable",
        reason:"No live provider calls were made."
    }
})

const validateSettings=()=>{
    const required={
        RAG_EVAL_MONGODB_URI:process.env.RAG_EVAL_MONGODB_URI,
        RAG_EVAL_QDRANT_COLLECTION:process.env.RAG_EVAL_QDRANT_COLLECTION,
        GOOGLE_API_KEY:process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY,
        QDRANT_URL:process.env.QDRANT_URL,
        GROQ_API_KEY:process.env.GROQ_API_KEY
    }
    const missing=Object.entries(required)
        .filter(([,value])=>!value)
        .map(([name])=>name)
    if(missing.length){
        return {reason:`Missing live requirements: ${missing.join(", ")}.`}
    }

    let database
    let productionDatabase
    try{
        database=mongoDatabaseName(required.RAG_EVAL_MONGODB_URI)
        productionDatabase=process.env.MONGODB_URI
            ? mongoDatabaseName(process.env.MONGODB_URI)
            : null
    }catch{
        return {reason:"RAG_EVAL_MONGODB_URI is not a valid MongoDB URI."}
    }
    if(!database.startsWith(evaluationDatabasePrefix) ||
        database===productionDatabase){
        return {
            reason:`Refusing live evaluation: the MongoDB database must be a dedicated ${evaluationDatabasePrefix}* database distinct from MONGODB_URI.`
        }
    }

    const collection=required.RAG_EVAL_QDRANT_COLLECTION
    if(!collection.startsWith(evaluationCollectionPrefix) ||
        collection===ragConfig.collectionName){
        return {
            reason:`Refusing live evaluation: RAG_EVAL_QDRANT_COLLECTION must be a dedicated ${evaluationCollectionPrefix}* collection distinct from the configured RAG collection.`
        }
    }
    try{
        const qdrantUrl=new URL(required.QDRANT_URL)
        if(!["http:","https:"].includes(qdrantUrl.protocol)){
            return {reason:"QDRANT_URL must use HTTP or HTTPS."}
        }
    }catch{
        return {reason:"QDRANT_URL is not a valid URL."}
    }
    return {
        database,
        collection,
        mongoUri:required.RAG_EVAL_MONGODB_URI
    }
}

const qdrantHeaders=()=>{
    const headers={"content-type":"application/json"}
    if(process.env.QDRANT_API_KEY){
        headers["api-key"]=process.env.QDRANT_API_KEY
    }
    return headers
}

const checkCollectionIsAbsent=async (url,collection)=>{
    const response=await fetch(
        `${url.origin}/collections/${encodeURIComponent(collection)}`,
        {headers:qdrantHeaders(),signal:AbortSignal.timeout(10000)}
    )
    if(response.status===404) return
    if(response.ok){
        throw new Error("The dedicated evaluation Qdrant collection already exists; refusing to reuse or delete it.")
    }
    throw new Error(`Could not check the evaluation Qdrant collection (HTTP ${response.status}).`)
}

const cleanupCollection=async (url,collection)=>{
    const response=await fetch(
        `${url.origin}/collections/${encodeURIComponent(collection)}`,
        {
            method:"DELETE",
            headers:qdrantHeaders(),
            signal:AbortSignal.timeout(10000)
        }
    )
    if(!response.ok && response.status!==404){
        throw new Error(`Qdrant evaluation collection cleanup failed (HTTP ${response.status}).`)
    }
}

export const evaluateLive=async (dataset)=>{
    const settings=validateSettings()
    if(settings.reason) return skip(settings.reason)

    const qdrantUrl=new URL(process.env.QDRANT_URL)
    const embeddings=new GoogleGenerativeAIEmbeddings({
        model:"gemini-embedding-001",
        apiKey:process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
    })
    const runId=randomUUID().replace(/-/g,"")
    let connection
    let evaluationCollectionCreated=false
    let evaluationDatabaseOpened=false
    let fatalError
    let result
    const cleanupErrors=[]
    try{
        await checkCollectionIsAbsent(qdrantUrl,settings.collection)
        connection=await mongoose.createConnection(settings.mongoUri,{
            serverSelectionTimeoutMS:5000
        }).asPromise()
        await connection.db.admin().command({ping:1})
        const existingCollections=await connection.db.listCollections().toArray()
        if(existingCollections.length>0){
            throw new Error("The dedicated evaluation MongoDB database is not empty; refusing to reuse or delete it.")
        }
        evaluationDatabaseOpened=true

        const EvaluationDocument=connection.model(
            "RagDocument",
            DocumentModelSchema.schema
        )
        const EvaluationChunk=connection.model(
            "RagDocumentChunk",
            DocumentChunkModelSchema.schema
        )
        await Promise.all([EvaluationDocument.init(),EvaluationChunk.init()])

        const vectorDimension=(await embeddings.embedQuery(
            "Braincell isolated RAG benchmark vector dimension probe"
        )).length
        const createResponse=await fetch(
            `${qdrantUrl.origin}/collections/${encodeURIComponent(settings.collection)}`,
            {
                method:"PUT",
                headers:qdrantHeaders(),
                body:JSON.stringify({
                    vectors:{size:vectorDimension,distance:"Cosine"}
                }),
                signal:AbortSignal.timeout(15000)
            }
        )
        if(!createResponse.ok){
            throw new Error(`Could not create isolated Qdrant collection (HTTP ${createResponse.status}).`)
        }
        evaluationCollectionCreated=true
        const vectorStore=await QdrantVectorStore.fromExistingCollection(
            embeddings,
            {
                url:qdrantUrl.origin,
                apiKey:process.env.QDRANT_API_KEY,
                collectionName:settings.collection
            }
        )

        const records=[]
        const vectorDocuments=[]
        const usersByStrategy={}
        for(const strategy of ["fixed","semantic"]){
            const userId=`braincell-rag-eval-${runId}-${strategy}`
            usersByStrategy[strategy]=userId
            for(const document of dataset.documents){
                const documentId=`${strategy}:${document.documentId}`
                const chunks=await chunkPages(document.pages,{
                    strategy,
                    chunkSize:ragConfig.chunkSize,
                    chunkOverlap:ragConfig.chunkOverlap,
                    semanticThreshold:ragConfig.semanticThreshold,
                    embedTexts:texts=>embeddings.embedDocuments(texts)
                })
                const contentHash=`${runId}:${strategy}:${document.documentId}`
                await EvaluationDocument.create({
                    documentId,
                    userId,
                    filename:document.filename,
                    contentHash,
                    pageCount:document.pages.length,
                    chunkCount:chunks.length,
                    chunkingStrategy:strategy,
                    processingStatus:"ready",
                    processingToken:null
                })
                chunks.forEach((chunk,index)=>{
                    const chunkId=`${runId}-${strategy}-${document.documentId}-${index}`
                    const record={
                        chunkId,
                        documentId,
                        userId,
                        processingToken:runId,
                        filename:document.filename,
                        content:chunk.pageContent,
                        pageNumbers:chunk.metadata.pageNumbers,
                        chunkIndex:index
                    }
                    records.push(record)
                    vectorDocuments.push(new Document({
                        id:chunkId,
                        pageContent:chunk.pageContent,
                        metadata:{
                            chunkId,
                            documentId,
                            userId,
                            processingToken:runId,
                            filename:document.filename,
                            pageNumbers:chunk.metadata.pageNumbers,
                            chunkIndex:index,
                            processingStatus:"ready"
                        }
                    }))
                })
            }
        }
        await EvaluationChunk.insertMany(records)
        await vectorStore.addDocuments(
            vectorDocuments,
            {ids:vectorDocuments.map(document=>document.id)}
        )

        const activeConfig={
            ...ragConfig,
            collectionName:settings.collection,
            topK,
            rerankLimit:6
        }
        const storeFactory=async ()=>vectorStore
        const reranker=buildLlmReranker(async agent=>{
            const {getModel}=await import("../config/llmModels.js")
            return getModel(agent)
        })
        let rerankerSucceeded=false
        const trackedReranker=async (candidates,query)=>{
            const ranked=await reranker(candidates,query)
            const candidateIds=new Set(candidates.map(candidate=>candidate.id))
            if(!Array.isArray(ranked) || ranked.length===0 ||
                ranked.some(candidate=>!candidateIds.has(candidate.id))){
                throw new Error("Configured reranker returned invalid candidates.")
            }
            rerankerSucceeded=true
            return ranked
        }
        const results={}
        for(const configuration of configurations){
            const strategy=configuration.chunking
            const userId=usersByStrategy[strategy]
            const readyDocuments=await EvaluationDocument.find({
                userId,
                processingStatus:"ready"
            }).select("documentId").lean()
            const documentIds=readyDocuments.map(document=>document.documentId)
            const hybridRetriever=configuration.retrieval==="hybrid"
                ? createHybridRetriever({
                    DocumentModel:EvaluationDocument,
                    ChunkModel:EvaluationChunk,
                    vectorStoreFactory:storeFactory,
                    reranker:configuration.reranking?trackedReranker:undefined,
                    config:activeConfig
                })
                : null
            const perQuery=[]
            const latencySamples=[]
            for(const query of dataset.queries){
                rerankerSucceeded=false
                const started=performance.now()
                let ranked
                if(configuration.retrieval==="dense"){
                    const vectorFilter={
                        must:[
                            {key:"metadata.userId",match:{value:userId}},
                            {key:"metadata.processingStatus",match:{value:"ready"}},
                            {key:"metadata.documentId",match:{any:documentIds}}
                        ]
                    }
                    const matches=await vectorStore.similaritySearch(
                        query.query,
                        topK,
                        vectorFilter
                    )
                    ranked=matches.map(candidateFromVector)
                }else{
                    const retrieved=await hybridRetriever({
                        query:query.query,
                        userId
                    })
                    ranked=configuration.reranking
                        ? retrieved.ranked
                        : retrieved.fused
                }
                if(configuration.reranking && !rerankerSucceeded){
                    throw new Error("Configured live reranker did not complete successfully.")
                }
                const latencyMs=performance.now()-started
                latencySamples.push(latencyMs)
                perQuery.push({
                    queryId:query.queryId,
                    query:query.query,
                    category:query.category,
                    answerable:query.relevantDocumentIds.length>0,
                    relevantDocumentIds:query.relevantDocumentIds,
                    supportingReferences:query.supportingReferences,
                    retrievedDocumentIds:uniqueDocumentIds(ranked,strategy),
                    retrievedChunks:ranked
                        .slice(0,topK)
                        .map((candidate,index)=>publicChunk(candidate,index+1,strategy)),
                    latencyMs:Number(latencyMs.toFixed(4))
                })
            }
            results[configuration.id]={
                configuration,
                metrics:calculateRetrievalMetrics(
                    perQuery,
                    dataset.queries,
                    topK
                ),
                citationMetrics:calculateCitationMetrics(
                    perQuery,
                    dataset.queries,
                    topK
                ),
                latency:summarizeLatency(latencySamples),
                perQuery
            }
        }

        let faithfulness={
            status:"not_measured",
            evaluator:"Optional. Set RAG_EVAL_FAITHFULNESS=llm-judge to generate answers with the configured pdf-rag model and judge whether each factual claim is supported by its retrieved passages."
        }
        if(process.env.RAG_EVAL_FAITHFULNESS==="llm-judge"){
            const {evaluateFaithfulness}=await import("./liveFaithfulness.js")
            faithfulness=await evaluateFaithfulness(
                dataset,
                results["fixed-hybrid-reranked"].perQuery,
                async agent=>{
                    const {getModel}=await import("../config/llmModels.js")
                    return getModel(agent)
                }
            )
        }

        result={
            status:"measured",
            results,
            models:{
                embeddings:"Google Gemini gemini-embedding-001 via @langchain/google-genai",
                vectorRetrieval:"QdrantVectorStore against the isolated evaluation collection",
                keywordRetrieval:"MongoDB $text index against the isolated evaluation database",
                reranker:"Configured buildLlmReranker(getModel), resolved to Groq openai/gpt-oss-120b by the current pdf-rag model configuration",
                chunking:"Production chunkPages"
            },
            chunkingParameters:{
                chunkSize:ragConfig.chunkSize,
                chunkOverlap:ragConfig.chunkOverlap,
                semanticThreshold:ragConfig.semanticThreshold
            },
            faithfulness,
            tokenUsage:{
                status:"unavailable",
                reason:"The configured retriever/reranker interfaces do not expose sufficiently reliable per-query provider usage for the full benchmark."
            },
            estimatedModelCost:{
                status:"unavailable",
                reason:"Reliable provider token usage and a provider-specific pricing snapshot were not available."
            }
        }
    }catch(error){
        fatalError=error
    }finally{
        if(evaluationCollectionCreated){
            try{
                await cleanupCollection(qdrantUrl,settings.collection)
            }catch(error){
                cleanupErrors.push(error)
            }
        }
        if(connection){
            if(evaluationDatabaseOpened){
                try{
                    if(!settings.database.startsWith(evaluationDatabasePrefix)){
                        throw new Error("Refusing to drop a non-evaluation MongoDB database.")
                    }
                    await connection.dropDatabase()
                }catch(error){
                    cleanupErrors.push(error)
                }
            }
            try{
                await connection.close()
            }catch(error){
                cleanupErrors.push(error)
            }
        }
    }
    if(fatalError || cleanupErrors.length){
        throw new AggregateError(
            [fatalError,...cleanupErrors].filter(Boolean),
            "Live evaluation failed; isolated-resource cleanup was attempted."
        )
    }
    return result
}
