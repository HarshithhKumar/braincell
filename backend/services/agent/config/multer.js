import fs from "fs"
import path from "path"
import { randomUUID } from "node:crypto"
import multer from "multer"
import { ragConfig } from "./rag.js"
const uploadDir = path.resolve("./temp")

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true })
}

const storage = multer.diskStorage({
    destination(req, file, cb) {
        cb(null, uploadDir)
    }
    ,
    filename(req, file, cb) {
        cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
    },
})

const fileFilter = (req, file, cb) => {
     if(file.mimetype=="application/pdf" ||
        file.mimetype.startsWith("image/")
      ){
          
        cb(null,true)

      }else{
        cb(new Error("Only PDF and Images are allowed."))
      }
}


export default  multer({
    storage, fileFilter, limits: {
        fileSize: 20 * 1024 * 1024
    }
})

export const documentUpload=multer({
    storage,
    fileFilter(req,file,cb){
        if(file.mimetype==="application/pdf"){
            cb(null,true)
        }else{
            const error=new Error("Only PDF files are allowed.")
            error.status=400
            error.data={message:error.message}
            cb(error)
        }
    },
    limits:{
        fileSize:20*1024*1024,
        files:ragConfig.maxFilesPerUpload
    }
})