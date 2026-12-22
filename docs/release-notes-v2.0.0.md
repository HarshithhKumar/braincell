# Braincell v2.0.0 — draft release notes

**Status:** Draft only. This release has not been published or tagged.

## Summary

Braincell 2.0 adds a persistent, user-scoped PDF knowledge base to the existing AI workspace. Users can upload multiple PDFs, select fixed or semantic chunking, query indexed documents, view cited source passages, and delete indexed documents.

## Included

- Session-authenticated document APIs through the gateway.
- MongoDB persistence for document/chunk metadata and Qdrant persistence for vectors.
- Fixed and embedding-informed semantic chunking with page references.
- Dense Qdrant retrieval combined with MongoDB text search using reciprocal-rank fusion and the configured reranker.
- Answer citation-marker validation and source details in the existing workspace.
- Isolated real MongoDB/Qdrant RAG integration tests and a deterministic offline benchmark.
- GitHub Actions CI definitions for backend tests, isolated RAG integration, offline evaluation, syntax checks, and frontend lint/build.

## Validation recorded for this draft

- Agent unit suite: 39 passed.
- Chat unit suite: 4 passed.
- Real local MongoDB/Qdrant RAG integration suite: 4 passed.
- Offline benchmark: 12 original sample documents, 55 questions, five retrieval configurations.
- No remote GitHub Actions pass is asserted by these notes.

## Known limitations

- The benchmark is an offline proxy, not a live Gemini/Qdrant/MongoDB comparison. Live evaluation was skipped because dedicated evaluation database and Qdrant collection settings were unavailable.
- The benchmark's unanswerable false-positive rate was 100% for all five configurations.
- Faithfulness was not measured. Benchmark citation correctness is a retrieved-source/page support proxy, not generated-answer citation validation.
- Provider token usage and estimated cost were unavailable.
- Current backend service identity relies on the private network and the gateway-forwarded `x-user-id`; no independent signed internal assertion is documented.
- No additional Phase 2–5 agent suite is included or claimed.

## Upgrade and configuration notes

Configure each service from its `.env.example`, supply Firebase Admin credentials securely, and provision MongoDB, Redis, and Qdrant. The local Compose file supplies these infrastructure dependencies but does not start application services. See the [README setup](../README.md) and [OpenAPI document](api/openapi.yaml).

## Not included in this draft

No deployment URL, release artifact, screenshot, video, live-provider benchmark result, or published GitHub Actions result is attached.
