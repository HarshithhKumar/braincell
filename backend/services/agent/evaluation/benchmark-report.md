# Braincell RAG Reproducible Benchmark

Generated: 2026-12-20T08:15:58.537Z

Mode: **offline** (measured). Dataset: **12 documents**, **55 queries** (36 direct, 9 multi-document, 10 unanswerable). Top-K: 5.

Dataset license/content: Original self-contained sample content written for this benchmark; no private uploads or third-party source text.

Models: {"embeddings":"Deterministic local 192-dimensional FNV token feature hashing; not a provider embedding model.","reranker":"Deterministic token-overlap ordering; not a provider reranker.","answerGenerator":"Not used in offline retrieval benchmark."}

Chunking parameters: {"chunkSize":320,"chunkOverlap":50,"semanticThreshold":0.45}

## Methodology and configurations

The production chunkPages implementation and production reciprocal-rank fusion are reused. Offline dense ranking uses deterministic FNV token feature-hashing vectors and cosine similarity; keyword ranking and reranking use deterministic token overlap. These are local proxies, not provider or production retrieval results. Hit rate, MRR, Recall@5, and binary-relevance nDCG@5 average answerable queries; Precision@5 includes all queries, so false-positive retrieval on unanswerable queries is penalized. Source-document coverage is the fraction of unique labeled relevant documents retrieved in top-5 document ranks.

| Configuration | Hit rate | Precision@5 | Recall@5 | MRR | nDCG@5 | Source coverage | Unanswerable FP rate | Citation correctness* | Avg latency (ms) | p50 (ms) | p95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed chunking + dense retrieval | 1 | 0.1927 | 0.9889 | 0.8907 | 0.9045 | 1 | 1 | 0.1745 | 5.0141 | 0.9229 | 7.9107 |
| Semantic chunking + dense retrieval | 1 | 0.1782 | 0.9444 | 0.8933 | 0.877 | 1 | 1 | 0.2218 | 4.9496 | 1.4864 | 9.6849 |
| Fixed chunking + hybrid retrieval | 1 | 0.1927 | 0.9889 | 0.9148 | 0.9249 | 1 | 1 | 0.1782 | 2.8164 | 1.1195 | 6.2277 |
| Semantic chunking + hybrid retrieval | 1 | 0.1855 | 0.9667 | 0.9519 | 0.9373 | 1 | 1 | 0.2145 | 2.6106 | 1.5545 | 12.87 |
| Fixed chunking + hybrid retrieval + reranking | 1 | 0.1927 | 0.9889 | 0.9267 | 0.9335 | 1 | 1 | 0.1818 | 0.9308 | 0.7191 | 1.9469 |

*Citation correctness is a retrieval-evidence proxy: the fraction of top-5 retrieved chunk/page sources matching labeled supporting pages. It does not evaluate generated answer citations.

## Additional measures

- Latency is query retrieval plus ranking time; chunking/indexing is excluded. Percentiles use nearest-rank calculation. Offline wall-clock latency is environment-dependent.
- Faithfulness: **not_measured**. Unavailable in offline retrieval-only mode; no answers are generated or judged.
- Token usage: **unavailable**. The offline proxies do not provide provider usage data.
- Estimated model cost: **unavailable**. No provider calls or reliable provider usage data are available offline.
- Live evaluation: **not_run**. Offline mode selected; live evaluation is opt-in and was not run. It requires dedicated RAG_EVAL_MONGODB_URI and RAG_EVAL_QDRANT_COLLECTION resources, plus Gemini, Qdrant, and configured reranker credentials.

## Reproduction

From `backend/services/agent`, run `npm run evaluate:rag` for deterministic offline retrieval. For live evaluation use `npm run evaluate:rag -- --mode live`. Set `RAG_EVAL_MONGODB_URI` to an empty database named `braincell_rag_eval_*`, `RAG_EVAL_QDRANT_COLLECTION` to a new collection named `braincell_rag_eval_*`, `GOOGLE_API_KEY` (or `GEMINI_API_KEY`), `QDRANT_URL` (and `QDRANT_API_KEY` when required), and `GROQ_API_KEY` for the configured reranker. Live mode refuses an existing evaluation database or Qdrant collection, uses only those dedicated resources, and removes the created database and collection after completion. Faithfulness judging is optional via `RAG_EVAL_FAITHFULNESS=llm-judge`.

## Limitations

- Offline embeddings, keyword retrieval, and reranking are deterministic local proxies; their scores must not be presented as Gemini, Qdrant, MongoDB, or production reranker results.
- Faithfulness is not measured because offline mode does not generate answers; optional live LLM-as-judge evaluation is separately identified.
- Citation correctness checks retrieved source/page references against labels, not citation markers in generated answers.
- Latency is a local wall-clock measurement and varies by machine/runtime; accuracy metrics are deterministic.

Complete ranked per-query chunks, supporting labels, and timing samples are in `benchmark-results.json`.
