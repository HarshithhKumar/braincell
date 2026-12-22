import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import mongoose from "mongoose"
import PDFDocument from "pdfkit"
import { Document } from "@langchain/core/documents"
import { QdrantVectorStore } from "@langchain/qdrant"
import DocumentModel from "../../models/document.model.js"
import DocumentChunkModel from "../../models/documentChunk.model.js"
import { ragConfig } from "../../config/rag.js"
import { createDocumentService, qdrantUserFilter } from "../../rag/documentService.js"
import { createHybridRetriever } from "../../rag/retrieval.js"

const runId=randomUUID().replace(/-/g,"")
const mongoHost=process.env.RAG_IT_MONGO_HOST || "127.0.0.1"
const mongoPort=Number(process.env.RAG_IT_MONGO_PORT || 27017)
const qdrantUrl=new URL(process.env.RAG_IT_QDRANT_URL || "http://127.0.0.1:6333")
const mongoDatabase=`braincell_rag_it_${runId}`
const qdrantCollection=`braincell_rag_it_${runId}`
const mongoUri=`mongodb://${mongoHost.includes(":")?`[${mongoHost}]`:mongoHost}:${mongoPort}/${mongoDatabase}`
const localHosts=new Set(["127.0.0.1","localhost","::1"])

const vectorSize=32
const deterministicEmbedding=(text)=>{
    const vector=Array(vectorSize).fill(0)
    const tokens=String(text).toLowerCase().match(/[a-z0-9]+/g) || []
    for(const token of tokens){
        let hash=2166136261
        for(let index=0;index<token.length;index++){
            hash^=token.charCodeAt(index)
            hash=Math.imul(hash,16777619)
        }
        vector[(hash>>>0)%vectorSize]++
    }
    const magnitude=Math.sqrt(vector.reduce((sum,value)=>sum+value*value,0)) || 1
    return vector.map(value=>value/magnitude)
}

const deterministicEmbeddings={
    async embedDocuments(texts){
        return texts.map(deterministicEmbedding)
    },
    async embedQuery(text){
        return deterministicEmbedding(text)
    }
}

const config={
    ...ragConfig,
    collectionName:qdrantCollection,
    chunkSize:1200,
    chunkOverlap:100,
    processingLockMs:1000,
    topK:10,
    rerankLimit:10,
    rrfConstant:60
}

let tempDirectory
let qdrantCollectionCreated=false
let documentService
let vectorStoreFactory

const wait=(milliseconds)=>new Promise(resolve=>setTimeout(resolve,milliseconds))

const waitForMongo=async (timeoutMs)=>{
    const deadline=Date.now()+timeoutMs
    let lastError
    while(Date.now()<deadline){
        try{
            await mongoose.connect(mongoUri,{serverSelectionTimeoutMS:1500})
            await mongoose.connection.db.admin().command({ping:1})
            return
        }catch(error){
            lastError=error
            await mongoose.disconnect().catch(()=>{})
            await wait(500)
        }
    }
    throw new Error(`MongoDB did not become ready at ${mongoHost}:${mongoPort}: ${lastError?.message}`)
}

const waitForQdrant=async (timeoutMs)=>{
    const deadline=Date.now()+timeoutMs
    let lastError
    while(Date.now()<deadline){
        try{
            const response=await fetch(`${qdrantUrl.origin}/readyz`,{
                signal:AbortSignal.timeout(1500)
            })
            if(response.ok) return
            lastError=new Error(`Qdrant readiness returned HTTP ${response.status}`)
        }catch(error){
            lastError=error
        }
        await wait(500)
    }
    throw new Error(`Qdrant did not become ready at ${qdrantUrl.origin}: ${lastError?.message}`)
}

const createPdfBuffer=async (pages)=>{
    const pdf=new PDFDocument({autoFirstPage:false,compress:false})
    const chunks=[]
    pdf.on("data",chunk=>chunks.push(chunk))
    const ended=once(pdf,"end")
    for(const text of pages){
        pdf.addPage()
        pdf.fontSize(12).text(text)
    }
    pdf.end()
    await ended
    return Buffer.concat(chunks)
}

const createUpload=async (buffer,filename)=>{
    const filePath=path.join(tempDirectory,`${randomUUID()}.pdf`)
    await writeFile(filePath,buffer)
    return {path:filePath,originalname:filename,mimetype:"application/pdf"}
}

const createService=(ChunkModel=DocumentChunkModel)=>createDocumentService({
    DocumentModel,
    ChunkModel,
    vectorStoreFactory,
    embedTexts:texts=>deterministicEmbeddings.embedDocuments(texts),
    config,
    logger:{error(message,error){console.error(message,error)}}
})

const directVectorSearch=async (query,userId,documentIds)=>{
    const store=await vectorStoreFactory()
    return store.similaritySearch(
        query,
        10,
        qdrantUserFilter(userId,documentIds)
    )
}

if(!localHosts.has(mongoHost.toLowerCase()) &&
    !["mongo","mongodb"].includes(mongoHost.toLowerCase())){
    throw new Error("RAG_IT_MONGO_HOST must refer to a local integration-test service.")
}
if(!localHosts.has(qdrantUrl.hostname.toLowerCase()) &&
    qdrantUrl.hostname.toLowerCase()!=="qdrant" ||
    qdrantUrl.protocol!=="http:" ||
    qdrantUrl.username ||
    qdrantUrl.password){
    throw new Error("RAG_IT_QDRANT_URL must refer to a local, unauthenticated integration-test service.")
}
if(!Number.isInteger(mongoPort) || mongoPort<1 || mongoPort>65535){
    throw new Error("RAG_IT_MONGO_PORT must be a valid TCP port.")
}

describe("real MongoDB and Qdrant RAG integration",()=>{
    before(async ()=>{
        const timeoutMs=Number(process.env.RAG_IT_STARTUP_TIMEOUT_MS || 30000)
        tempDirectory=await mkdtemp(path.join(os.tmpdir(),"braincell-rag-it-"))
        await Promise.all([
            waitForMongo(timeoutMs),
            waitForQdrant(timeoutMs)
        ])

        await Promise.all([DocumentModel.init(),DocumentChunkModel.init()])
        const collectionResponse=await fetch(
            `${qdrantUrl.origin}/collections/${qdrantCollection}`,
            {
                method:"PUT",
                headers:{"content-type":"application/json"},
                body:JSON.stringify({
                    vectors:{size:vectorSize,distance:"Cosine"}
                }),
                signal:AbortSignal.timeout(5000)
            }
        )
        if(!collectionResponse.ok){
            throw new Error(
                `Could not create isolated Qdrant collection: ${collectionResponse.status} ${await collectionResponse.text()}`
            )
        }
        qdrantCollectionCreated=true
        vectorStoreFactory=()=>QdrantVectorStore.fromExistingCollection(
            deterministicEmbeddings,
            {url:qdrantUrl.origin,collectionName:qdrantCollection}
        )
        documentService=createService()
    })

    after(async ()=>{
        const errors=[]
        if(qdrantCollectionCreated){
            try{
                if(!qdrantCollection.startsWith("braincell_rag_it_")){
                    throw new Error("Refusing to delete a non-integration Qdrant collection.")
                }
                const response=await fetch(
                    `${qdrantUrl.origin}/collections/${qdrantCollection}`,
                    {method:"DELETE",signal:AbortSignal.timeout(5000)}
                )
                if(!response.ok){
                    throw new Error(`Qdrant collection cleanup returned HTTP ${response.status}`)
                }
            }catch(error){
                errors.push(error)
            }
        }
        if(mongoose.connection.readyState===1){
            try{
                if(!mongoDatabase.startsWith("braincell_rag_it_")){
                    throw new Error("Refusing to delete a non-integration MongoDB database.")
                }
                await mongoose.connection.dropDatabase()
            }catch(error){
                errors.push(error)
            }
        }
        try{
            await mongoose.disconnect()
        }catch(error){
            errors.push(error)
        }
        if(tempDirectory){
            try{
                await rm(tempDirectory,{recursive:true,force:true})
            }catch(error){
                errors.push(error)
            }
        }
        if(errors.length){
            throw new AggregateError(errors,"Integration test cleanup failed.")
        }
    })

    test("ingests multiple PDFs, persists metadata, deduplicates, and isolates vector retrieval by user",async ()=>{
        const firstUser=`rag-it-${runId}-one`
        const secondUser=`rag-it-${runId}-two`
        const firstPdf=await createPdfBuffer([
            "Zylorite violet orchids grow in gentle indirect light near the east-facing window.",
            "Water the zylorite violet orchid only when its bark feels dry."
        ])
        const secondPdf=await createPdfBuffer([
            "Kestrel micro-rovers use a quartz relay to transmit survey data to mission control.",
            "The kestrel rover stores observations before the quartz relay pass."
        ])
        const firstUpload=await createUpload(firstPdf,"zylorite-guide.pdf")
        const secondUpload=await createUpload(secondPdf,"kestrel-rover.pdf")
        const first=await documentService.ingest({file:firstUpload,userId:firstUser})
        const second=await documentService.ingest({file:secondUpload,userId:firstUser})
        const duplicate=await documentService.ingest({
            file:await createUpload(firstPdf,"renamed-copy.pdf"),
            userId:firstUser
        })
        const otherUserCopy=await documentService.ingest({
            file:await createUpload(firstPdf,"other-user-guide.pdf"),
            userId:secondUser
        })

        assert.equal(first.duplicate,false)
        assert.equal(second.duplicate,false)
        assert.equal(duplicate.duplicate,true)
        assert.equal(duplicate.document.documentId,first.document.documentId)
        assert.equal(otherUserCopy.duplicate,false)

        const storedFirst=await DocumentModel.findOne({
            userId:firstUser,
            documentId:first.document.documentId
        }).lean()
        assert.equal(storedFirst.filename,"zylorite-guide.pdf")
        assert.equal(storedFirst.pageCount,2)
        assert.ok(storedFirst.chunkCount>=2)
        assert.equal(storedFirst.processingStatus,"ready")

        const storedChunks=await DocumentChunkModel.find({
            userId:firstUser,
            documentId:first.document.documentId
        }).sort({chunkIndex:1}).lean()
        assert.ok(storedChunks.some(chunk=>chunk.filename==="zylorite-guide.pdf"))
        assert.ok(storedChunks.some(chunk=>chunk.pageNumbers.includes(1)))
        assert.ok(storedChunks.some(chunk=>chunk.pageNumbers.includes(2)))
        assert.ok(storedChunks.every(chunk=>Number.isInteger(chunk.chunkIndex)))
        assert.equal(storedChunks.length,storedFirst.chunkCount)

        await mongoose.disconnect()
        await mongoose.connect(mongoUri,{serverSelectionTimeoutMS:5000})
        assert.ok(await DocumentModel.findOne({
            userId:firstUser,
            documentId:first.document.documentId,
            processingStatus:"ready"
        }))

        const retrieved=await directVectorSearch(
            "zylorite violet orchid indirect light",
            firstUser,
            [first.document.documentId,second.document.documentId]
        )
        assert.ok(retrieved.some(document=>
            document.metadata.documentId===first.document.documentId
        ))
        assert.ok(retrieved.every(document=>document.metadata.userId===firstUser))
        assert.ok(retrieved.some(document=>
            document.metadata.filename==="zylorite-guide.pdf" &&
            document.metadata.pageNumbers.includes(1)
        ))

        const retriever=createHybridRetriever({
            DocumentModel,
            ChunkModel:DocumentChunkModel,
            vectorStoreFactory,
            config,
            logger:{error(){}}
        })
        const ownerResults=await retriever({
            query:"zylorite violet orchid indirect light",
            userId:firstUser
        })
        assert.ok(ownerResults.ranked.some(candidate=>
            candidate.documentId===first.document.documentId
        ))
        assert.ok(ownerResults.ranked.every(candidate=>candidate.userId===firstUser))

        const otherUserResults=await retriever({
            query:"zylorite violet orchid indirect light",
            userId:secondUser
        })
        assert.ok(otherUserResults.ranked.some(candidate=>
            candidate.documentId===otherUserCopy.document.documentId
        ))
        assert.ok(otherUserResults.ranked.every(candidate=>candidate.userId===secondUser))
        assert.ok(!otherUserResults.ranked.some(candidate=>
            candidate.documentId===first.document.documentId
        ))
    })

    test("rejects unauthorized deletion and removes owned Mongo chunks and Qdrant vectors",async ()=>{
        const owner=`rag-it-${runId}-delete-owner`
        const otherUser=`rag-it-${runId}-delete-other`
        const pdf=await createPdfBuffer([
            "Tesselated opal ferns thrive in a shaded greenhouse.",
            "Tesselated opal fern soil should remain lightly moist."
        ])
        const {document}=await documentService.ingest({
            file:await createUpload(pdf,"opal-ferns.pdf"),
            userId:owner
        })
        const query="tesselated opal ferns shaded greenhouse"

        await assert.rejects(
            documentService.remove(otherUser,document.documentId),
            {status:404}
        )
        assert.ok(await DocumentModel.findOne({userId:owner,documentId:document.documentId}))
        assert.ok(await DocumentChunkModel.countDocuments({
            userId:owner,
            documentId:document.documentId
        })>0)
        assert.ok((await directVectorSearch(query,owner,[document.documentId])).length>0)

        await documentService.remove(owner,document.documentId)
        assert.equal(await DocumentModel.countDocuments({userId:owner,documentId:document.documentId}),0)
        assert.equal(await DocumentChunkModel.countDocuments({userId:owner,documentId:document.documentId}),0)
        assert.equal((await directVectorSearch(query,owner,[document.documentId])).length,0)
    })

    test("recovers interrupted ingestion and removes its actual stored vector and chunk",async ()=>{
        const userId=`rag-it-${runId}-recovery`
        const documentId=randomUUID()
        const chunkId=randomUUID()
        const processingToken=randomUUID()
        const content="Interrupted ingestion stores a unique zephyr quartz sample."
        await DocumentModel.create({
            documentId,
            userId,
            filename:"interrupted.pdf",
            contentHash:randomUUID(),
            processingStatus:"processing",
            processingToken,
            pageCount:0,
            chunkCount:0
        })
        await DocumentChunkModel.create({
            chunkId,
            documentId,
            userId,
            processingToken,
            filename:"interrupted.pdf",
            content,
            pageNumbers:[7],
            chunkIndex:0
        })
        const store=await vectorStoreFactory()
        await store.addDocuments([new Document({
            id:chunkId,
            pageContent:content,
            metadata:{
                chunkId,
                documentId,
                userId,
                processingToken,
                filename:"interrupted.pdf",
                pageNumbers:[7],
                chunkIndex:0,
                processingStatus:"ready"
            }
        })],{ids:[chunkId]})
        await DocumentModel.collection.updateOne(
            {userId,documentId},
            {$set:{updatedAt:new Date(0)}}
        )

        assert.equal(await documentService.recoverStaleProcessing(),1)
        const recovered=await DocumentModel.findOne({userId,documentId}).lean()
        assert.equal(recovered.processingStatus,"failed")
        assert.equal(await DocumentChunkModel.countDocuments({userId,documentId}),0)
        assert.equal((await directVectorSearch(content,userId,[documentId])).length,0)
    })

    test("keeps partial deletion retryable after a MongoDB cleanup failure",async ()=>{
        const userId=`rag-it-${runId}-partial-delete`
        const pdf=await createPdfBuffer([
            "Indigo thistle roots favor a porous mineral substrate."
        ])
        const {document}=await documentService.ingest({
            file:await createUpload(pdf,"indigo-thistle.pdf"),
            userId
        })
        let failChunkDelete=true
        const failingChunkModel={
            async deleteMany(filter){
                if(failChunkDelete){
                    failChunkDelete=false
                    throw new Error("injected MongoDB chunk cleanup failure")
                }
                return DocumentChunkModel.deleteMany(filter)
            }
        }
        const retryableService=createService(failingChunkModel)

        await assert.rejects(
            retryableService.remove(userId,document.documentId),
            /injected MongoDB chunk cleanup failure/
        )
        assert.equal((await DocumentModel.findOne({
            userId,
            documentId:document.documentId
        })).processingStatus,"deleting")
        assert.ok(await DocumentChunkModel.countDocuments({
            userId,
            documentId:document.documentId
        })>0)
        assert.equal((await directVectorSearch(
            "indigo thistle porous mineral substrate",
            userId,
            [document.documentId]
        )).length,0)

        await retryableService.remove(userId,document.documentId)
        assert.equal(await DocumentModel.countDocuments({userId,documentId:document.documentId}),0)
        assert.equal(await DocumentChunkModel.countDocuments({userId,documentId:document.documentId}),0)
    })
})
