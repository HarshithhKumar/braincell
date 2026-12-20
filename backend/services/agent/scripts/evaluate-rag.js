import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { performance } from "node:perf_hooks"
import { chunkPages } from "../rag/chunking.js"
import { rankWithFallback, reciprocalRankFusion } from "../rag/ranking.js"
import {
    calculateCitationMetrics,
    calculateRetrievalMetrics,
    summarizeLatency
} from "./evaluationMetrics.js"
import { configurations, topK } from "./benchmarkConfig.js"

const scriptDirectory=path.dirname(fileURLToPath(import.meta.url))
const evaluationDirectory=path.resolve(scriptDirectory,"../evaluation")
const dataset=JSON.parse(await readFile(
    path.join(evaluationDirectory,"sample-dataset.json"),
    "utf8"
))
const mode=process.argv.includes("--mode")
    ? process.argv[process.argv.indexOf("--mode")+1]
    : process.env.RAG_EVAL_MODE || "offline"

const tokens=(text)=>text.toLowerCase().match(/[a-z0-9]+/g) || []

const hashEmbedding=(text)=>{
    const vector=Array(192).fill(0)
    for(const token of tokens(text)){
        let hash=2166136261
        for(let index=0;index<token.length;index++){
            hash^=token.charCodeAt(index)
            hash=Math.imul(hash,16777619)
        }
        vector[(hash>>>0)%vector.length]++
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
        .map(chunk=>({
            ...chunk,
            score:cosine(queryVector,hashEmbedding(chunk.pageContent))
        }))
        .sort((left,right)=>right.score-left.score || left.id.localeCompare(right.id))
}

const rankKeyword=(query,chunks)=>chunks
    .map(chunk=>({...chunk,score:lexicalScore(query,chunk.pageContent)}))
    .filter(chunk=>chunk.score>0)
    .sort((left,right)=>right.score-left.score || left.id.localeCompare(right.id))

const rerankDeterministically=(query,candidates)=>[...candidates]
    .map((candidate,index)=>({
        ...candidate,
        rerankScore:lexicalScore(query,candidate.pageContent),
        originalRank:index
    }))
    .sort((left,right)=>
        right.rerankScore-left.rerankScore ||
        left.originalRank-right.originalRank
    )

const buildChunks=async (strategy)=>{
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
            id:`${document.documentId}-chunk-${index}`,
            documentId:document.documentId,
            filename:document.filename,
            pageNumbers:chunk.metadata.pageNumbers,
            pageContent:chunk.pageContent
        }))
    }
    return chunks
}

const uniqueDocumentIds=(ranked)=>[
    ...new Set(ranked.map(candidate=>candidate.documentId))
].slice(0,topK)

const publicChunk=(candidate,rank)=>({
    rank,
    chunkId:candidate.id,
    documentId:candidate.documentId,
    filename:candidate.filename,
    pageNumbers:candidate.pageNumbers,
    score:candidate.rrfScore ?? candidate.score ?? null,
    passage:candidate.pageContent
})

const evaluateOffline=async ()=>{
    const chunksByStrategy={
        fixed:await buildChunks("fixed"),
        semantic:await buildChunks("semantic")
    }
    const results={}

    for(const configuration of configurations){
        const rankedQueries=[]
        const latencySamples=[]
        const chunks=chunksByStrategy[configuration.chunking]
        for(const query of dataset.queries){
            const started=performance.now()
            const dense=rankDense(query.query,chunks).slice(0,topK)
            const ranked=configuration.retrieval==="dense"
                ? dense
                : reciprocalRankFusion([
                    dense,
                    rankKeyword(query.query,chunks).slice(0,topK)
                ])
            let finalRanked=ranked
            if(configuration.reranking){
                const reranked=await rankWithFallback(
                    ranked.slice(0,6),
                    query.query,
                    async (candidates,text)=>rerankDeterministically(text,candidates)
                )
                finalRanked=[
                    ...reranked,
                    ...ranked.slice(6)
                ]
            }
            const latencyMs=performance.now()-started
            latencySamples.push(latencyMs)
            rankedQueries.push({
                queryId:query.queryId,
                query:query.query,
                category:query.category,
                answerable:query.relevantDocumentIds.length>0,
                relevantDocumentIds:query.relevantDocumentIds,
                supportingReferences:query.supportingReferences,
                retrievedDocumentIds:uniqueDocumentIds(finalRanked),
                retrievedChunks:finalRanked
                    .slice(0,topK)
                    .map((candidate,index)=>publicChunk(candidate,index+1)),
                latencyMs:Number(latencyMs.toFixed(4))
            })
        }
        results[configuration.id]={
            configuration,
            metrics:calculateRetrievalMetrics(
                rankedQueries,
                dataset.queries,
                topK
            ),
            citationMetrics:calculateCitationMetrics(
                rankedQueries,
                dataset.queries,
                topK
            ),
            latency:summarizeLatency(latencySamples),
            perQuery:rankedQueries
        }
    }

    return {
        results,
        chunkingParameters:{
            chunkSize:320,
            chunkOverlap:50,
            semanticThreshold:0.45
        },
        models:{
            embeddings:"Deterministic local 192-dimensional FNV token feature hashing; not a provider embedding model.",
            reranker:"Deterministic token-overlap ordering; not a provider reranker.",
            answerGenerator:"Not used in offline retrieval benchmark."
        },
        faithfulness:{
            status:"not_measured",
            evaluator:"Unavailable in offline retrieval-only mode; no answers are generated or judged.",
            optionalLiveMethod:"Set RAG_EVAL_FAITHFULNESS=llm-judge in live mode to use the configured pdf-rag chat model as a binary LLM-as-judge."
        },
        tokenUsage:{
            status:"unavailable",
            reason:"The offline proxies do not provide provider usage data."
        },
        estimatedModelCost:{
            status:"unavailable",
            reason:"No provider calls or reliable provider usage data are available offline."
        }
    }
}

const renderReport=(report)=>{
    const lines=[
        "# Braincell RAG Reproducible Benchmark",
        "",
        `Generated: ${report.generatedAt}`,
        "",
        `Mode: **${report.mode}** (${report.evaluationStatus}). Dataset: **${report.dataset.documentCount} documents**, **${report.dataset.queryCount} queries** (${report.dataset.queryCounts.direct} direct, ${report.dataset.queryCounts["multi-document"]} multi-document, ${report.dataset.queryCounts.unanswerable} unanswerable). Top-K: ${report.topK}.`,
        "",
        `Dataset license/content: ${report.dataset.license}`,
        "",
        `Models: ${JSON.stringify(report.models)}`,
        "",
        `Chunking parameters: ${JSON.stringify(report.chunkingParameters)}`,
        "",
        "## Methodology and configurations",
        "",
        report.methodology,
        "",
        "| Configuration | Hit rate | Precision@5 | Recall@5 | MRR | nDCG@5 | Source coverage | Unanswerable FP rate | Citation correctness* | Avg latency (ms) | p50 (ms) | p95 (ms) |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
    ]
    for(const configuration of configurations){
        const result=report.results[configuration.id]
        if(!result) continue
        const metrics=result.metrics
        lines.push(
            `| ${configuration.label} | ${metrics.retrievalHitRate} | ${metrics.precisionAt5} | ${metrics.recallAt5} | ${metrics.meanReciprocalRank} | ${metrics.nDCGAt5} | ${metrics.sourceDocumentCoverage} | ${metrics.unanswerableFalsePositiveRate} | ${result.citationMetrics.correctness} | ${result.latency.average} | ${result.latency.p50} | ${result.latency.p95} |`
        )
    }
    lines.push(
        "",
        "*Citation correctness is a retrieval-evidence proxy: the fraction of top-5 retrieved chunk/page sources matching labeled supporting pages. It does not evaluate generated answer citations.",
        "",
        "## Additional measures",
        "",
        `- Latency is query retrieval plus ranking time; chunking/indexing is excluded. Percentiles use nearest-rank calculation. Offline wall-clock latency is environment-dependent.`,
        `- Faithfulness: **${report.faithfulness.status}**. ${report.faithfulness.evaluator}`,
        `- Token usage: **${report.tokenUsage.status}**. ${report.tokenUsage.reason}`,
        `- Estimated model cost: **${report.estimatedModelCost.status}**. ${report.estimatedModelCost.reason}`,
        `- Live evaluation: **${report.liveEvaluation.status}**. ${report.liveEvaluation.reason}`,
        "",
        "## Reproduction",
        "",
        "From `backend/services/agent`, run `npm run evaluate:rag` for deterministic offline retrieval. For live evaluation use `npm run evaluate:rag -- --mode live`. Set `RAG_EVAL_MONGODB_URI` to an empty database named `braincell_rag_eval_*`, `RAG_EVAL_QDRANT_COLLECTION` to a new collection named `braincell_rag_eval_*`, `GOOGLE_API_KEY` (or `GEMINI_API_KEY`), `QDRANT_URL` (and `QDRANT_API_KEY` when required), and `GROQ_API_KEY` for the configured reranker. Live mode refuses an existing evaluation database or Qdrant collection, uses only those dedicated resources, and removes the created database and collection after completion. Faithfulness judging is optional via `RAG_EVAL_FAITHFULNESS=llm-judge`.",
        "",
        "## Limitations",
        "",
        ...report.limitations.map(limitation=>`- ${limitation}`),
        "",
        "Complete ranked per-query chunks, supporting labels, and timing samples are in `benchmark-results.json`."
    )
    return `${lines.join("\n")}\n`
}

const writeReport=async (report)=>{
    await writeFile(
        path.join(evaluationDirectory,"benchmark-results.json"),
        `${JSON.stringify(report,null,2)}\n`
    )
    await writeFile(
        path.join(evaluationDirectory,"benchmark-report.md"),
        renderReport(report)
    )
}

let run
if(mode==="offline"){
    run=await evaluateOffline()
}else if(mode==="live"){
    const { evaluateLive }=await import("./liveEvaluation.js")
    run=await evaluateLive(dataset)
}else{
    throw new Error(`Unknown evaluation mode "${mode}". Use offline or live.`)
}

const report={
    schemaVersion:2,
    generatedAt:new Date().toISOString(),
    mode,
    evaluationStatus:run.status || "measured",
    dataset:{
        id:dataset.datasetId,
        license:dataset.license,
        path:"evaluation/sample-dataset.json",
        documentCount:dataset.documents.length,
        queryCount:dataset.queries.length,
        queryCounts:Object.fromEntries(
            ["direct","multi-document","unanswerable"].map(category=>[
                category,
                dataset.queries.filter(query=>query.category===category).length
            ])
        )
    },
    topK,
    chunkingParameters:run.chunkingParameters || null,
    configurations,
    models:run.models,
    methodology:mode==="offline"
        ? "The production chunkPages implementation and production reciprocal-rank fusion are reused. Offline dense ranking uses deterministic FNV token feature-hashing vectors and cosine similarity; keyword ranking and reranking use deterministic token overlap. These are local proxies, not provider or production retrieval results. Hit rate, MRR, Recall@5, and binary-relevance nDCG@5 average answerable queries; Precision@5 includes all queries, so false-positive retrieval on unanswerable queries is penalized. Source-document coverage is the fraction of unique labeled relevant documents retrieved in top-5 document ranks."
        : run.status==="skipped"
            ? "Live evaluation was skipped; no live provider, Qdrant, or MongoDB result is reported."
            : "Live measurements use actual Gemini embeddings, isolated Qdrant vector search, isolated MongoDB text search, production reciprocal-rank fusion, and the configured production reranker. The production chunkPages implementation and identical benchmark labels/queries are used. Hit rate, MRR, Recall@5, and binary-relevance nDCG@5 average answerable queries; Precision@5 includes all queries. Source-document coverage is the fraction of unique labeled relevant documents retrieved in top-5 document ranks.",
    results:run.results,
    liveEvaluation:mode==="offline"
        ? {
            status:"not_run",
            reason:"Offline mode selected; live evaluation is opt-in and was not run. It requires dedicated RAG_EVAL_MONGODB_URI and RAG_EVAL_QDRANT_COLLECTION resources, plus Gemini, Qdrant, and configured reranker credentials."
        }
        : {
            status:run.status,
            reason:run.reason || (
                run.status==="measured"
                    ? "Live results were measured against isolated evaluation resources."
                    : "Live evaluation did not run."
            )
        },
    faithfulness:run.faithfulness,
    tokenUsage:run.tokenUsage,
    estimatedModelCost:run.estimatedModelCost,
    limitations:mode==="offline"
        ? [
            "Offline embeddings, keyword retrieval, and reranking are deterministic local proxies; their scores must not be presented as Gemini, Qdrant, MongoDB, or production reranker results.",
            "Faithfulness is not measured because offline mode does not generate answers; optional live LLM-as-judge evaluation is separately identified.",
            "Citation correctness checks retrieved source/page references against labels, not citation markers in generated answers.",
            "Latency is a local wall-clock measurement and varies by machine/runtime; accuracy metrics are deterministic."
        ]
        : [
            "Results apply only to this small curated synthetic dataset and isolated evaluation resources; they do not establish production performance.",
            "Live service latency includes provider/network variability; no provider token/cost data is reported unless reliably available.",
            "Citation correctness checks retrieved source/page references against labels, not citation markers in generated answers."
        ]
}

await writeReport(report)
console.log(`Mode: ${mode}`)
console.log(`Wrote evaluation results to ${path.join(evaluationDirectory,"benchmark-results.json")}`)
console.log(`Wrote benchmark report to ${path.join(evaluationDirectory,"benchmark-report.md")}`)
