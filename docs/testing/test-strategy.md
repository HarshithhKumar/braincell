# Test strategy

This repository has package-local tests rather than a single root test runner. The current CI workflow and local commands are described separately from unexecuted tests; a workflow definition is not proof of a successful remote run.

## Local commands

Run from the repository root in PowerShell:

```powershell
npm --prefix backend\services\agent test
npm --prefix backend\services\chat test
docker compose -f backend\docker-compose.yml up -d --wait
npm --prefix backend\services\agent run test:integration
npm --prefix backend\services\agent run evaluate:rag
npm --prefix frontend run lint
npm --prefix frontend run build
```

`npm test` in the agent package runs the `node:test` unit files. The real-service RAG suite is separate and must be invoked with `test:integration`. It uses local MongoDB and Qdrant plus deterministic test embeddings, not Gemini. The optional `test:integration:gemini` smoke test makes a real provider call and requires `GOOGLE_API_KEY`.

## Coverage

- **Agent unit tests:** answer/citation validation, chat-agent memory behavior, chunking, PDF document service lifecycle, retrieval/ranking, API helpers, and evaluation metrics/dataset-label integrity.
- **Chat unit tests:** message retrieval and conversation ownership behavior.
- **RAG integration tests:** PDF parsing and multi-document ingestion; persisted MongoDB metadata and Qdrant vectors; per-user isolation; content deduplication; deletion; stale operation recovery; and retryable partial cleanup.
- **Offline RAG evaluation:** committed curated data, the production chunking implementation and RRF; deterministic local ranking proxies; five identical query/label sets; per-query raw results.
- **Frontend CI checks:** ESLint and production build. These are not browser end-to-end tests.

Auth, billing, gateway proxy behavior, external AI providers, AWS S3, Razorpay, and full browser flows do not have a complete end-to-end suite in this branch.

## CI workflow

The workflow at [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml):

1. Runs agent tests, offline RAG evaluation, JavaScript syntax checks, and uploads evaluation results.
2. Runs chat tests.
3. Starts MongoDB 8 and Qdrant 1.14.1 services and runs the isolated RAG integration suite.
4. Runs frontend lint and build.

It triggers for pushes to `v2.0-development` and `main`, and pull requests targeting `main`. Check GitHub Actions for a particular run's outcome; no remote CI result is asserted here.

## Reproducible evaluation modes

- `npm --prefix backend\services\agent run evaluate:rag` runs offline with deterministic 192-dimensional feature-hashing embeddings and token-overlap proxies. It needs no AI keys and does not connect to Gemini, Qdrant, or MongoDB.
- `npm --prefix backend\services\agent run evaluate:rag -- --mode live` is opt-in. It requires `GOOGLE_API_KEY` (or `GEMINI_API_KEY`), Qdrant and configured reranker credentials, plus an empty dedicated `braincell_rag_eval_*` MongoDB database and a new dedicated `braincell_rag_eval_*` Qdrant collection. It refuses to reuse those named resources and cleans only resources it creates.
- `RAG_EVAL_FAITHFULNESS=llm-judge` optionally runs a configured chat-model answer and binary LLM-as-judge pass in live mode. Offline faithfulness is not measured.

The live benchmark was skipped in the current local run because the dedicated evaluation database URI and collection name were missing. See [integration results](integration-results.md) and [benchmark comparison](../benchmarks/performance-comparison.md).
