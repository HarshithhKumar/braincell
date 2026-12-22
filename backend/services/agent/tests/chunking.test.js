import assert from "node:assert/strict"
import { test } from "node:test"
import { chunkPages } from "../rag/chunking.js"

test("fixed-size chunking applies the configured overlap",async ()=>{
    const chunks=await chunkPages([
        {pageNumber:1,text:"abcdefghijklmnopqrstuvwxyz0123456789"}
    ],{
        strategy:"fixed",
        chunkSize:10,
        chunkOverlap:3
    })

    assert.ok(chunks.length>1)
    assert.equal(
        chunks[0].pageContent.slice(-3),
        chunks[1].pageContent.slice(0,3)
    )
})

test("fixed-size chunking keeps page metadata on every chunk",async ()=>{
    const chunks=await chunkPages([
        {pageNumber:3,text:"Alpha one. Bravo two. Charlie three."},
        {pageNumber:4,text:"Delta four. Echo five."}
    ],{
        strategy:"fixed",
        chunkSize:18,
        chunkOverlap:3
    })

    assert.ok(chunks.length>2)
    assert.ok(chunks.some(chunk=>chunk.metadata.pageNumbers.includes(3)))
    assert.ok(chunks.some(chunk=>chunk.metadata.pageNumbers.includes(4)))
    assert.ok(chunks.every(chunk=>chunk.pageContent.length<=18))
    assert.equal(new Set(chunks.map(chunk=>chunk.metadata.chunkIndex)).size,chunks.length)
})

test("semantic chunking groups adjacent related sentences and keeps page references",async ()=>{
    const chunks=await chunkPages([
        {
            pageNumber:1,
            text:"Orchids grow well in indirect light. They prefer humid air."
        },
        {
            pageNumber:2,
            text:"The Mars rover studies ancient rocks."
        }
    ],{
        strategy:"semantic",
        chunkSize:200,
        semanticThreshold:0.7,
        embedTexts:async texts=>texts.map(text=>
            text.startsWith("Orchids") || text.startsWith("They")
                ? [1,0]
                : [0,1]
        )
    })

    assert.equal(chunks.length,2)
    assert.match(chunks[0].pageContent,/Orchids.*humid air/)
    assert.deepEqual(chunks[0].metadata.pageNumbers,[1])
    assert.deepEqual(chunks[1].metadata.pageNumbers,[2])
})

test("semantic chunking splits at the configured maximum",async ()=>{
    const chunks=await chunkPages([
        {pageNumber:7,text:"First short sentence. Second short sentence."}
    ],{
        strategy:"semantic",
        chunkSize:22,
        semanticThreshold:-1,
        embedTexts:async texts=>texts.map(()=>[1,0])
    })

    assert.ok(chunks.length>1)
    assert.ok(chunks.every(chunk=>chunk.pageContent.length<=22))
    assert.ok(chunks.every(chunk=>chunk.metadata.pageNumbers[0]===7))
})
