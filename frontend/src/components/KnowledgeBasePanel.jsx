import { useCallback, useEffect, useRef, useState } from "react"
import { BookOpen, FileText, RefreshCw, Trash2, Upload } from "lucide-react"
import { useSelector } from "react-redux"
import {
    deleteDocument,
    listDocuments,
    uploadDocuments
} from "../features/knowledgeBase"

function KnowledgeBasePanel(){
    const userData=useSelector(state=>state.user.userData)
    const [documents,setDocuments]=useState([])
    const [strategy,setStrategy]=useState("fixed")
    const [loading,setLoading]=useState(true)
    const [uploading,setUploading]=useState(false)
    const [error,setError]=useState("")
    const fileRef=useRef(null)

    const refreshDocuments=useCallback(async ()=>{
        setLoading(true)
        try{
            setDocuments(await listDocuments())
            setError("")
        }catch(loadError){
            console.error("Could not load knowledge-base documents",loadError)
            setError(loadError.response?.data?.message || "Could not load your documents.")
        }finally{
            setLoading(false)
        }
    },[])

    useEffect(()=>{
        let active=true
        listDocuments()
            .then(data=>{
                if(active){
                    setDocuments(data)
                    setError("")
                }
            })
            .catch(loadError=>{
                console.error("Could not load knowledge-base documents",loadError)
                if(active){
                    setError(loadError.response?.data?.message || "Could not load your documents.")
                }
            })
            .finally(()=>{
                if(active) setLoading(false)
            })
        return ()=>{active=false}
    },[userData?.userId,userData?._id])

    const handleUpload=async (event)=>{
        const files=Array.from(event.target.files || [])
        event.target.value=""
        if(files.length===0) return
        setUploading(true)
        setError("")
        try{
            const result=await uploadDocuments(files,strategy)
            await refreshDocuments()
            if(result.errors?.length){
                setError(result.errors.map(item=>`${item.filename}: ${item.message}`).join(" "))
            }
        }catch(uploadError){
            console.error("Could not index knowledge-base documents",uploadError)
            await refreshDocuments()
            setError(uploadError.response?.data?.message || "Could not upload these PDFs.")
        }finally{
            setUploading(false)
        }
    }

    const handleDelete=async (document)=>{
        setError("")
        try{
            await deleteDocument(document.documentId)
            setDocuments(current=>current.filter(item=>item.documentId!==document.documentId))
        }catch(deleteError){
            console.error("Could not delete knowledge-base document",deleteError)
            setError(deleteError.response?.data?.message || "Could not delete this document.")
        }
    }

    return (
        <section aria-label="Knowledge Base documents" className="rounded-xl border border-violet-300/15 bg-black/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                    <BookOpen size={15} className="text-violet-300"/>
                    Your Knowledge Base
                </div>
                <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor="kb-chunking-strategy">Chunking strategy</label>
                    <select
                        id="kb-chunking-strategy"
                        value={strategy}
                        onChange={event=>setStrategy(event.target.value)}
                        className="rounded-lg border border-white/10 bg-[#17131b] px-2 py-1.5 text-xs text-slate-300"
                    >
                        <option value="fixed">Fixed-size chunks</option>
                        <option value="semantic">Semantic chunks</option>
                    </select>
                    <input
                        ref={fileRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        multiple
                        hidden
                        onChange={handleUpload}
                    />
                    <button
                        type="button"
                        disabled={uploading}
                        onClick={()=>fileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300/20 bg-violet-400/10 px-2.5 py-1.5 text-xs text-violet-100 hover:bg-violet-400/15 disabled:opacity-50"
                    >
                        {uploading ? <RefreshCw size={13} className="animate-spin"/> : <Upload size={13}/>}
                        {uploading ? "Indexing…" : "Upload PDFs"}
                    </button>
                </div>
            </div>

            {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}

            <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto">
                {loading ? (
                    <p className="text-xs text-slate-500">Loading your documents…</p>
                ) : documents.length===0 ? (
                    <p className="text-xs text-slate-500">No indexed PDFs yet. Upload one or more files to get started.</p>
                ) : documents.map(document=>(
                    <div key={document.documentId} className="flex items-center gap-2 rounded-lg bg-white/[0.035] px-2.5 py-2">
                        <FileText size={14} className="shrink-0 text-slate-400"/>
                        <span className="min-w-0 flex-1 truncate text-xs text-slate-200" title={document.filename}>
                            {document.filename}
                        </span>
                        <span className={`shrink-0 text-[10px] ${document.processingStatus==="ready" ? "text-emerald-300" : document.processingStatus==="failed" ? "text-rose-300" : "text-amber-300"}`}>
                            {document.processingStatus}
                        </span>
                        {document.processingStatus==="ready" && (
                            <span className="shrink-0 text-[10px] text-slate-500">
                                {document.chunkCount} chunks
                            </span>
                        )}
                        <button
                            type="button"
                            aria-label={`Remove ${document.filename}`}
                            title={`Remove ${document.filename}`}
                            onClick={()=>handleDelete(document)}
                            className="shrink-0 rounded p-1 text-slate-500 hover:bg-rose-400/10 hover:text-rose-300"
                        >
                            <Trash2 size={13}/>
                        </button>
                    </div>
                ))}
            </div>
        </section>
    )
}

export default KnowledgeBasePanel
