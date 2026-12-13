import mongoose from "mongoose";

const fileSchema=new mongoose.Schema({
    name:String,
    content:String
},{
    _id:false
})

const artifactSchema=new mongoose.Schema({
    id:Number,
    type:String,
    title:String,
    files:[fileSchema],

},{
    _id:false
})

const sourceSchema=new mongoose.Schema({
    citationId:String,
    documentId:String,
    filename:String,
    pageNumbers:[Number],
    passage:String
},{
    _id:false
})


const messageSchema=new mongoose.Schema({
    conversationId:{
        type:mongoose.Schema.Types.ObjectId,
        ref:"Conversation"
    },
    role:{
        type:String,
        enum:["user","assistant"]
    },
    content:String,
    images:[String],
    artifacts:[artifactSchema],
    sources:[sourceSchema]

},{
    timestamps:true
})

const Message=mongoose.model("Message",messageSchema)
export default Message