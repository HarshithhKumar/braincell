export const reciprocalRankFusion=(rankings,constant=60)=>{
    const candidates=new Map()
    for(const ranking of rankings){
        ranking.forEach((candidate,index)=>{
            const id=candidate.chunkId || candidate.id
            if(!id) return
            const existing=candidates.get(id)
            if(existing){
                existing.rrfScore+=1/(constant+index+1)
            }else{
                candidates.set(id,{
                    ...candidate,
                    id,
                    chunkId:id,
                    rrfScore:1/(constant+index+1)
                })
            }
        })
    }
    return [...candidates.values()].sort((left,right)=>right.rrfScore-left.rrfScore)
}

export const rankWithFallback=async (candidates,query,reranker)=>{
    if(typeof reranker!=="function" || candidates.length===0){
        return candidates
    }
    try{
        const ranked=await reranker(candidates,query)
        if(!Array.isArray(ranked) || ranked.length===0){
            throw new Error("Reranker returned no candidates")
        }
        const candidateIds=new Set(candidates.map(candidate=>candidate.id))
        const rankedIds=new Set()
        for(const candidate of ranked){
            if(!candidateIds.has(candidate.id) || rankedIds.has(candidate.id)){
                throw new Error("Reranker returned invalid candidate identifiers")
            }
            rankedIds.add(candidate.id)
        }
        const byId=new Map(candidates.map(candidate=>[candidate.id,candidate]))
        return [
            ...ranked.map(candidate=>byId.get(candidate.id)),
            ...candidates.filter(candidate=>!rankedIds.has(candidate.id))
        ]
    }catch(error){
        console.error("RAG reranking failed; using fused rankings",error)
        return candidates
    }
}
