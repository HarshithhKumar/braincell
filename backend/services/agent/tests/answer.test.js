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

test("unknown citation IDs are removed while Markdown links and unrelated brackets remain",async ()=>{
    const result=await answerFromDocuments("question",[{
        id:"chunk-1",
        documentId:"doc-1",
        filename:"guide.pdf",
        pageNumbers:[4],
        pageContent:"Supported passage."
    }],{
        contextBudget:1000,
        getModel:async()=>({
            async invoke(){
                return {
                    content:"Supported claim [1]. Unsupported claim [8]. See [reference] and [42](https://example.com)."
                }
            }
        })
    })

    assert.equal(
        result.answer,
        "Supported claim [1]. Unsupported claim. See [reference] and [42](https://example.com)."
    )
    assert.equal(result.sources.length,1)
    assert.equal(result.sources[0].filename,"guide.pdf")
    assert.deepEqual(result.sources[0].pageNumbers,[4])
    assert.equal(result.sources[0].passage,"Supported passage.")
})

test("malformed numeric citations are removed without changing other bracketed text",async ()=>{
    const result=await answerFromDocuments("question",[{
        id:"chunk-1",
        documentId:"doc-1",
        filename:"guide.pdf",
        pageNumbers:[1],
        pageContent:"Supported passage."
    }],{
        contextBudget:1000,
        getModel:async()=>({
            async invoke(){
                return {content:"Claim [ 1 ] and [1,] are malformed. Keep [section 1] and [abc]."}
            }
        })
    })

    assert.equal(
        result.answer,
        "I couldn't find this information in your indexed documents."
    )
    assert.deepEqual(result.sources,[])
})

test("repeated valid citations are preserved",async ()=>{
    const result=await answerFromDocuments("question",[{
        id:"chunk-1",
        documentId:"doc-1",
        filename:"guide.pdf",
        pageNumbers:[2],
        pageContent:"Supported passage."
    }],{
        contextBudget:1000,
        getModel:async()=>({
            async invoke(){
                return {content:"First claim [1]. Another supported claim [1]."}
            }
        })
    })

    assert.equal(result.answer,"First claim [1]. Another supported claim [1].")
    assert.equal(result.sources.length,1)
})

test("mixed citations keep valid markers and matching source metadata only",async ()=>{
    const result=await answerFromDocuments("question",[
        {
            id:"chunk-1",
            documentId:"doc-1",
            filename:"one.pdf",
            pageNumbers:[2],
            pageContent:"First passage."
        },
        {
            id:"chunk-2",
            documentId:"doc-2",
            filename:"two.pdf",
            pageNumbers:[5],
            pageContent:"Second passage."
        }
    ],{
        contextBudget:1000,
        getModel:async()=>({
            async invoke(){
                return {content:"Supported [1], unsupported [3], supported [2]."}
            }
        })
    })

    assert.equal(result.answer,"Supported [1], unsupported, supported [2].")
    assert.deepEqual(result.sources.map(source=>source.filename),["one.pdf","two.pdf"])
    assert.deepEqual(result.sources.map(source=>source.pageNumbers),[[2],[5]])
    assert.deepEqual(result.sources.map(source=>source.passage),["First passage.","Second passage."])
})

test("factual answers without valid citations return the insufficient-evidence response",async ()=>{
    const result=await answerFromDocuments("question",[{
        id:"chunk-1",
        documentId:"doc-1",
        filename:"guide.pdf",
        pageNumbers:[4],
        pageContent:"Unrelated passage."
    }],{
        contextBudget:1000,
        getModel:async()=>({
            async invoke(){
                return {content:"The answer is forty-two."}
            }
        })
    })

    assert.equal(result.answer,emptyRetrievalAnswer)
    assert.deepEqual(result.sources,[])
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
