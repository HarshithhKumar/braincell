import mongoose from "mongoose"

const documentSchema=new mongoose.Schema({
    documentId:{
        type:String,
        required:true,
        unique:true,
        index:true
    },
    userId:{
        type:String,
        required:true
    },
    filename:{
        type:String,
        required:true
    },
    contentHash:{
        type:String,
        required:true
    },
    pageCount:{
        type:Number,
        default:0
    },
    chunkCount:{
        type:Number,
        default:0
    },
    chunkingStrategy:{
        type:String,
        enum:["fixed","semantic"],
        default:"fixed"
    },
    processingToken:{
        type:String,
        default:null
    },
    processingStatus:{
        type:String,
        enum:["processing","recovering","ready","failed","deleting"],
        default:"processing",
        index:true
    },
    processingError:{
        type:String,
        default:null
    }
},{
    timestamps:true
})

documentSchema.index({userId:1,contentHash:1},{unique:true})
documentSchema.index({userId:1,createdAt:-1})
documentSchema.index({processingStatus:1,updatedAt:1})

export default mongoose.model("RagDocument",documentSchema)
