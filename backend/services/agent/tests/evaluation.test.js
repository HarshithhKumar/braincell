import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import {
    calculateCitationMetrics,
    calculateRetrievalMetrics,
    summarizeLatency
} from "../scripts/evaluationMetrics.js"

const evaluationDirectory=path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../evaluation"
)

test("curated benchmark dataset has valid supporting document and page references",async ()=>{
    const dataset=JSON.parse(await readFile(
        path.join(evaluationDirectory,"sample-dataset.json"),
        "utf8"
    ))
    const documents=new Map(dataset.documents.map(document=>[
        document.documentId,
        document
    ]))

    assert.ok(dataset.documents.length>=10 && dataset.documents.length<=20)
    assert.ok(dataset.queries.length>=40 && dataset.queries.length<=60)
    assert.equal(dataset.queries.filter(query=>query.category==="unanswerable").length,10)
    for(const query of dataset.queries){
        const supportedDocuments=new Set(
            query.supportingReferences.map(reference=>reference.documentId)
        )
        assert.deepEqual(
            [...supportedDocuments].sort(),
            [...query.relevantDocumentIds].sort(),
            query.queryId
        )
        for(const reference of query.supportingReferences){
            const document=documents.get(reference.documentId)
            assert.ok(document,`${query.queryId} has unknown document`)
            for(const pageNumber of reference.pageNumbers){
                const page=document.pages.find(item=>item.pageNumber===pageNumber)
                assert.ok(page,`${query.queryId} has unknown page`)
                assert.ok(
                    page.text.includes(reference.passage),
                    `${query.queryId} supporting passage is not in its labeled page`
                )
            }
        }
    }
})

test("retrieval evaluation calculates ranked metrics and handles unanswerable questions",()=>{
    const metrics=calculateRetrievalMetrics([
        {queryId:"q1",retrievedDocumentIds:["a","b"]},
        {queryId:"q2",retrievedDocumentIds:["a","c"]},
        {queryId:"q3",retrievedDocumentIds:["a"]}
    ],[
        {queryId:"q1",relevantDocumentIds:["a"]},
        {queryId:"q2",relevantDocumentIds:["b","c"]},
        {queryId:"q3",relevantDocumentIds:[]}
    ],5)

    assert.deepEqual(metrics,{
        retrievalHitRate:1,
        precisionAt5:0.1333,
        recallAt5:0.75,
        meanReciprocalRank:0.75,
        nDCGAt5:0.6934,
        sourceDocumentCoverage:0.6667,
        unanswerableFalsePositiveRate:1,
        k:5,
        queryCount:3,
        answerableQueryCount:2,
        unanswerableQueryCount:1
    })
})

test("citation metrics require both a relevant document and a supporting page",()=>{
    const metrics=calculateCitationMetrics([
        {
            queryId:"q1",
            retrievedChunks:[
                {documentId:"a",pageNumbers:[2]},
                {documentId:"a",pageNumbers:[7]},
                {documentId:"b",pageNumbers:[3]}
            ]
        },
        {queryId:"q2",retrievedChunks:[{documentId:"a",pageNumbers:[2]}]}
    ],[
        {
            queryId:"q1",
            supportingReferences:[{documentId:"a",pageNumbers:[2]}]
        },
        {queryId:"q2",supportingReferences:[]}
    ],5)

    assert.equal(metrics.correctness,0.25)
    assert.equal(metrics.correctCitations,1)
    assert.equal(metrics.totalCitations,4)
    assert.equal(metrics.querySupportRate,0.5)
})

test("latency summary reports average and nearest-rank percentiles",()=>{
    assert.deepEqual(summarizeLatency([4,1,3,2]),{
        unit:"ms",
        average:2.5,
        p50:2,
        p95:4,
        p99:4,
        queryCount:4
    })
})
