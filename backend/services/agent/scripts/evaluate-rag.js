import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chunkPages } from "../rag/chunking.js"
import { rankWithFallback, reciprocalRankFusion } from "../rag/ranking.js"
import { calculateRetrievalMetrics } from "./evaluationMetrics.js"
import { HumanMessage, SystemMessage } from "@langchain/core/messages"

const scriptDirectory=path.dirname(fileURLToPath(import.meta.url))
const evaluationDirectory=path.resolve(scriptDirectory,"../evaluation")
const dataset=JSON.parse(await readFile(
    path.join(evaluationDirectory,"sample-dataset.json"),
    "utf8"
))
const vectorSize=192
const topK=4
const llmRerankingEnabled=process.env.RAG_EVAL_RERANKER==="llm"
let llmReranker
if(llmRerankingEnabled){
    const [{getModel},{buildLlmReranker}]=await Promise.all([
        import("../config/llmModels.js"),
        import("../rag/retrieval.js")
    ])
    llmReranker=buildLlmReranker(getModel)
}

const tokens=(text)=>text.toLowerCase().match(/[a-z0-9]+/g) || []

const hashEmbedding=(text)=>{
    const vector=Array(vectorSize).fill(0)
    for(const token of tokens(text)){
        let hash=2166136261
        for(let index=0;index<token.length;index++){
            hash^=token.charCodeAt(index)
            hash=Math.imul(hash,16777619)
        }
        const slot=(hash>>>0)%vectorSize
        vector[slot]+=1
    }
    const magnitude=Math.sqrt(vector.reduce((sum,value)=>sum+value*value,0)) || 1
    return vector.map(value=>value/magnitude)
}

const cosine=(left,right)=>left.reduce((sum,value,index)=>sum+value*right[index],0)

const lexicalScore=(query,text)=>{
    const terms=new Set(tokens(query))
    return tokens(text).reduce((score,token)=>score+(terms.has(token)?1:0),0)
}

const rankDense=(query,chunks)=>{
    const queryVector=hashEmbedding(query)
    return chunks
        .map(chunk=>({...chunk,score:cosine(queryVector,hashEmbedding(chunk.pageContent))}))
        .sort((left,right)=>right.score-left.score || left.id.localeCompare(right.id))
}

const rankKeyword=(query,chunks)=>chunks
    .map(chunk=>({...chunk,score:lexicalScore(query,chunk.pageContent)}))
    .filter(chunk=>chunk.score>0)
    .sort((left,right)=>right.score-left.score || left.id.localeCompare(right.id))

const rerankLexically=(query,candidates)=>[...candidates]
    .map(candidate=>({...candidate,rerankScore:lexicalScore(query,candidate.pageContent)}))
    .sort((left,right)=>right.rerankScore-left.rerankScore || left.id.localeCompare(right.id))

const uniqueDocumentIds=(ranked)=>[
    ...new Set(ranked.slice(0,topK).map(candidate=>candidate.documentId))
]

const evaluationResults={}
for(const strategy of ["fixed","semantic"]){
    const chunks=[]
    for(const document of dataset.documents){
        const documentChunks=await chunkPages(document.pages,{
            strategy,
            chunkSize:320,
            chunkOverlap:50,
            semanticThreshold:0.45,
            embedTexts:async texts=>texts.map(hashEmbedding)
        })
        documentChunks.forEach((chunk,index)=>chunks.push({
            id:`${document.documentId}-${index}`,
            documentId:document.documentId,
            filename:document.filename,
            pageNumbers:chunk.metadata.pageNumbers,
            pageContent:chunk.pageContent
        }))
    }

    evaluationResults[strategy]={}
    for(const retrievalMode of ["dense","hybrid"]){
        const before=[]
        const after=[]
        const perQuery=[]
        for(const query of dataset.queries){
            const dense=rankDense(query.query,chunks).slice(0,topK)
            const candidates=retrievalMode==="dense"
                ? dense
                : reciprocalRankFusion([
                    dense,
                    rankKeyword(query.query,chunks).slice(0,topK)
                ])
            const beforeIds=uniqueDocumentIds(candidates)
            const afterRanked=llmReranker
                ? await rankWithFallback(candidates,query.query,llmReranker)
                : rerankLexically(query.query,candidates)
            const afterIds=uniqueDocumentIds(afterRanked)
            before.push({queryId:query.queryId,retrievedDocumentIds:beforeIds})
            after.push({queryId:query.queryId,retrievedDocumentIds:afterIds})
            perQuery.push({
                queryId:query.queryId,
                beforeReranking:beforeIds,
                afterReranking:afterIds,
                relevantDocumentIds:query.relevantDocumentIds
            })
        }
        evaluationResults[strategy][retrievalMode]={
            beforeReranking:calculateRetrievalMetrics(before,dataset.queries,topK),
            afterReranking:calculateRetrievalMetrics(after,dataset.queries,topK),
            perQuery
        }
    }
}

let faithfulness={
    method:"LLM-as-judge (set RAG_EVAL_FAITHFULNESS=llm-judge to enable)",
    status:"not configured"
}
if(process.env.RAG_EVAL_FAITHFULNESS==="llm-judge"){
    const { getModel }=await import("../config/llmModels.js")
    const { answerFromDocuments }=await import("../rag/answer.js")
    const model=await getModel("pdf-rag")
    const judgments=[]
    const hybridExamples=evaluationResults.semantic.hybrid.perQuery
    for(const example of hybridExamples){
        const query=dataset.queries.find(item=>item.queryId===example.queryId)
        const candidates=dataset.documents
            .filter(document=>example.afterReranking.includes(document.documentId))
            .flatMap(document=>document.pages.map(page=>({
                id:`${document.documentId}-${page.pageNumber}`,
                documentId:document.documentId,
                filename:document.filename,
                pageNumbers:[page.pageNumber],
                pageContent:page.text
            })))
        const answer=await answerFromDocuments(query.query,candidates,{getModel})
        const judgment=await model.invoke([
            new SystemMessage("Judge faithfulness only: decide whether every factual claim in the answer is supported by the supplied passages. Return only JSON: {\"faithful\": boolean}."),
            new HumanMessage(JSON.stringify({answer:answer.answer,sources:answer.sources}))
        ])
        const parsed=JSON.parse(String(judgment.content).replace(/^```(?:json)?\s*|\s*```$/g,""))
        judgments.push({queryId:query.queryId,faithful:parsed.faithful===true})
    }
    faithfulness={
        method:"LLM-as-judge using the configured pdf-rag model; binary support judgment",
        status:"measured",
        score:judgments.length
            ? judgments.filter(judgment=>judgment.faithful).length/judgments.length
            : 0,
        judgments
    }
}

const report={
    generatedAt:new Date().toISOString(),
    dataset:"evaluation/sample-dataset.json",
    evaluationMethod:{
        dense:"Local 192-dimensional FNV token feature-hashing vectors with cosine similarity; not Gemini embeddings.",
        keyword:"Local token-overlap retrieval; production keyword retrieval uses MongoDB $text.",
        reranking:llmRerankingEnabled
            ? "Configured pdf-rag LLM reranker with fused-ranking fallback."
            : "Deterministic token-overlap reranker; set RAG_EVAL_RERANKER=llm to use the configured pdf-rag LLM.",
        chunking:"Production chunking functions with local hashed-token vectors injected for semantic boundaries."
    },
    topK,
    documentCount:dataset.documents.length,
    queryCount:dataset.queries.length,
    metrics:evaluationResults,
    faithfulness
}

await writeFile(
    path.join(evaluationDirectory,"benchmark-results.json"),
    `${JSON.stringify(report,null,2)}\n`
)

const lines=[
    "# Braincell RAG Sample Benchmark",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Dataset: ${report.documentCount} synthetic sample documents, ${report.queryCount} ground-truth queries. Top-K: ${topK}.`,
    "",
    llmRerankingEnabled
        ? "This run uses local deterministic feature-hashing embeddings (192 dimensions), token-overlap keyword retrieval, and the configured pdf-rag LLM reranker. It does not call Gemini, Qdrant, or MongoDB. Results are not production quality claims."
        : "This offline run uses local deterministic feature-hashing embeddings (192 dimensions), token-overlap keyword retrieval, and a token-overlap reranker. It does not call Gemini, Qdrant, MongoDB, or the production LLM reranker. Results are a reproducible smoke benchmark, not production quality claims.",
    "",
    "Source-document coverage is the fraction of distinct ground-truth relevant documents retrieved in the top-K results across the query set.",
    "",
    "| Chunking | Retrieval | Stage | Hit rate | Precision@K | Recall@K | MRR | Source coverage |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |"
]
for(const [strategy,modes] of Object.entries(evaluationResults)){
    for(const [mode,result] of Object.entries(modes)){
        for(const stage of ["beforeReranking","afterReranking"]){
            const metrics=result[stage]
            lines.push(
                `| ${strategy} | ${mode} | ${stage==="beforeReranking"?"Before":"After"} | ${metrics.retrievalHitRate} | ${metrics.precisionAtK} | ${metrics.recallAtK} | ${metrics.meanReciprocalRank} | ${metrics.sourceDocumentCoverage} |`
            )
        }
    }
}
lines.push(
    "",
    `Faithfulness: ${faithfulness.status} (${faithfulness.method}).`,
    "",
    "All values above are generated by this script from the committed sample dataset. Do not interpret offline proxy scores as evidence of improvement with Gemini embeddings or live services."
)
await writeFile(
    path.join(evaluationDirectory,"benchmark-report.md"),
    `${lines.join("\n")}\n`
)
console.log(`Wrote evaluation results to ${path.join(evaluationDirectory,"benchmark-results.json")}`)
console.log(`Wrote benchmark report to ${path.join(evaluationDirectory,"benchmark-report.md")}`)
