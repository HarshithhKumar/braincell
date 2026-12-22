import { queryDocumentLibrary, documentService } from "../rag/runtime.js"
import { httpError } from "../rag/errors.js"
import { checkAgentLimit } from "../config/agentLimit.js"
import { unlink } from "node:fs/promises"

const requireUser=(req)=>{
    const userId=req.headers["x-user-id"]
    if(typeof userId!=="string" || !userId.trim()){
        throw httpError(401,"Authentication is required.")
    }
    return userId
}

const forwardSafeError=(error,next,message)=>{
    if(error.code==="BRAINCELL_HTTP_ERROR" || error.status===429){
        return next(error)
    }
    console.error(message,error)
    return next(httpError(502,message))
}

const cleanupUploads=async (files)=>{
    await Promise.all(files.map(async file=>{
        try{
            await unlink(file.path)
        }catch(error){
            if(error.code!=="ENOENT"){
                console.error("Could not remove temporary PDF upload",error)
            }
        }
    }))
}

export const uploadDocuments=async (req,res,next)=>{
    const files=req.files || []
    try{
        const userId=requireUser(req)
        if(files.length===0){
            throw httpError(400,"Upload at least one PDF file.")
        }

        const documents=[]
        const errors=[]
        for(const file of files){
            try{
                await checkAgentLimit(userId,"pdf")
                const result=await documentService.ingest({
                    file,
                    userId,
                    strategy:req.body?.chunkingStrategy || "fixed"
                })
                documents.push(result)
            }catch(error){
                errors.push({
                    filename:file.originalname,
                    message:error.data?.message || "Document processing failed.",
                    status:error.status || 502
                })
            }
        }

        if(errors.length>0 && documents.length===0){
            const firstError=errors[0]
            const status=errors.some(error=>error.status>=500)
                ? 502
                : firstError.status || 422
            return res.status(status).json({
                message:errors.length===1
                    ? firstError.message
                    : "No documents could be indexed.",
                errors
            })
        }
        return res.status(errors.length>0?207:201).json({documents,errors})
    }catch(error){
        return forwardSafeError(error,next,"Document upload failed.")
    }finally{
        await cleanupUploads(files)
    }
}

export const listDocuments=async (req,res,next)=>{
    try{
        const documents=await documentService.list(requireUser(req))
        return res.status(200).json(documents)
    }catch(error){
        return forwardSafeError(error,next,"Could not list documents.")
    }
}

export const deleteDocument=async (req,res,next)=>{
    try{
        const result=await documentService.remove(
            requireUser(req),
            req.params.documentId
        )
        return res.status(200).json(result)
    }catch(error){
        return forwardSafeError(error,next,"Could not delete the document.")
    }
}

export const queryDocuments=async (req,res,next)=>{
    try{
        const userId=requireUser(req)
        const query=typeof req.body?.query==="string" ? req.body.query.trim() : ""
        if(!query || query.length>4000){
            throw httpError(400,"A query between 1 and 4000 characters is required.")
        }
        const result=await queryDocumentLibrary({
            query,
            userId
        })
        return res.status(200).json(result)
    }catch(error){
        return forwardSafeError(error,next,"Document search is temporarily unavailable.")
    }
}
