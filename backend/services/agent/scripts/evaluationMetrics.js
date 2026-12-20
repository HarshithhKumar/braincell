const round=(value)=>Math.round(value*10000)/10000

const discountedGain=(relevance)=>relevance.reduce(
    (score,isRelevant,index)=>score+(isRelevant?1/Math.log2(index+2):0),
    0
)

export const calculateRetrievalMetrics=(queryResults,groundTruth,k)=>{
    const results=new Map(queryResults.map(result=>[
        result.queryId,
        result.retrievedDocumentIds.slice(0,k)
    ]))
    const answerable=groundTruth.filter(item=>item.relevantDocumentIds.length>0)
    const unanswerable=groundTruth.filter(item=>item.relevantDocumentIds.length===0)
    let hits=0
    let precision=0
    let recall=0
    let reciprocalRank=0
    let ndcg=0
    let falsePositiveUnanswerable=0
    const allRelevant=new Set()
    const retrievedRelevant=new Set()

    for(const truth of groundTruth){
        truth.relevantDocumentIds.forEach(id=>allRelevant.add(id))
        const retrieved=results.get(truth.queryId) || []
        const relevant=new Set(truth.relevantDocumentIds)
        const relevantRetrieved=retrieved.filter(id=>relevant.has(id))
        precision+=k>0 ? relevantRetrieved.length/k : 0

        if(relevant.size===0){
            if(retrieved.length>0) falsePositiveUnanswerable++
            continue
        }

        if(relevantRetrieved.length>0){
            hits++
            const firstRelevantRank=retrieved.findIndex(id=>relevant.has(id))
            reciprocalRank+=1/(firstRelevantRank+1)
            relevantRetrieved.forEach(id=>retrievedRelevant.add(id))
        }
        recall+=relevantRetrieved.length/relevant.size
        const actual=discountedGain(retrieved.map(id=>relevant.has(id)))
        const ideal=discountedGain(
            Array.from({length:Math.min(k,relevant.size)},()=>true)
        )
        ndcg+=ideal>0 ? actual/ideal : 0
    }

    const queryCount=groundTruth.length
    return {
        retrievalHitRate:answerable.length ? round(hits/answerable.length) : 0,
        precisionAt5:queryCount ? round(precision/queryCount) : 0,
        recallAt5:answerable.length ? round(recall/answerable.length) : 0,
        meanReciprocalRank:answerable.length
            ? round(reciprocalRank/answerable.length)
            : 0,
        nDCGAt5:answerable.length ? round(ndcg/answerable.length) : 0,
        sourceDocumentCoverage:allRelevant.size
            ? round(retrievedRelevant.size/allRelevant.size)
            : 0,
        unanswerableFalsePositiveRate:unanswerable.length
            ? round(falsePositiveUnanswerable/unanswerable.length)
            : 0,
        k,
        queryCount,
        answerableQueryCount:answerable.length,
        unanswerableQueryCount:unanswerable.length
    }
}

export const calculateCitationMetrics=(queryResults,groundTruth,k)=>{
    const queriesById=new Map(groundTruth.map(query=>[query.queryId,query]))
    let correctCitations=0
    let totalCitations=0
    let queriesWithSupportedCitation=0

    for(const result of queryResults){
        const query=queriesById.get(result.queryId)
        if(!query) continue
        const citations=(result.retrievedChunks || []).slice(0,k)
        let queryHasSupportedCitation=false
        for(const citation of citations){
            totalCitations++
            const supported=(query.supportingReferences || []).some(reference=>
                reference.documentId===citation.documentId &&
                reference.pageNumbers.some(page=>
                    (citation.pageNumbers || []).includes(page)
                )
            )
            if(supported){
                correctCitations++
                queryHasSupportedCitation=true
            }
        }
        if(queryHasSupportedCitation) queriesWithSupportedCitation++
    }

    return {
        method:"Retrieved-source/page support match; this is not generated-answer citation validation.",
        correctness:totalCitations ? round(correctCitations/totalCitations) : 0,
        correctCitations,
        totalCitations,
        querySupportRate:groundTruth.length
            ? round(queriesWithSupportedCitation/groundTruth.length)
            : 0,
        queryCount:groundTruth.length,
        k
    }
}

export const summarizeLatency=(samples)=>{
    const sorted=[...samples].sort((left,right)=>left-right)
    const percentile=(fraction)=>{
        if(sorted.length===0) return 0
        return sorted[Math.max(0,Math.ceil(fraction*sorted.length)-1)]
    }
    return {
        unit:"ms",
        average:sorted.length
            ? round(sorted.reduce((sum,value)=>sum+value,0)/sorted.length)
            : 0,
        p50:round(percentile(0.5)),
        p95:round(percentile(0.95)),
        p99:round(percentile(0.99)),
        queryCount:sorted.length
    }
}
