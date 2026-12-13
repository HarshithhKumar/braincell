import assert from "node:assert/strict"
import { test } from "node:test"
import { createHybridRetriever } from "../rag/retrieval.js"

test("hybrid retrieval applies user and ready-document filters before ranking",async ()=>{
    let vectorFilter
    let keywordFilter
    const DocumentModel={
        find(filter){
            assert.deepEqual(filter,{userId:"user-1",processingStatus:"ready"})
            return {
                select(){return this},
                async lean(){
                    return [{documentId:"doc-1"}]
                }
            }
        }
    }
    const ChunkModel={
        find(filter){
            keywordFilter=filter
            return {
                sort(){return this},
                limit(){return this},
                async lean(){
                    return [{
                        chunkId:"chunk-1",
                        documentId:"doc-1",
                        userId:"user-1",
                        filename:"guide.pdf",
                        pageNumbers:[2],
                        content:"keyword result"
                    }]
                }
            }
        }
    }
    const retrieve=createHybridRetriever({
        DocumentModel,
        ChunkModel,
        vectorStoreFactory:async()=>({
            async similaritySearch(query,limit,filter){
                vectorFilter=filter
                assert.equal(query,"query")
                assert.equal(limit,5)
                return [
                    {
                        id:"chunk-1",
                        pageContent:"dense result",
                        metadata:{
                            chunkId:"chunk-1",
                            documentId:"doc-1",
                            userId:"user-1",
                            filename:"guide.pdf",
                            pageNumbers:[2]
                        }
                    },
                    {
                        id:"foreign",
                        pageContent:"private result",
                        metadata:{
                            chunkId:"foreign",
                            documentId:"doc-foreign",
                            userId:"user-2"
                        }
                    }
                ]
            }
        }),
        config:{topK:5,rerankLimit:5,rrfConstant:60},
        reranker:async candidates=>candidates,
        logger:{error(){}}
    })

    const result=await retrieve({query:"query",userId:"user-1"})

    assert.deepEqual(vectorFilter,{
        must:[
            {key:"metadata.userId",match:{value:"user-1"}},
            {key:"metadata.processingStatus",match:{value:"ready"}},
            {key:"metadata.documentId",match:{any:["doc-1"]}}
        ]
    })
    assert.deepEqual(keywordFilter,{
        userId:"user-1",
        documentId:{$in:["doc-1"]},
        $text:{$search:"query"}
    })
    assert.deepEqual(result.ranked.map(candidate=>candidate.id),["chunk-1"])
    assert.equal(result.ranked[0].pageContent,"dense result")
})

test("retrieval does not query Qdrant when the user has no ready documents",async ()=>{
    let vectorSearchCalled=false
    const retrieve=createHybridRetriever({
        DocumentModel:{
            find:()=>({
                select(){return this},
                async lean(){return []}
            })
        },
        ChunkModel:{find(){throw new Error("keyword search should not run")}},
        vectorStoreFactory:async()=>({
            async similaritySearch(){
                vectorSearchCalled=true
                return []
            }
        }),
        config:{topK:5,rerankLimit:5,rrfConstant:60},
        logger:{error(){}}
    })

    assert.deepEqual(await retrieve({query:"anything",userId:"user-1"}),{
        fused:[],
        ranked:[]
    })
    assert.equal(vectorSearchCalled,false)
})
