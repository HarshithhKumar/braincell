import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters"

const normalizePages=(pages)=>{
    if(!Array.isArray(pages)){
        throw new TypeError("PDF pages must be an array")
    }
    return pages
        .map((page,index)=>({
            pageNumber:Number.isInteger(page.pageNumber) && page.pageNumber>0
                ? page.pageNumber
                : index+1,
            text:typeof page.text==="string" ? page.text.trim() : ""
        }))
        .filter(page=>page.text.length>0)
}

const uniquePageNumbers=(segments)=>[...new Set(segments.map(segment=>segment.pageNumber))]

const cosineSimilarity=(left,right)=>{
    if(!Array.isArray(left) || !Array.isArray(right) || left.length!==right.length){
        throw new TypeError("Semantic embeddings must have matching vector dimensions")
    }
    let dot=0
    let leftMagnitude=0
    let rightMagnitude=0
    for(let index=0;index<left.length;index++){
        dot+=left[index]*right[index]
        leftMagnitude+=left[index]**2
        rightMagnitude+=right[index]**2
    }
    const denominator=Math.sqrt(leftMagnitude*rightMagnitude)
    return denominator===0 ? 0 : dot/denominator
}

const splitSentences=(text)=>{
    const paragraphs=text.split(/\n\s*\n/)
    return paragraphs.flatMap(paragraph=>{
        const sentences=paragraph.match(/[^.!?]+[.!?]+(?:["')\]]+)?|[^.!?]+$/g) || []
        return sentences.map(sentence=>sentence.trim()).filter(Boolean)
    })
}

const splitLongSegment=async (segment,maxChunkSize)=>{
    if(segment.text.length<=maxChunkSize){
        return [segment]
    }
    const splitter=new RecursiveCharacterTextSplitter({
        chunkSize:maxChunkSize,
        chunkOverlap:0
    })
    const parts=await splitter.splitText(segment.text)
    return parts.map(text=>({...segment,text}))
}

const fixedSizeChunks=async (pages,{chunkSize,chunkOverlap})=>{
    if(chunkOverlap>=chunkSize){
        throw new RangeError("Chunk overlap must be smaller than chunk size")
    }
    const splitter=new RecursiveCharacterTextSplitter({chunkSize,chunkOverlap})
    const chunks=[]
    for(const page of pages){
        const documents=await splitter.createDocuments(
            [page.text],
            [{pageNumbers:[page.pageNumber]}]
        )
        for(const document of documents){
            chunks.push({
                pageContent:document.pageContent,
                metadata:{
                    pageNumbers:document.metadata.pageNumbers,
                    chunkIndex:chunks.length
                }
            })
        }
    }
    return chunks
}

const semanticChunks=async (pages,{
    maxChunkSize,
    semanticThreshold,
    embedTexts
})=>{
    if(typeof embedTexts!=="function"){
        throw new TypeError("Semantic chunking requires an embedding function")
    }
    const segments=[]
    for(const page of pages){
        for(const text of splitSentences(page.text)){
            segments.push(...await splitLongSegment({pageNumber:page.pageNumber,text},maxChunkSize))
        }
    }
    if(segments.length===0){
        return []
    }

    const vectors=await embedTexts(segments.map(segment=>segment.text))
    if(!Array.isArray(vectors) || vectors.length!==segments.length){
        throw new Error("Semantic embedding returned an unexpected number of vectors")
    }

    const groups=[]
    let current=[]
    let currentLength=0
    for(let index=0;index<segments.length;index++){
        const segment=segments[index]
        const nextLength=currentLength+(current.length>0 ? 1 : 0)+segment.text.length
        const similarity=index===0 ? 1 : cosineSimilarity(vectors[index-1],vectors[index])
        if(current.length>0 && (
            similarity<semanticThreshold ||
            nextLength>maxChunkSize
        )){
            groups.push(current)
            current=[]
            currentLength=0
        }
        current.push(segment)
        currentLength+=(currentLength>0 ? 1 : 0)+segment.text.length
    }
    if(current.length>0){
        groups.push(current)
    }

    return groups.map((group,chunkIndex)=>({
        pageContent:group.map(segment=>segment.text).join(" "),
        metadata:{
            pageNumbers:uniquePageNumbers(group),
            chunkIndex
        }
    }))
}

export const chunkPages=async (sourcePages,{
    strategy="fixed",
    chunkSize=1000,
    chunkOverlap=200,
    semanticThreshold=0.58,
    embedTexts
}={})=>{
    const pages=normalizePages(sourcePages)
    if(strategy==="fixed"){
        return fixedSizeChunks(pages,{chunkSize,chunkOverlap})
    }
    if(strategy==="semantic"){
        return semanticChunks(pages,{
            maxChunkSize:chunkSize,
            semanticThreshold,
            embedTexts
        })
    }
    throw new TypeError("Chunking strategy must be fixed or semantic")
}

export { cosineSimilarity, splitSentences }
