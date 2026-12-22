export const topK=5

export const configurations=[
    {
        id:"fixed-dense",
        label:"Fixed chunking + dense retrieval",
        chunking:"fixed",
        retrieval:"dense",
        reranking:false
    },
    {
        id:"semantic-dense",
        label:"Semantic chunking + dense retrieval",
        chunking:"semantic",
        retrieval:"dense",
        reranking:false
    },
    {
        id:"fixed-hybrid",
        label:"Fixed chunking + hybrid retrieval",
        chunking:"fixed",
        retrieval:"hybrid",
        reranking:false
    },
    {
        id:"semantic-hybrid",
        label:"Semantic chunking + hybrid retrieval",
        chunking:"semantic",
        retrieval:"hybrid",
        reranking:false
    },
    {
        id:"fixed-hybrid-reranked",
        label:"Fixed chunking + hybrid retrieval + reranking",
        chunking:"fixed",
        retrieval:"hybrid",
        reranking:true
    }
]
