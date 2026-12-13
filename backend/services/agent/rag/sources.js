export const buildContextAndSources=(candidates,budget)=>{
    let used=0
    const sources=[]
    const blocks=[]
    for(const candidate of candidates){
        const citationId=String(sources.length+1)
        const pageNumbers=[...new Set(candidate.pageNumbers || candidate.metadata?.pageNumbers || [])]
        const filename=candidate.filename || candidate.metadata?.filename || "Unknown document"
        const pageLabel=`page${pageNumbers.length===1?"":"s"} ${pageNumbers.join(", ")}`
        const header=`[${citationId}] ${filename} (${pageLabel})\n`
        const separator=blocks.length>0 ? 2 : 0
        const remaining=budget-used-separator-header.length
        if(remaining<=0) break
        const passage=candidate.pageContent.slice(0,remaining).trim()
        if(!passage) break
        const source={
            citationId,
            documentId:candidate.documentId || candidate.metadata?.documentId,
            filename,
            pageNumbers,
            passage
        }
        sources.push(source)
        blocks.push(`${header}${passage}`)
        used+=separator+header.length+passage.length
    }
    return {context:blocks.join("\n\n"),sources}
}

export const emptyRetrievalAnswer="I couldn't find this information in your indexed documents."
