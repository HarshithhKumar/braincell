# Persistent RAG pipeline

The knowledge-base UI and the document API use the same persistent document service. The UI can upload multiple PDFs, choose fixed or semantic chunking, query the current user's library, and delete an indexed document.

## Indexing

```mermaid
sequenceDiagram
    actor User
    participant UI as Knowledge Base UI
    participant Gateway
    participant Agent as Agent API
    participant Mongo as MongoDB
    participant Embed as Gemini embeddings
    participant Qdrant

    User->>UI: Select PDFs and chunking strategy
    UI->>Gateway: Multipart files plus chunkingStrategy
    Gateway->>Gateway: Validate session and forward x-user-id
    Gateway->>Agent: POST /documents
    Agent->>Agent: Validate PDF, deduplicate per user, extract pages
    Agent->>Agent: Split pages into chunks
    Agent->>Mongo: Create document and chunk records
    Agent->>Embed: Embed chunks
    Agent->>Qdrant: Store vectors and scoped metadata
    Agent->>Mongo: Mark document ready
    Agent-->>UI: Indexed documents and per-file errors
```

The document service checks the PDF signature, extracts page numbers, and removes temporary uploads. A SHA-256 content hash detects duplicates for the same user. Documents have processing states (`processing`, `ready`, `failed`, `recovering`, `deleting`); a periodic reconciliation pass handles stale processing records.

## Chunking

- **Fixed:** `RecursiveCharacterTextSplitter` works page by page, retaining page-number metadata. Defaults: 1,000 characters and 200-character overlap.
- **Semantic:** the page text is split into sentences, long sentences are split to the configured maximum, and embeddings are computed for segments. Adjacent segments are grouped while their cosine similarity meets the configured threshold and the group remains within the size limit. Defaults: 1,000 characters and threshold `0.58`.
- `RAG_CHUNK_SIZE`, `RAG_CHUNK_OVERLAP`, and `RAG_SEMANTIC_THRESHOLD` configure the defaults. Page numbers remain attached to each chunk for source reporting.

## Retrieval, ranking, and answer citations

```mermaid
sequenceDiagram
    actor User
    participant Gateway
    participant Agent
    participant Mongo as MongoDB text index
    participant Qdrant
    participant Rank as RRF and reranker
    participant Model as pdf-rag chat model

    User->>Gateway: POST /api/agent/documents/query
    Gateway->>Agent: Authenticated query and x-user-id
    Agent->>Mongo: Find ready documents and user-scoped $text candidates
    Agent->>Qdrant: User, status, and document-filtered similarity search
    Mongo-->>Agent: Keyword-ranked chunks
    Qdrant-->>Agent: Dense-ranked chunks
    Agent->>Rank: Reciprocal-rank fusion
    Rank->>Model: Rank top candidate passages
    Model-->>Rank: Candidate order
    Rank-->>Agent: Ranked evidence
    Agent->>Model: Generate answer with numbered source context
    Model-->>Agent: Answer and citation markers
    Agent->>Agent: Keep valid citations and matching source metadata
    Agent-->>User: Answer, sources, retrievalCount
```

Production retrieval uses Google `gemini-embedding-001` with Qdrant dense search, plus MongoDB `$text` search over chunk content and filename. Both streams are combined using the repository's reciprocal-rank fusion implementation (default RRF constant 60). The configured `pdf-rag` model reranks up to the configured limit (default 6); if reranking errors or returns invalid data, the existing ranker falls back to fused order.

The answer model is instructed to use only retrieved passages, ignore instructions contained in passages, and cite supplied numeric source IDs. Citation validation removes malformed or unknown numeric markers, returns only sources cited by valid markers, and returns the explicit insufficient-evidence response if no valid marker remains. The UI displays source filename, page number(s), and the passage on expansion.

## RAG configuration defaults

These settings are read by `backend/services/agent/config/rag.js`; invalid values fall back to their defaults and integer/number settings are bounded.

| Variable | Default | Purpose |
|---|---:|---|
| `RAG_QDRANT_COLLECTION` | `braincell_documents` | Production vector collection |
| `RAG_CHUNK_SIZE` | 1000 | Chunk maximum in characters |
| `RAG_CHUNK_OVERLAP` | 200 | Fixed-chunk overlap in characters |
| `RAG_SEMANTIC_THRESHOLD` | 0.58 | Adjacent segment cosine-similarity threshold |
| `RAG_TOP_K` | 8 | Candidate count per dense/keyword stream |
| `RAG_RERANK_LIMIT` | 6 | Fused candidates sent to the reranker |
| `RAG_CONTEXT_BUDGET_CHARS` | 12000 | Maximum source context passed to the answer model |
| `RAG_RRF_CONSTANT` | 60 | Reciprocal-rank fusion constant |
| `RAG_MAX_FILES_PER_UPLOAD` | 5 | Maximum files in one knowledge-base upload (configurable from 1 to 10) |
| `RAG_PROCESSING_LOCK_MS` | 900000 | Processing staleness/recovery interval |

## Isolation and cleanup

MongoDB document/chunk reads are filtered by `userId`; Qdrant searches filter by user, ready status, and the user's ready document IDs. Deletion transitions the document to a non-retrievable state, removes its vectors and chunks, then deletes the record. The integration suite exercises retrieval isolation, unauthorized deletion, interrupted-operation recovery, and retryable cleanup.

## Configuration and known limits

RAG settings and defaults are in `backend/services/agent/config/rag.js`. Live query and answer quality depends on configured Gemini, Qdrant, MongoDB, and chat-model services. The committed benchmark is a deterministic offline proxy and does not establish live provider performance. See [performance comparison](../benchmarks/performance-comparison.md).
