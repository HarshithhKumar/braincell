# Test and integration results

Results recorded on **2026-12-20** on the current `v2.0-development` worktree. Local runtime: Node.js 24.18.0 and npm 11.16.0. The backend Compose services were healthy and bound to loopback; the RAG integration run used MongoDB 8.0 and Qdrant 1.18.3.

## Commands and outcomes

| Command | Result |
|---|---|
| `npm --prefix backend\services\agent test` | **Passed: 38 tests, 0 failed, 0 skipped** |
| `npm --prefix backend\services\chat test` | **Passed: 4 tests, 0 failed, 0 skipped** |
| `npm --prefix backend\services\agent run test:integration` | **Passed: 4 tests, 0 failed, 0 skipped** |
| `npm --prefix backend\services\agent run evaluate:rag` | **Completed offline:** 12 documents, 55 questions, five configurations |
| `git diff --check` | **Passed** |

The integration command was run against real local MongoDB and Qdrant services with deterministic local embeddings; it did not call Gemini. The four passing scenarios were:

1. Ingest multiple PDFs, persist page/chunk metadata and vectors, deduplicate a repeat upload, and isolate vector/hybrid retrieval between users.
2. Reject unauthorized deletion and remove an owned document's MongoDB chunks and Qdrant vectors.
3. Recover an interrupted processing record and clean its persisted chunk/vector.
4. Keep partial deletion retryable after a simulated MongoDB cleanup failure.

The suite creates unique `braincell_rag_it_*` database and collection names and removes those test resources in cleanup. It does not exercise external production resources.

## Provider and CI evidence

- **Gemini embedding smoke test:** not run for this result; it is optional and makes a real external provider request.
- **Live RAG benchmark:** skipped. `RAG_EVAL_MONGODB_URI` and `RAG_EVAL_QDRANT_COLLECTION` were not configured, so no Gemini/Qdrant/MongoDB live benchmark numbers were produced.
- **Faithfulness:** not measured. No LLM-as-judge evaluation was run.
- **GitHub Actions:** workflow jobs are configured, but no particular remote GitHub Actions run was checked or claimed as passing here.
- **Frontend lint/build:** not included in the test commands above and not claimed as run for this result.

The committed benchmark outputs contain per-query raw results and detailed methodology: [benchmark report](../../backend/services/agent/evaluation/benchmark-report.md) and [raw JSON](../../backend/services/agent/evaluation/benchmark-results.json).
