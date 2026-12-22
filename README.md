# Braincell 2.0

Braincell is a browser-based AI workspace with a React frontend, an Express API gateway, and separate authentication, chat, agent, and billing services. **Braincell v2.0.0 is released.** This release adds a persistent, user-scoped PDF knowledge base and production-oriented RAG engineering evidence alongside the existing chat and AI workflows.

[![GitHub release](https://img.shields.io/github/v/release/HarshithhKumar/braincell?label=Latest%20release)](https://github.com/HarshithhKumar/braincell/releases/tag/v2.0.0) [![CI](https://github.com/HarshithhKumar/braincell/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/HarshithhKumar/braincell/actions/workflows/ci.yml)

## Implementation status

| Area | Status |
|---|---|
| Workspace, sign-in/guest sessions, chat history, and existing AI workflows | Implemented |
| Multi-PDF knowledge base, fixed/semantic chunking, MongoDB and Qdrant indexing, hybrid retrieval, citations, and deletion | Implemented |
| Agent/chat unit tests | 39 Agent and 4 Chat tests passed locally; main CI passed |
| MongoDB/Qdrant integration tests | 4/4 passed locally and in main CI |
| Offline RAG benchmark | Locally measured using deterministic proxies; results below |
| Live Gemini/Qdrant/MongoDB benchmark | Not run; dedicated evaluation database and Qdrant collection were not configured |
| Live provider/deployment test | Not performed |
| LLM faithfulness evaluation | Not measured |
| GitHub Actions | All 4 CI jobs passed on the v2.0.0 main release commit |
| Phase 2–5 agent suite | Not implemented or claimed |

The v2.0.0 release was published from the merged `main` branch after PR #6 passed all four GitHub Actions jobs. The CI run is [available here](https://github.com/HarshithhKumar/braincell/actions/runs/51094240064). Test and benchmark evidence and limitations are documented in [test strategy](docs/testing/test-strategy.md), [integration results](docs/testing/integration-results.md), and [benchmark methodology](docs/benchmarks/performance-comparison.md).

## Features

- Google sign-in through Firebase Authentication, plus limited guest sessions.
- Persisted conversations and messages, with short-lived Redis-backed conversation memory.
- LangGraph routing for chat, web search, coding, PDF/PPT generation, vision, image analysis, and PDF knowledge-base questions.
- Persistent PDF knowledge base with multiple-file upload, fixed or semantic chunking, indexing status, duplicate detection, and document deletion.
- Dense Qdrant retrieval and MongoDB text retrieval combined using reciprocal-rank fusion (RRF), followed by the configured reranker.
- Grounded knowledge-base answers with validated numeric citations and expandable filename/page/passage sources in the UI.
- Existing code-artifact preview, file generation, image workflows, billing, and signed downloads.

Features above describe implementation, not live third-party service availability. Provider-dependent features require their respective credentials and services.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite 8, Redux Toolkit, Tailwind CSS 4, Axios, Firebase client SDK, Monaco Editor, React Markdown |
| Gateway and services | Node.js, Express 5, `express-http-proxy`, Multer |
| Persistence and cache | MongoDB, Mongoose, Redis, ioredis |
| Orchestration and retrieval | LangChain.js, LangGraph, Qdrant, MongoDB text indexes |
| AI providers | Groq, Google Gemini / Google Generative AI embeddings, OpenRouter, Tavily |
| Authentication | Firebase Authentication, Firebase Admin, Redis-backed sessions |
| Files, payments, and output | AWS SDK for S3, Razorpay, PDFKit, `pdf-parse`, PptxGenJS |
| Testing and local dependencies | Node.js test runner, Docker Compose, MongoDB, Qdrant, Redis |
| CI | GitHub Actions; Node.js 22 in the workflow |

See [system architecture](docs/architecture/system-architecture.md) and [database design](docs/architecture/database-design.md) for component and persistence details.

## Architecture and request flow

The browser sends credentialed requests to the gateway. The gateway validates a Redis-backed `session` cookie and forwards the session's user identifier to internal services as `x-user-id`. The agent service orchestrates work with LangGraph and calls chat/auth services and AI providers as needed.

```mermaid
flowchart LR
    Browser[React workspace]
    Firebase[Firebase Authentication]
    Gateway[Express gateway]
    Auth[Auth service]
    Chat[Chat service]
    Agent[Agent service and LangGraph]
    Billing[Billing service]
    Redis[(Redis)]
    Mongo[(Service MongoDB databases)]
    Qdrant[(Qdrant)]
    Providers[Groq Gemini OpenRouter Tavily]
    Storage[AWS S3]
    Payments[Razorpay]

    Browser --> Firebase
    Browser -->|session cookie| Gateway
    Gateway --> Auth
    Gateway --> Chat
    Gateway --> Agent
    Gateway --> Billing
    Gateway <--> Redis
    Auth <--> Redis
    Auth --> Mongo
    Chat --> Mongo
    Agent --> Mongo
    Agent <--> Qdrant
    Agent <--> Redis
    Agent --> Chat
    Agent --> Auth
    Agent --> Providers
    Agent --> Storage
    Billing --> Mongo
    Billing --> Payments
    Billing --> Auth
```

### LangGraph and conversation memory

The agent graph has a router and task nodes for chat, search, coding, PDF generation, PPT generation, vision, PDF RAG, and image analysis. Search flows into the chat node after retrieving search results; the other task nodes return to the caller. A selected agent takes precedence; PDF and image attachments select their corresponding analysis paths, and otherwise the router classifies the prompt.

Conversation messages are persisted by the chat service in MongoDB. Agent memory uses a Redis key scoped by both user and conversation, caches up to the latest 20 messages for 24 hours, and reloads persisted chat history on a cache miss. This is a cache, not the durable message store.

## Persistent PDF knowledge base

The Knowledge Base mode supports multiple PDFs per upload and stores document metadata and extracted chunks in MongoDB, with vectors in Qdrant. Files are scoped to the forwarded user identity. The indexing pipeline validates PDF content, extracts page text, chunks it, writes MongoDB chunk records and Qdrant vectors, then marks the document ready. Duplicate content is detected per user. Failed or interrupted processing is tracked for retry/recovery.

- **Fixed chunking:** Recursive character splitting; defaults are 1,000 characters with 200-character overlap.
- **Semantic chunking:** Sentence-aware grouping based on adjacent embedding similarity and the configured maximum chunk size; default threshold is `0.58`.
- **Dense retrieval:** Gemini `gemini-embedding-001` query embeddings and filtered Qdrant similarity search.
- **Hybrid retrieval:** Dense Qdrant candidates plus MongoDB `$text` candidates, combined by production RRF (default constant 60).
- **Reranking:** The configured `pdf-rag` model reranks the top candidates; ranking falls back to fused order on reranker failure.
- **Citations:** The answer prompt requires citations from retrieved source numbers. Numeric citations are validated against supplied sources; invalid markers are removed, and an answer without any valid citation is replaced with the explicit insufficient-evidence response.

Implementation details and diagrams are in the [RAG pipeline](docs/architecture/rag-pipeline.md). API schemas are in [OpenAPI](docs/api/openapi.yaml).

## Authentication and user isolation

The public API expects a valid `session` cookie. Firebase ID tokens are verified by the auth service at login; guests receive a server-side session too. The gateway loads the session from Redis, then forwards `x-user-id` to internal services. Knowledge-base list, upload, query, delete, MongoDB text search, and Qdrant vector filtering are all scoped to that user ID. A valid guest session may use agent endpoints subject to guest limits; billing requires a registered user.

The agent service trusts the gateway-forwarded identity header and does not independently verify a browser token. Keep service ports private and expose the gateway, not the agent, to browsers. See the [security model](docs/architecture/security-model.md).

## API reference

The document API is available through the gateway at `http://localhost:8000`:

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/agent/documents` | Upload up to five PDFs using multipart field `files`; optionally set `chunkingStrategy` to `fixed` or `semantic` |
| `GET` | `/api/agent/documents` | List the current user's indexed documents |
| `DELETE` | `/api/agent/documents/{documentId}` | Remove one owned document and its chunks/vectors |
| `POST` | `/api/agent/documents/query` | Query the current user's document library |

Each PDF is limited to 20 MiB; the gateway upload body limit defaults to 105 MB. Uploads can partially succeed (HTTP 207). Calls require a valid session cookie and are subject to gateway/agent usage limits. Full request/response definitions and error codes are in [docs/api/openapi.yaml](docs/api/openapi.yaml).

## Local setup

### Requirements

- Node.js 22 is the CI runtime; the local documentation/testing run used Node.js 24.18.0. Use a current Node.js 22+ runtime and npm.
- Docker with Docker Compose v2.
- Firebase project credentials for login, and provider credentials only for the AI/payment/storage features being exercised.

### Configure services

Copy the example files and fill in local values; never commit `.env` files or credential JSON. In PowerShell, from the repository root:

```powershell
Copy-Item frontend\.env.example frontend\.env
Copy-Item backend\gateway\.env.example backend\gateway\.env
Copy-Item backend\services\auth\.env.example backend\services\auth\.env
Copy-Item backend\services\chat\.env.example backend\services\chat\.env
Copy-Item backend\services\agent\.env.example backend\services\agent\.env
Copy-Item backend\services\billing\.env.example backend\services\billing\.env
```

The auth service needs Firebase Admin Application Default Credentials; point `GOOGLE_APPLICATION_CREDENTIALS` to a local, untracked service-account file. Set distinct `MONGODB_URI` database names for auth, chat, agent, and billing. For local RAG, set the agent's `QDRANT_URL` to `http://localhost:6333`; leave `QDRANT_API_KEY` blank for the local Compose service. Add Groq and Google API keys to the agent environment to run answer generation and Gemini embeddings. Keep keys out of logs, screenshots, example files, and source control.

### Start local dependencies

The Compose file starts Redis, MongoDB, and Qdrant, bound to localhost:

```powershell
docker compose -f backend\docker-compose.yml up -d --wait
```

Compose does not start the application services. It persists local data in named volumes.

### Install and start services

Install the shared backend dependency and each app's locked dependencies:

```powershell
npm --prefix backend ci
npm --prefix backend\gateway ci
npm --prefix backend\services\auth ci
npm --prefix backend\services\chat ci
npm --prefix backend\services\agent ci
npm --prefix backend\services\billing ci
npm --prefix frontend ci
```

Start each backend process in a separate terminal:

```powershell
npm --prefix backend\services\auth run dev
npm --prefix backend\services\chat run dev
npm --prefix backend\services\agent run dev
npm --prefix backend\services\billing run dev
npm --prefix backend\gateway run dev
```

Then start the frontend in another terminal:

```powershell
npm --prefix frontend run dev
```

Default ports are auth 8001, chat 8002, agent 8003, billing 8004, gateway 8000, and Vite 5173. Configure `FRONTEND_URL`, internal service URLs, and the frontend's `VITE_SERVER_URL` to match. For all environment variables and service-local defaults, consult the adjacent `.env.example` files.

### Tests and evaluation

```powershell
npm --prefix backend\services\agent test
npm --prefix backend\services\chat test
npm --prefix backend\services\agent run test:integration
npm --prefix backend\services\agent run evaluate:rag
npm --prefix frontend run lint
npm --prefix frontend run build
```

The real integration suite uses the local MongoDB and Qdrant Compose services and deterministic embeddings; it does not call Gemini. Optional provider smoke testing is available with `npm --prefix backend\services\agent run test:integration:gemini` after setting `GOOGLE_API_KEY`. Optional live RAG benchmarking uses `npm --prefix backend\services\agent run evaluate:rag -- --mode live`; see the benchmark report for isolated-resource requirements. Additional instructions are in [test strategy](docs/testing/test-strategy.md).

## Current offline benchmark

The reproducible dataset has 12 original sample documents and 55 questions (36 direct, 9 multi-document, 10 unanswerable). These numbers are deterministic **offline proxy** results, not Gemini/Qdrant/MongoDB production measurements:

| Configuration | Hit rate | P@5 | R@5 | MRR | nDCG@5 | Source coverage | Citation proxy | Avg / p95 latency ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Fixed + dense | 1.0000 | 0.1927 | 0.9889 | 0.8907 | 0.9045 | 1.0000 | 0.1745 | 5.0141 / 7.9107 |
| Semantic + dense | 1.0000 | 0.1782 | 0.9444 | 0.8933 | 0.8770 | 1.0000 | 0.2218 | 4.9496 / 9.6849 |
| Fixed + hybrid | 1.0000 | 0.1927 | 0.9889 | 0.9148 | 0.9249 | 1.0000 | 0.1782 | 2.8164 / 6.2277 |
| Semantic + hybrid | 1.0000 | 0.1855 | 0.9667 | 0.9519 | 0.9373 | 1.0000 | 0.2145 | 2.6106 / 12.8700 |
| Fixed + hybrid + reranking | 1.0000 | 0.1927 | 0.9889 | 0.9267 | 0.9335 | 1.0000 | 0.1818 | 0.9308 / 1.9469 |

All five configurations had a **100% unanswerable false-positive rate** in this run. Citation correctness is a retrieved-source/page support proxy, not generated-answer citation validation. Offline faithfulness, provider token usage, and model cost are unavailable. See the complete [benchmark report](backend/services/agent/evaluation/benchmark-report.md) and [raw per-query results](backend/services/agent/evaluation/benchmark-results.json).

## CI

The [GitHub Actions workflow](.github/workflows/ci.yml) runs agent unit tests, the offline benchmark and JavaScript syntax checks; chat unit tests; real MongoDB/Qdrant integration tests with isolated resources; and frontend lint/build. It runs on pushes to `v2.0-development` and `main`, and pull requests targeting `main`. All four jobs passed on the merged v2.0.0 release commit; see the [post-merge Actions run](https://github.com/HarshithhKumar/braincell/actions/runs/51094240064) for the recorded result.

## Limitations and roadmap

- The offline embedding, keyword, and reranking implementations are benchmark proxies; the live evaluation was skipped because dedicated `RAG_EVAL_MONGODB_URI` and `RAG_EVAL_QDRANT_COLLECTION` settings were unavailable.
- Faithfulness has not been measured. Citation correctness in the benchmark evaluates retrieved evidence pages, not generated answer markers.
- Integration coverage is focused on RAG indexing, retrieval isolation, deduplication, deletion, recovery, and retryable cleanup; it is not a full end-to-end browser or provider test.
- Internal services rely on the gateway trust boundary for user identity; deployments must keep their ports private.
- Potential follow-up: measure live provider-backed RAG in isolated infrastructure, add broader API/UI end-to-end coverage, and extend operational health/observability. These are roadmap items, not completed features.

The repository does not claim an additional Phase 2–5 agent suite. See the [v2.0.0 release notes](docs/release-notes-v2.0.0.md) and [demo script](docs/demo/demo-script.md).

No product screenshots have been added yet; see the [genuine screenshot checklist](docs/screenshots/README.md).

## License

No project license is currently included. All rights are reserved unless the repository owner publishes a license.
