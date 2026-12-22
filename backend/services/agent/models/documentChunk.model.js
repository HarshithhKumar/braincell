import mongoose from "mongoose"

const chunkSchema=new mongoose.Schema({
    chunkId:{
        type:String,
        required:true,
        unique:true
    },
    documentId:{
        type:String,
        required:true
    },
    processingToken:{
        type:String,
        required:true
    },
    userId:{
        type:String,
        required:true
    },
    filename:{
        type:String,
        required:true
    },
    content:{
        type:String,
        required:true
    },
    pageNumbers:{
        type:[Number],
        required:true
    },
    chunkIndex:{
        type:Number,
        required:true
    }
},{
    timestamps:true
})

chunkSchema.index({userId:1,documentId:1,chunkIndex:1})
chunkSchema.index({content:"text",filename:"text"})

export default mongoose.model("RagDocumentChunk",chunkSchema)
