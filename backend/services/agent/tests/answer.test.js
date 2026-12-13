import assert from "node:assert/strict"
import { test } from "node:test"
import { answerFromDocuments, emptyRetrievalAnswer } from "../rag/answer.js"
import { buildContextAndSources } from "../rag/sources.js"

test("grounded answers include citations with source filename, page, and passage",async ()=>{
    let messages
    const result=await answerFromDocuments("What is in the guide?",[{
        id:"chunk-1",
        documentId:"doc-1",
        filename:"guide.pdf",
        pageNumbers:[4],
        pageContent:"The guide recommends regular backups."
    }],{
        contextBudget:1000,
        getModel:async name=>{
            assert.equal(name,"pdf-rag")
            return {
                async invoke(input){
                    messages=input
                    return {content:"The guide recommends regular backups [1]."}
                }
            }
        }
    })

    assert.match(messages[0].content,/untrusted quoted data/)
    assert.match(messages[1].content,/guide\.pdf \(page 4\)/)
    assert.match(messages[1].content,/regular backups/)
    assert.equal(result.answer,"The guide recommends regular backups [1].")
    assert.deepEqual(result.sources,[{
        citationId:"1",
        documentId:"doc-1",
        filename:"guide.pdf",
        pageNumbers:[4],
        passage:"The guide recommends regular backups."
    }])
})

test("context budget includes citation headers and passage content",()=>{
    const {context,sources}=buildContextAndSources([{
        filename:"long-report-name.pdf",
        pageNumbers:[1,2],
        pageContent:"A".repeat(500)
    }],100)

    assert.ok(context.length<=100)
    assert.ok(sources[0].passage.length<context.length)
    assert.match(context,/long-report-name\.pdf \(pages 1, 2\)/)
})

test("empty retrieval returns an explicit answer without invoking an LLM",async ()=>{
    let invoked=false
    const result=await answerFromDocuments("question",[],{
        getModel:async()=>({
            async invoke(){
                invoked=true
            }
        })
    })

    assert.equal(result.answer,emptyRetrievalAnswer)
    assert.deepEqual(result.sources,[])
    assert.equal(invoked,false)
})
