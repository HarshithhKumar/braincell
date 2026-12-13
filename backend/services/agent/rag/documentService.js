import { createHash, randomUUID } from "node:crypto"
import { readFile, unlink } from "node:fs/promises"
import path from "node:path"
import { PDFParse } from "pdf-parse"
import { Document } from "@langchain/core/documents"
import { embeddings } from "../config/embeddings.js"
import { ragConfig } from "../config/rag.js"
import { chunkPages } from "./chunking.js"
import { httpError } from "./errors.js"

export const extractPdfPages=async (buffer,Parser=PDFParse)=>{
    const parser=new Parser({data:buffer})
    try{
        const result=await parser.getText()
        return {
            pageCount:result.total,
            pages:result.pages.map(page=>({pageNumber:page.num,text:page.text}))
        }
    }finally{
        await parser.destroy()
    }
}

export const qdrantUserFilter=(userId,documentIds,processingToken)=>{
    const must=[
        {key:"metadata.userId",match:{value:userId}},
        {key:"metadata.processingStatus",match:{value:"ready"}}
    ]
    if(documentIds){
        must.push({key:"metadata.documentId",match:{any:documentIds}})
    }
    if(processingToken){
        must.push({key:"metadata.processingToken",match:{value:processingToken}})
    }
    return {must}
}

const safeFilename=(filename)=>{
    const basename=path.basename(String(filename || "document.pdf").replace(/\\/g,"/"))
    const safe=basename.replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,255)
    return safe || "document.pdf"
}

const toPublicDocument=(document)=>{
    const record=document?.toObject ? document.toObject() : document
    if(!record) return record
    return {
        documentId:record.documentId,
        filename:record.filename,
        contentHash:record.contentHash,
        pageCount:record.pageCount,
        chunkCount:record.chunkCount,
        chunkingStrategy:record.chunkingStrategy,
        processingStatus:record.processingStatus,
        createdAt:record.createdAt,
        updatedAt:record.updatedAt
    }
}

export const createDocumentService=({
    DocumentModel,
    ChunkModel,
    vectorStoreFactory,
    readFileFn=readFile,
    removeFileFn=unlink,
    extractPagesFn=extractPdfPages,
    chunkPagesFn=chunkPages,
    embedTexts=(texts)=>embeddings.embedDocuments(texts),
    config=ragConfig,
    logger=console
})=>{
    const requireUser=(userId)=>{
        if(typeof userId!=="string" || !userId.trim()){
            throw httpError(401,"Authentication is required.")
        }
    }

    const deleteStoredVectors=async (userId,documentId,store,processingToken)=>{
        const vectorStore=store || await vectorStoreFactory()
        await vectorStore.delete({
            filter:qdrantUserFilter(userId,[documentId],processingToken)
        })
    }

    const completeRecovery=async ({userId,documentId})=>{
        try{
            await deleteStoredVectors(userId,documentId)
            await ChunkModel.deleteMany({userId,documentId})
            const result=await DocumentModel.updateOne({
                userId,
                documentId,
                processingStatus:"recovering"
            },{
                $set:{
                    processingStatus:"failed",
                    processingToken:null,
                    processingError:"Previous processing did not finish."
                }
            })
            return result.matchedCount>0
        }catch(error){
            logger.error("Could not reconcile stale document processing",error)
            return false
        }
    }

    const recoverStaleProcessing=async ()=>{
        const staleBefore=new Date(Date.now()-config.processingLockMs)
        const staleDocuments=await DocumentModel.find({
            processingStatus:"processing",
            updatedAt:{$lt:staleBefore}
        }).select("userId documentId updatedAt").lean()
        let recovered=0
        const attempted=new Set()

        for(const document of staleDocuments){
            const claimed=await DocumentModel.updateOne({
                userId:document.userId,
                documentId:document.documentId,
                processingStatus:"processing",
                updatedAt:{$lt:staleBefore}
            },{
                $set:{
                    processingStatus:"recovering",
                    processingToken:null,
                    processingError:"Previous processing did not finish."
                }
            })
            if(claimed.matchedCount){
                attempted.add(JSON.stringify([document.userId,document.documentId]))
                if(await completeRecovery(document)){
                    recovered++
                }
            }
        }

        const recoveringDocuments=await DocumentModel.find({
            processingStatus:"recovering"
        }).select("userId documentId").lean()
        for(const document of recoveringDocuments){
            if(attempted.has(JSON.stringify([document.userId,document.documentId]))){
                continue
            }
            if(await completeRecovery(document)){
                recovered++
            }
        }

        return recovered
    }

    const ingest=async ({file,userId,strategy="fixed"})=>{
        if(!file?.path){
            throw httpError(400,"A PDF file is required.")
        }

        let documentRecord
        let vectorStore
        const processingToken=randomUUID()
        let fileRemoved=false
        const removeUpload=async ()=>{
            if(fileRemoved) return
            fileRemoved=true
            try{
                await removeFileFn(file.path)
            }catch(error){
                if(error.code!=="ENOENT"){
                    logger.error("Could not remove temporary PDF upload",error)
                }
            }
        }

        try{
            requireUser(userId)
            const buffer=await readFileFn(file.path)
            if(!buffer.subarray(0,5).equals(Buffer.from("%PDF-"))){
                throw httpError(400,"The uploaded file is not a valid PDF.")
            }
            if(strategy!=="fixed" && strategy!=="semantic"){
                throw httpError(400,"Chunking strategy must be fixed or semantic.")
            }

            const contentHash=createHash("sha256").update(buffer).digest("hex")
            const userFilter={userId,contentHash}
            const existing=await DocumentModel.findOne(userFilter)
            if(existing?.processingStatus==="ready"){
                return {document:toPublicDocument(existing),duplicate:true}
            }
            if(existing?.processingStatus==="processing"){
                const updatedAt=new Date(existing.updatedAt || 0).getTime()
                const stale=Date.now()-updatedAt>config.processingLockMs
                if(!stale){
                    throw httpError(409,"This document is already being processed.")
                }
                const claimed=await DocumentModel.updateOne({
                    ...userFilter,
                    processingStatus:"processing",
                    updatedAt:{$lt:new Date(Date.now()-config.processingLockMs)}
                },{
                    $set:{
                        processingStatus:"recovering",
                        processingToken:null,
                        processingError:"Previous processing did not finish."
                    }
                })
                if(!claimed.matchedCount){
                    throw httpError(409,"This document is already being processed.")
                }
                if(!await completeRecovery(existing)){
                    throw httpError(503,"Previous processing cleanup is still in progress. Retry later.")
                }
                existing.processingStatus="failed"
            }
            if(existing?.processingStatus==="recovering" || existing?.processingStatus==="deleting"){
                throw httpError(409,"This document is being cleaned up and cannot be processed yet.")
            }

            const documentId=existing?.documentId || randomUUID()
            const filename=safeFilename(file.originalname)
            if(existing){
                const claimed=await DocumentModel.updateOne({
                    userId,
                    documentId,
                    processingStatus:"failed"
                },{
                    $set:{
                        processingToken,
                        processingStatus:"processing",
                        filename,
                        chunkingStrategy:strategy,
                        processingError:null,
                        pageCount:0,
                        chunkCount:0
                    }
                })
                if(!claimed.matchedCount){
                    throw httpError(409,"This document is already being processed.")
                }
                documentRecord={userId,documentId,processingToken}
                await ChunkModel.deleteMany({userId,documentId})
                await deleteStoredVectors(userId,documentId)
            }else{
                try{
                    documentRecord=await DocumentModel.create({
                        documentId,
                        userId,
                        filename,
                        contentHash,
                        pageCount:0,
                        chunkCount:0,
                        chunkingStrategy:strategy,
                        processingStatus:"processing",
                        processingToken
                    })
                }catch(error){
                    if(error.code===11000){
                        const concurrent=await DocumentModel.findOne(userFilter)
                        if(concurrent?.processingStatus==="ready"){
                            return {document:toPublicDocument(concurrent),duplicate:true}
                        }
                        throw httpError(409,"This document is already being processed.")
                    }
                    throw error
                }
            }

            const extracted=await extractPagesFn(buffer)
            if(!Number.isInteger(extracted.pageCount) || extracted.pageCount<1){
                throw httpError(422,"No readable PDF pages were found.")
            }
            const chunks=await chunkPagesFn(extracted.pages,{
                strategy,
                chunkSize:config.chunkSize,
                chunkOverlap:config.chunkOverlap,
                semanticThreshold:config.semanticThreshold,
                embedTexts
            })
            if(chunks.length===0){
                throw httpError(422,"No readable text was found in the PDF.")
            }

            const chunkRecords=chunks.map((chunk,chunkIndex)=>({
                chunkId:randomUUID(),
                documentId,
                userId,
                processingToken,
                filename,
                content:chunk.pageContent,
                pageNumbers:chunk.metadata.pageNumbers,
                chunkIndex
            }))
            await ChunkModel.insertMany(chunkRecords)

            const vectorDocuments=chunkRecords.map((chunk,index)=>new Document({
                id:chunk.chunkId,
                pageContent:chunk.content,
                metadata:{
                    chunkId:chunk.chunkId,
                    documentId,
                    userId,
                    processingToken,
                    filename,
                    pageNumbers:chunk.pageNumbers,
                    chunkIndex:index,
                    processingStatus:"ready"
                }
            }))
            vectorStore=await vectorStoreFactory()
            await vectorStore.addDocuments(vectorDocuments,{
                ids:chunkRecords.map(chunk=>chunk.chunkId)
            })

            const readyResult=await DocumentModel.updateOne({
                userId,
                documentId,
                processingStatus:"processing",
                processingToken
            },{
                $set:{
                    filename,
                    pageCount:extracted.pageCount,
                    chunkCount:chunkRecords.length,
                    chunkingStrategy:strategy,
                    processingStatus:"ready",
                    processingToken:null,
                    processingError:null
                }
            })
            if(!readyResult.matchedCount){
                throw new Error("Document processing ownership changed before completion")
            }
            const readyDocument=await DocumentModel.findOne({userId,documentId})
            if(!readyDocument){
                throw new Error("Indexed document record could not be reloaded")
            }
            return {document:toPublicDocument(readyDocument),duplicate:false}
        }catch(error){
            if(documentRecord){
                if(vectorStore){
                    try{
                        await deleteStoredVectors(
                            userId,
                            documentRecord.documentId,
                            vectorStore,
                            processingToken
                        )
                    }catch(cleanupError){
                        logger.error("Could not remove failed document vectors",cleanupError)
                    }
                }
                try{
                    await ChunkModel.deleteMany({
                        userId,
                        documentId:documentRecord.documentId,
                        processingToken
                    })
                }catch(cleanupError){
                    logger.error("Could not remove failed document chunks",cleanupError)
                }
                try{
                    await DocumentModel.updateOne({
                        userId,
                        documentId:documentRecord.documentId,
                        processingStatus:"processing",
                        processingToken
                    },{
                        $set:{
                            processingStatus:"failed",
                            processingToken:null,
                            processingError:"Document processing failed."
                        }
                    })
                }catch(cleanupError){
                    logger.error("Could not mark failed document processing",cleanupError)
                }
            }
            if(error.code==="BRAINCELL_HTTP_ERROR"){
                throw error
            }
            logger.error("PDF document processing failed",error)
            throw httpError(502,"Document processing failed. You can retry the upload.")
        }finally{
            await removeUpload()
        }
    }

    const list=async (userId)=>{
        requireUser(userId)
        return DocumentModel.find({userId})
            .select("documentId filename contentHash pageCount chunkCount chunkingStrategy processingStatus createdAt updatedAt")
            .sort({createdAt:-1})
    }

    const remove=async (userId,documentId)=>{
        requireUser(userId)
        const document=await DocumentModel.findOne({userId,documentId})
        if(!document){
            throw httpError(404,"Document not found.")
        }
        if(document.processingStatus!=="deleting"){
            const transition=await DocumentModel.updateOne({
                userId,
                documentId,
                processingStatus:document.processingStatus
            },{
                $set:{
                    processingStatus:"deleting",
                    processingToken:null
                }
            })
            if(!transition.matchedCount){
                const latest=await DocumentModel.findOne({userId,documentId})
                if(latest?.processingStatus!=="deleting"){
                    throw httpError(409,"Document status changed. Retry the deletion.")
                }
            }
        }
        await deleteStoredVectors(userId,documentId)
        await ChunkModel.deleteMany({userId,documentId})
        await DocumentModel.deleteOne({
            userId,
            documentId,
            processingStatus:"deleting"
        })
        return {documentId}
    }

    return {ingest,list,remove,recoverStaleProcessing}
}
