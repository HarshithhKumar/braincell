import api from "../../utils/axios"

export const listDocuments=async ()=>{
    const {data}=await api.get("/api/agent/documents")
    return data
}

export const uploadDocuments=async (files,chunkingStrategy)=>{
    const formData=new FormData()
    files.forEach(file=>formData.append("files",file))
    formData.append("chunkingStrategy",chunkingStrategy)
    const {data}=await api.post("/api/agent/documents",formData)
    return data
}

export const deleteDocument=async (documentId)=>{
    const {data}=await api.delete(`/api/agent/documents/${encodeURIComponent(documentId)}`)
    return data
}

export const queryDocuments=async (query)=>{
    const {data}=await api.post("/api/agent/documents/query",{query})
    return data
}

export const saveConversationMessage=async (payload)=>{
    const {data}=await api.post("/api/chat/save-message",payload)
    return data
}
