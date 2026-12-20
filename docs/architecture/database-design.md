# Database design

The application uses separate MongoDB connections configured per service, shared Redis infrastructure, and a Qdrant collection for PDF vectors. The following reflects the Mongoose models and access patterns in the repository; it is not a migration or a physical database server diagram.

## MongoDB entities

```mermaid
erDiagram
    USER ||--o{ CONVERSATION : owns
    CONVERSATION ||--o{ MESSAGE : contains
    USER ||--o{ RAG_DOCUMENT : indexes
    RAG_DOCUMENT ||--o{ RAG_CHUNK : contains
    USER ||--o{ PAYMENT : makes

    USER {
        string firebaseUid
        string email
        string plan
        number credits
    }
    CONVERSATION {
        ObjectId id
        string userId
        string title
        datetime createdAt
        datetime updatedAt
    }
    MESSAGE {
        ObjectId id
        ObjectId conversationId
        string role
        string content
        array images
        array artifacts
        array sources
        datetime createdAt
    }
    RAG_DOCUMENT {
        string documentId
        string userId
        string filename
        string contentHash
        number pageCount
        number chunkCount
        string chunkingStrategy
        string processingStatus
        datetime createdAt
    }
    RAG_CHUNK {
        string chunkId
        string documentId
        string userId
        string content
        array pageNumbers
        number chunkIndex
    }
    PAYMENT {
        ObjectId id
        string userId
        string orderId
        string paymentId
        string status
    }
```

### Conversations and messages

The chat service stores conversation title, `userId`, and timestamps. Messages reference a conversation ObjectId and store role, content, images, artifacts, and RAG source metadata (`citationId`, `documentId`, filename, pages, passage). Chat controllers verify conversation ownership before returning or changing conversation data; messages are loaded through their conversation.

### RAG documents and chunks

The agent service uses:

- **Document model:** document ID, owner user ID, filename, SHA-256 content hash, page/chunk counts, selected chunking strategy, processing token/status/error, and timestamps. `documentId` is unique; `(userId, contentHash)` is unique for per-user deduplication. Additional indexes support listing by user and reconciliation of stale processing operations.
- **Chunk model:** chunk ID, document ID, processing token, owner user ID, filename, text, page-number array, chunk index, and timestamps. Indexes support user/document/chunk ordering and MongoDB text search over `content` and `filename`.
- MongoDB text search is always constrained by the owner and that user's ready documents. The full chunk content is retained for hybrid keyword retrieval.

Qdrant stores vector points for chunks. Payload metadata includes chunk/document/user IDs, filename, page numbers, chunk index, processing token, and ready status. The production collection defaults to `braincell_documents`; override it with `RAG_QDRANT_COLLECTION`.

### Users and payments

The auth and billing services each use their own configured MongoDB database. User and payment schemas are service-owned; billing also calls the auth service to apply plan/credit changes. Do not assume database-level foreign-key enforcement across service databases.

## Redis keys

- `session-<sessionId>`: serialized registered-user or guest session, with session expiry.
- `user-session-<userId>`: registered user's current session identifier for session refresh.
- `messages:<userId>:<conversationId>`: recent agent-memory cache, 24-hour TTL, capped at 20 messages.
- Guest-session bootstrap counts, guest daily request counts, and per-user/per-agent minute rate limits.

Redis memory is a cache; MongoDB chat messages remain the persisted conversation record.

## Ownership and lifecycle

Document operations are scoped by `userId`, and Qdrant queries include matching user and document filters. Uploads use processing states so incomplete work can be reconciled. Deletes mark a document as deleting before removing vectors and chunks; integration tests verify retryable cleanup behavior.

See the [security model](security-model.md) for the trust boundary and isolation assumptions.
