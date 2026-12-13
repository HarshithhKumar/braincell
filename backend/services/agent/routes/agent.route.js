import express from "express"
import { agent } from "../controllers/agent.controller.js"
import multer,{ documentUpload } from "../config/multer.js"
import { ragConfig } from "../config/rag.js"
import {
    deleteDocument,
    listDocuments,
    queryDocuments,
    uploadDocuments
} from "../controllers/documents.controller.js"

const router=express.Router()

router.post("/chat",multer.single("file"),agent)
router.post(
    "/documents",
    documentUpload.array("files",ragConfig.maxFilesPerUpload),
    uploadDocuments
)
router.get("/documents",listDocuments)
router.delete("/documents/:documentId",deleteDocument)
router.post("/documents/query",queryDocuments)
export default router