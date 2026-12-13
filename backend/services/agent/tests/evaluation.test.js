import assert from "node:assert/strict"
import { test } from "node:test"
import { calculateRetrievalMetrics } from "../scripts/evaluationMetrics.js"

test("retrieval evaluation calculates hit rate, precision, recall, MRR, and source coverage",()=>{
    const metrics=calculateRetrievalMetrics([
        {queryId:"q1",retrievedDocumentIds:["a","b"]},
        {queryId:"q2",retrievedDocumentIds:["c","a"]}
    ],[
        {queryId:"q1",relevantDocumentIds:["a"]},
        {queryId:"q2",relevantDocumentIds:["b","c"]}
    ],2)

    assert.deepEqual(metrics,{
        retrievalHitRate:1,
        precisionAtK:0.5,
        recallAtK:0.75,
        meanReciprocalRank:1,
        sourceDocumentCoverage:0.6667,
        k:2,
        queryCount:2
    })
})
