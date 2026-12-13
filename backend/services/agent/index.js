import express from "express"
import dotenv from "dotenv"
import connectDb from "./config/db.js"
import { ragConfig } from "./config/rag.js"
import { documentService } from "./rag/runtime.js"
import router from "./routes/agent.route.js"
dotenv.config()

const port =process.env.PORT

const app=express()

app.use(express.json())
app.use("/",router)

app.use((err,req,res,next)=>{
  console.error("agent request failed",err)

  if(err.code==="LIMIT_FILE_SIZE"){
    return res.status(413).json({message:"Uploaded files must be 20 MB or smaller."})
  }
  if(err.code==="LIMIT_UNEXPECTED_FILE"){
    return res.status(400).json({message:"Too many or unexpected upload fields."})
  }
  if(err.status && err.data){
    return res.status(err.status).json(err.data)
  }

  return res.status(500).json({message:"Agent request failed"})
})


app.get("/",(req,res)=>{
    res.json({message:"hello from agent"})
})

const reconcileDocuments=async ()=>{
  try{
    const recovered=await documentService.recoverStaleProcessing()
    if(recovered>0){
      console.info(`Recovered ${recovered} interrupted document operation(s).`)
    }
  }catch(error){
    console.error("Document recovery pass failed",error)
  }
}

app.listen(port,async ()=>{
    console.log(`agent started at ${port}`)
    await connectDb()
    await reconcileDocuments()
    const recoveryInterval=Math.min(5*60*1000,Math.max(30*1000,ragConfig.processingLockMs/2))
    const recoveryTimer=setInterval(reconcileDocuments,recoveryInterval)
    recoveryTimer.unref()
})
