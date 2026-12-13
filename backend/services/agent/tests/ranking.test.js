import assert from "node:assert/strict"
import { test } from "node:test"
import { rankWithFallback, reciprocalRankFusion } from "../rag/ranking.js"

test("reciprocal rank fusion combines rankings and deduplicates chunks",()=>{
    const fused=reciprocalRankFusion([
        [{id:"a"},{id:"b"}],
        [{id:"b"},{id:"c"}]
    ],10)

    assert.deepEqual(fused.map(candidate=>candidate.id),["b","a","c"])
    assert.ok(fused[0].rrfScore>fused[1].rrfScore)
})

test("reranking failure safely falls back to fused order",async t=>{
    t.mock.method(console,"error",()=>{})
    const fused=[{id:"a"},{id:"b"}]
    const ranked=await rankWithFallback(fused,"question",async()=>{
        throw new Error("provider unavailable")
    })

    assert.deepEqual(ranked,fused)
})

test("reranker cannot inject candidates outside the user-filtered result set",async t=>{
    t.mock.method(console,"error",()=>{})
    const fused=[{id:"private-1"},{id:"private-2"}]
    const ranked=await rankWithFallback(fused,"question",async()=>{
        return [{id:"other-user-document"}]
    })

    assert.deepEqual(ranked,fused)
})
