import { unlink } from "node:fs/promises"
import { documentService, queryDocumentLibrary } from "../rag/runtime.js"
import { checkAgentLimit } from "../config/agentLimit.js"
import { httpError } from "../rag/errors.js"

export const pdfRag=async (state)=>{
    if(!state.file){
        throw httpError(400,"A PDF file is required for this request.")
    }
    try{
        await checkAgentLimit(state.userId,"pdf")
        await documentService.ingest({
            file:state.file,
            userId:state.userId
        })
        const result=await queryDocumentLibrary({
            query:state.prompt,
            userId:state.userId,
            checkRateLimit:false
        })
        return {
            ...state,
            aiResponse:result.answer,
            sources:result.sources
        }
    }finally{
        try{
            await unlink(state.file.path)
        }catch(error){
            if(error.code!=="ENOENT"){
                console.error("Could not remove temporary PDF upload",error)
            }
        }
    }
}