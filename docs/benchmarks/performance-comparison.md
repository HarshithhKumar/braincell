# RAG benchmark methodology and comparison

**Run date:** 2026-12-20  
**Mode:** offline deterministic proxy  
**Dataset:** 12 original self-contained documents; 55 questions (36 direct, 9 multi-document, 10 unanswerable)  
**Top-K:** 5  
**Outputs:** [`benchmark-results.json`](../../backend/services/agent/evaluation/benchmark-results.json), [`benchmark-report.md`](../../backend/services/agent/evaluation/benchmark-report.md), [`sample-dataset.json`](../../backend/services/agent/evaluation/sample-dataset.json)

## What was measured

The benchmark reuses the repository's production `chunkPages` and reciprocal-rank fusion implementation. Benchmark chunk parameters are fixed at 320 characters/50 overlap and semantic threshold 0.45; these are benchmark settings, not the production defaults (1,000/200/0.58).

The offline implementation uses deterministic local 192-dimensional FNV token feature-hashing vectors with cosine similarity for dense ranking, token overlap for keyword ranking, and deterministic token-overlap ordering for reranking. It makes no provider calls and does not use Gemini embeddings, live Qdrant, MongoDB `$text`, or the production LLM reranker. The five strategies share identical questions and ground-truth labels:

1. Fixed chunking + dense retrieval.
2. Semantic chunking + dense retrieval.
3. Fixed chunking + hybrid retrieval.
4. Semantic chunking + hybrid retrieval.
5. Fixed chunking + hybrid retrieval + reranking.

## Results

| Configuration | Hit rate | Precision@5 | Recall@5 | MRR | nDCG@5 | Source coverage | Citation proxy | Avg latency ms | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Fixed + dense | 1.0000 | 0.1927 | 0.9889 | 0.8907 | 0.9045 | 1.0000 | 0.1745 | 5.0141 | 0.9229 | 7.9107 | 123.1878 |
| Semantic + dense | 1.0000 | 0.1782 | 0.9444 | 0.8933 | 0.8770 | 1.0000 | 0.2218 | 4.9496 | 1.4864 | 9.6849 | 130.5361 |
| Fixed + hybrid | 1.0000 | 0.1927 | 0.9889 | 0.9148 | 0.9249 | 1.0000 | 0.1782 | 2.8164 | 1.1195 | 6.2277 | 58.6514 |
| Semantic + hybrid | 1.0000 | 0.1855 | 0.9667 | 0.9519 | 0.9373 | 1.0000 | 0.2145 | 2.6106 | 1.5545 | 12.8700 | 17.9260 |
| Fixed + hybrid + reranking | 1.0000 | 0.1927 | 0.9889 | 0.9267 | 0.9335 | 1.0000 | 0.1818 | 0.9308 | 0.7191 | 1.9469 | 2.5031 |

## Metric definitions and interpretation

- Hit rate, Recall@5, MRR, and binary-relevance nDCG@5 average the **45 answerable** queries. Precision@5 includes all 55 queries, so an unanswerable query with returned documents contributes no relevant hits.
- Source-document coverage is the fraction of unique labeled relevant document IDs retrieved across the dataset.
- Citation correctness is a **retrieved-source/page support proxy**: the fraction of the top-five retrieved chunk/page sources whose document and page match a labeled support reference. It is not validation of generated answer citation markers.
- Query latency is measured around retrieval and ranking only; chunking/indexing is excluded. p50/p95/p99 use nearest-rank percentiles. Wall-clock values vary by machine, runtime, and scheduling.
- **Unanswerable false-positive rate was 1.0000 (100%) for every configuration.** These proxies returned at least one result for every unanswerable query; this is a measured limitation, not a quality claim.

## Faithfulness, usage, and live mode

Faithfulness was **not measured**; the offline benchmark does not generate answers or invoke an evaluator. Token usage and estimated model cost are **unavailable** because no reliable provider usage data exists for the offline proxies.

Live Gemini embeddings, Qdrant vector retrieval, MongoDB keyword search, and the configured reranker were **not evaluated**. The live mode was skipped because dedicated `RAG_EVAL_MONGODB_URI` and `RAG_EVAL_QDRANT_COLLECTION` settings were unavailable. Do not present these offline values as live-provider results.

Reproduce the offline run from the agent service with `npm run evaluate:rag`. The live mode is opt-in and requires isolated, empty evaluation resources as documented in the generated report. Repeated offline accuracy, citation, and ranking results were identical; timestamps and measured latency are excluded from that comparison.
