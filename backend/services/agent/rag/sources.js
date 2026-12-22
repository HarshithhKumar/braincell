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

export const validateCitationMarkers=(answer,sources)=>{
    const sourceIds=new Set(sources.map(source=>String(source.citationId)))
    const citedIds=new Set()
    const citationPattern=/\[\s*(\d[\d\s,.;:–—-]*)\s*\]/g
    let sanitized=""
    let cursor=0
    let match

    while((match=citationPattern.exec(answer))!==null){
        const afterMarker=answer.slice(citationPattern.lastIndex)
        if(/^\s*\(/.test(afterMarker)){
            continue
        }

        sanitized+=answer.slice(cursor,match.index)
        const citationId=match[1]
        const valid=match[0]===`[${citationId}]` && sourceIds.has(citationId)
        if(valid){
            sanitized+=match[0]
            citedIds.add(citationId)
        }else if(/[ \t]$/.test(sanitized)){
            sanitized=sanitized.slice(0,-1)
        }
        cursor=citationPattern.lastIndex
    }

    sanitized+=answer.slice(cursor)
    if(citedIds.size===0){
        return {answer:emptyRetrievalAnswer,sources:[]}
    }

    return {
        answer:sanitized,
        sources:sources.filter(source=>citedIds.has(String(source.citationId)))
    }
}
