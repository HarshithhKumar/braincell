import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { createDocumentService, extractPdfPages } from "../rag/documentService.js"

const pdfBuffer=Buffer.from("%PDF-1.7 test document")

const makeService=({extractPagesFn=async()=>({
    pageCount:2,
    pages:[
        {pageNumber:1,text:"Page one text"},
        {pageNumber:2,text:"Page two text"}
    ]
}),vectorDeleteFails=false,vectorAddFails=false,chunkDeleteFails=false}={})=>{
    const extractor={current:extractPagesFn}
    const documents=[]
    const chunks=[]
    const insertedVectors=[]
    const deletedVectorFilters=[]
    const removedFiles=[]
    const matches=(record,filter)=>{
        return Object.entries(filter).every(([key,value])=>{
            if(key==="$or"){
                return value.some(condition=>matches(record,condition))
            }
            if(value && typeof value==="object" && "$lt" in value){
                return new Date(record[key] || 0)<value.$lt
            }
            return record[key]===value
        })
    }
    let vectorDeleteShouldFail=vectorDeleteFails
    let chunkDeleteShouldFail=chunkDeleteFails
    const DocumentModel={
        async findOne(filter){
            return documents.find(document=>matches(document,filter)) || null
        },
        find(filter){
            return {
                select(){
                    return this
                },
                async lean(){
                    return documents.filter(document=>matches(document,filter)).map(document=>({...document}))
                }
            }
        },
        async create(document){
            if(documents.some(item=>item.userId===document.userId && item.contentHash===document.contentHash)){
                const error=new Error("duplicate key")
                error.code=11000
                throw error
            }
            const record={...document,createdAt:new Date(),updatedAt:new Date()}
            documents.push(record)
            return record
        },
        async updateOne(filter,update){
            const record=documents.find(document=>matches(document,filter))
            if(record){
                Object.assign(record,update.$set,{updatedAt:new Date()})
            }
            return {matchedCount:record ? 1 : 0,modifiedCount:record ? 1 : 0}
        },
        async deleteOne(filter){
            const index=documents.findIndex(document=>matches(document,filter))
            if(index>=0) documents.splice(index,1)
            return {deletedCount:index>=0 ? 1 : 0}
        }
    }
    const ChunkModel={
        async insertMany(records){
            chunks.push(...records)
            return records
        },
        async deleteMany(filter){
            if(chunkDeleteShouldFail) throw new Error("MongoDB unavailable")
            for(let index=chunks.length-1;index>=0;index--){
                if(matches(chunks[index],filter)){
                    chunks.splice(index,1)
                }
            }
            return {deletedCount:0}
        }
    }
    const vectorStoreFactory=async()=>({
        async addDocuments(docs,{ids}){
            insertedVectors.push(...docs.map((doc,index)=>({id:ids[index],doc})))
            if(vectorAddFails) throw new Error("Qdrant write failed")
        },
        async delete({filter}){
            deletedVectorFilters.push(filter)
            if(vectorDeleteShouldFail) throw new Error("Qdrant unavailable")
        }
    })
    const service=createDocumentService({
        DocumentModel,
        ChunkModel,
        vectorStoreFactory,
        readFileFn:async()=>pdfBuffer,
        removeFileFn:async filepath=>removedFiles.push(filepath),
        extractPagesFn:buffer=>extractor.current(buffer),
        chunkPagesFn:async()=>[{
            pageContent:"Page one text",
            metadata:{pageNumbers:[1],chunkIndex:0}
        }],
        config:{
            chunkSize:1000,
            chunkOverlap:200,
            semanticThreshold:0.58,
            processingLockMs:15*60*1000
        },
        logger:{error(){}}
    })
    return {
        service,
        setExtractor(extractPagesFn){
            extractor.current=extractPagesFn
        },
        setVectorDeleteFails(value){
            vectorDeleteShouldFail=value
        },
        setChunkDeleteFails(value){
            chunkDeleteShouldFail=value
        },
        documents,
        chunks,
        insertedVectors,
        deletedVectorFilters,
        removedFiles
    }
}

const upload=(name="report.pdf")=>({
    path:`C:\\temp\\${name}`,
    originalname:name,
    mimetype:"application/pdf"
})

test("PDF text extraction preserves page numbers and releases the parser",async ()=>{
    let destroyed=false
    class FakePDFParser{
        constructor(options){
            assert.deepEqual(options,{data:pdfBuffer})
        }
        async getText(){
            return {
                total:2,
                pages:[
                    {num:1,text:"First page"},
                    {num:2,text:"Second page"}
                ]
            }
        }
        async destroy(){
            destroyed=true
        }
    }

    assert.deepEqual(await extractPdfPages(pdfBuffer,FakePDFParser),{
        pageCount:2,
        pages:[
            {pageNumber:1,text:"First page"},
            {pageNumber:2,text:"Second page"}
        ]
    })
    assert.equal(destroyed,true)
})

test("PDF ingestion stores a user-scoped document, page chunks, and persistent vectors",async ()=>{
    const state=makeService()
    const {document,duplicate}=await state.service.ingest({
        file:upload("../../report.pdf"),
        userId:"user-1",
        strategy:"fixed"
    })

    assert.equal(duplicate,false)
    assert.equal(state.documents[0].userId,"user-1")
    assert.equal(document.filename,"report.pdf")
    assert.equal(document.contentHash,createHash("sha256").update(pdfBuffer).digest("hex"))
    assert.equal(document.pageCount,2)
    assert.equal(document.chunkCount,1)
    assert.equal(document.processingStatus,"ready")
    assert.deepEqual(state.chunks[0].pageNumbers,[1])
    assert.equal(state.insertedVectors[0].doc.metadata.userId,"user-1")
    assert.deepEqual(state.removedFiles,["C:\\temp\\../../report.pdf"])
})

test("repeated PDF uploads for the same user are deduplicated",async ()=>{
    const state=makeService()
    const first=await state.service.ingest({file:upload(),userId:"user-1"})
    const second=await state.service.ingest({file:upload(),userId:"user-1"})

    assert.equal(first.duplicate,false)
    assert.equal(second.duplicate,true)
    assert.equal(second.document.documentId,first.document.documentId)
    assert.equal(state.documents.length,1)
    assert.equal(state.insertedVectors.length,1)
})

test("the same content can be indexed by different users",async ()=>{
    const state=makeService()
    await state.service.ingest({file:upload(),userId:"user-1"})
    await state.service.ingest({file:upload(),userId:"user-2"})

    assert.equal(state.documents.length,2)
    assert.notEqual(state.documents[0].documentId,state.documents[1].documentId)
})

test("failed PDF processing is recorded, recoverable, and still removes its temp file",async ()=>{
    const state=makeService({extractPagesFn:async()=>{throw new Error("parser failure")}})

    await assert.rejects(
        state.service.ingest({file:upload(),userId:"user-1"}),
        {status:502,message:"Document processing failed. You can retry the upload."}
    )
    assert.equal(state.documents[0].processingStatus,"failed")
    assert.equal(state.documents[0].processingError,"Document processing failed.")
    assert.deepEqual(state.removedFiles,["C:\\temp\\report.pdf"])

    state.setExtractor(async()=>({
        pageCount:1,
        pages:[{pageNumber:1,text:"Recovered page"}]
    }))
    const retried=await state.service.ingest({file:upload(),userId:"user-1"})
    assert.equal(retried.document.documentId,state.documents[0].documentId)
    assert.equal(retried.document.processingStatus,"ready")
    assert.equal(state.documents.length,1)
})

test("document deletion validates ownership and scopes vector deletion",async ()=>{
    const state=makeService()
    const {document}=await state.service.ingest({file:upload(),userId:"user-1"})

    await assert.rejects(
        state.service.remove("user-2",document.documentId),
        {status:404,message:"Document not found."}
    )
    assert.equal(state.documents.length,1)
    assert.equal(state.deletedVectorFilters.length,0)

    await state.service.remove("user-1",document.documentId)
    assert.equal(state.documents.length,0)
    assert.equal(state.chunks.length,0)
    assert.deepEqual(state.deletedVectorFilters[0],{
        must:[
            {key:"metadata.userId",match:{value:"user-1"}},
            {key:"metadata.processingStatus",match:{value:"ready"}},
            {key:"metadata.documentId",match:{any:[document.documentId]}}
        ]
    })
})

test("deletion stays non-retrievable after partial cleanup and can be retried",async ()=>{
    const state=makeService({chunkDeleteFails:true})
    const {document}=await state.service.ingest({file:upload(),userId:"user-1"})

    await assert.rejects(
        state.service.remove("user-1",document.documentId),
        /MongoDB unavailable/
    )
    assert.equal(state.documents[0].processingStatus,"deleting")
    assert.equal(state.chunks.length,1)
    await assert.rejects(
        state.service.ingest({file:upload(),userId:"user-1"}),
        {status:409}
    )

    state.setChunkDeleteFails(false)
    await state.service.remove("user-1",document.documentId)
    assert.equal(state.documents.length,0)
    assert.equal(state.chunks.length,0)
    assert.equal(state.deletedVectorFilters.length,2)
})

test("stale processing records are reconciled and retained as retryable failures",async ()=>{
    const state=makeService()
    state.documents.push({
        documentId:"stale-doc",
        userId:"user-1",
        contentHash:"stale-hash",
        processingStatus:"processing",
        processingToken:"stale-token",
        updatedAt:new Date(0)
    })
    state.chunks.push({
        documentId:"stale-doc",
        userId:"user-1",
        processingToken:"stale-token"
    })

    assert.equal(await state.service.recoverStaleProcessing(),1)
    assert.equal(state.documents[0].processingStatus,"failed")
    assert.equal(state.documents[0].processingToken,null)
    assert.equal(state.chunks.length,0)
    assert.deepEqual(state.deletedVectorFilters[0],{
        must:[
            {key:"metadata.userId",match:{value:"user-1"}},
            {key:"metadata.processingStatus",match:{value:"ready"}},
            {key:"metadata.documentId",match:{any:["stale-doc"]}}
        ]
    })
})

test("stale-record cleanup remains blocked and retries after Qdrant recovers",async ()=>{
    const state=makeService({vectorDeleteFails:true})
    state.documents.push({
        documentId:"stale-doc",
        userId:"user-1",
        contentHash:"stale-hash",
        processingStatus:"processing",
        processingToken:"stale-token",
        updatedAt:new Date(0)
    })
    state.chunks.push({
        documentId:"stale-doc",
        userId:"user-1",
        processingToken:"stale-token"
    })

    assert.equal(await state.service.recoverStaleProcessing(),0)
    assert.equal(state.documents[0].processingStatus,"recovering")
    assert.equal(state.chunks.length,1)

    state.setVectorDeleteFails(false)
    assert.equal(await state.service.recoverStaleProcessing(),1)
    assert.equal(state.documents[0].processingStatus,"failed")
    assert.equal(state.chunks.length,0)
})

test("a failed vector cleanup does not leave a document stuck processing",async ()=>{
    const state=makeService({
        vectorAddFails:true,
        vectorDeleteFails:true
    })

    await assert.rejects(
        state.service.ingest({file:upload(),userId:"user-1"}),
        {status:502,message:"Document processing failed. You can retry the upload."}
    )
    assert.equal(state.documents[0].processingStatus,"failed")
    assert.equal(state.chunks.length,0)
    assert.deepEqual(state.deletedVectorFilters[0].must[3],{
        key:"metadata.processingToken",
        match:{value:state.insertedVectors[0].doc.metadata.processingToken}
    })
})
