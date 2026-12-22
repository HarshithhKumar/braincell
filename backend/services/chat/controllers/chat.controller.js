import Conversation from "../models/coversation.model.js"
import Message from "../models/message.model.js"

export const createConversation=async (req,res) => {
  try {
    const userId=req.headers["x-user-id"]
    console.log("userId",userId)
    const conversation=await Conversation.create({
        userId:userId
    })

    return res.status(200).json(conversation)
  } catch (error) {
     return res.status(500).json({message:`create conversation error ${error}`})
  }
}

export const getConversations=async (req,res) => {
  try {
    const userId=req.headers["x-user-id"]
    console.log("userId",userId)
    const conversations=await Conversation.find({
        userId:userId
    }).sort({updatedAt:-1})

    return res.status(200).json(conversations)
  } catch (error) {
     return res.status(500).json({message:`get conversation error ${error}`})
  }
}

export const updateConversation=async (req,res) => {
  try {
    const {id,title}=req.body
    const userId=req.headers["x-user-id"]
    const conversation=await Conversation.findOneAndUpdate(
      {_id:id,userId},
      {title},
      {new:true}
    )
    if(!conversation){
      return res.status(404).json({message:"Conversation not found"})
    }

    return res.status(200).json(conversation)
  } catch (error) {
     return res.status(500).json({message:`update conversation error ${error}`})
  }
}

export const saveMessage=async (req,res) => {
    try {
        const {conversationId,role,content,images,artifacts,sources}=req.body
        const userId=req.headers["x-user-id"]
        const conversation=await Conversation.exists({_id:conversationId,userId})
        if(!conversation){
            return res.status(404).json({message:"Conversation not found"})
        }
        const message=await Message.create({
            conversationId,
            content,
            role,
            images,
            artifacts,
            sources
        })
        return res.status(200).json(message)
    } catch (error) {
        console.error("save message error",error)
        return res.status(500).json({message:"Unable to save message"})
    }
}

export const createGetMessagesHandler = ({ ConversationModel = Conversation, MessageModel = Message } = {}) => async (req, res) => {
    try {
        const userId = req.headers["x-user-id"]
        if (typeof userId !== "string" || !userId) {
            return res.status(401).json({ message: "Authentication is required." })
        }

        const conversation = await ConversationModel.exists({
            _id: req.params.conversationId,
            userId
        })

        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found." })
        }

        const messages = await MessageModel.find({
            conversationId: req.params.conversationId
        }).sort({ createdAt: 1, _id: 1 })

        return res.status(200).json(Array.isArray(messages) ? messages : [])
    } catch (error) {
        console.error("get messages failed", error)
        return res.status(500).json({ message: "Unable to retrieve conversation messages." })
    }
}

export const getMessages = createGetMessagesHandler()
