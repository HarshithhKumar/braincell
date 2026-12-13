const round=(value)=>Math.round(value*10000)/10000

export const calculateRetrievalMetrics=(queryResults,groundTruth,k)=>{
    const truths=new Map(groundTruth.map(item=>[
        item.queryId,
        new Set(item.relevantDocumentIds)
    ]))
    let hits=0
    let precision=0
    let recall=0
    let reciprocalRank=0
    const allRelevant=new Set()
    const retrievedRelevant=new Set()

    for(const truth of groundTruth){
        truth.relevantDocumentIds.forEach(id=>allRelevant.add(id))
    }

    for(const result of queryResults){
        const relevant=truths.get(result.queryId) || new Set()
        const retrieved=result.retrievedDocumentIds.slice(0,k)
        const relevantRetrieved=retrieved.filter(id=>relevant.has(id))
        if(relevantRetrieved.length>0){
            hits++
            const firstRelevantRank=retrieved.findIndex(id=>relevant.has(id))
            reciprocalRank+=1/(firstRelevantRank+1)
            relevantRetrieved.forEach(id=>retrievedRelevant.add(id))
        }
        precision+=k>0 ? relevantRetrieved.length/k : 0
        recall+=relevant.size>0 ? relevantRetrieved.length/relevant.size : 0
    }

    const queryCount=queryResults.length
    return {
        retrievalHitRate:queryCount ? round(hits/queryCount) : 0,
        precisionAtK:queryCount ? round(precision/queryCount) : 0,
        recallAtK:queryCount ? round(recall/queryCount) : 0,
        meanReciprocalRank:queryCount ? round(reciprocalRank/queryCount) : 0,
        sourceDocumentCoverage:allRelevant.size ? round(retrievedRelevant.size/allRelevant.size) : 0,
        k,
        queryCount
    }
}
