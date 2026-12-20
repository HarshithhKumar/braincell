# System architecture

This document describes the implementation on `v2.0-development`. Service ports and local defaults come from the checked-in service examples; deployment topology and provider availability are operator-configured.

## Components

```mermaid
flowchart LR
    Browser[React workspace]
    Firebase[Firebase Authentication]
    Gateway[Express gateway]
    Auth[Auth service]
    Chat[Chat service]
    Agent[Agent service]
    Billing[Billing service]
    Redis[(Redis sessions cache and limits)]
    MongoAuth[(MongoDB auth database)]
    MongoChat[(MongoDB chat database)]
    MongoAgent[(MongoDB agent database)]
    MongoBilling[(MongoDB billing database)]
    Qdrant[(Qdrant vector collection)]
    AI[Groq Gemini OpenRouter Tavily]
    S3[AWS S3]
    Razorpay[Razorpay]

    Browser -->|Google ID token| Firebase
    Browser -->|cookie-authenticated HTTP| Gateway
    Gateway -->|login guest| Auth
    Auth -->|verify ID token| Firebase
    Auth <--> Redis
    Auth --> MongoAuth
    Gateway --> Chat
    Gateway --> Agent
    Gateway --> Billing
    Gateway <--> Redis
    Chat --> MongoChat
    Agent --> MongoAgent
    Agent <--> Qdrant
    Agent <--> Redis
    Agent -->|messages and history| Chat
    Agent -->|credit operations| Auth
    Agent --> AI
    Agent --> S3
    Billing --> MongoBilling
    Billing --> Razorpay
    Billing -->|plan and credit updates| Auth
```

MongoDB databases are selected by each service's `MONGODB_URI`; the example files use distinct database names. Redis and Qdrant are shared infrastructure but key/payload filters scope application data. Local Compose starts Redis, MongoDB, and Qdrant on loopback; it does not start the application services.

## Browser request flow

```mermaid
sequenceDiagram
    actor User
    participant UI as React app
    participant Gateway
    participant Redis
    participant Service as Auth Chat Agent or Billing

    User->>UI: Sign in with Google
    UI->>Gateway: POST /api/auth/login with Firebase ID token
    Gateway->>Service: Proxy login to Auth
    Service->>Redis: Store session
    Service-->>UI: Set HttpOnly session cookie
    User->>UI: Make a protected request
    UI->>Gateway: Request with session cookie
    Gateway->>Redis: Resolve session
    Gateway->>Service: Forward request with x-user-id
    Service-->>UI: JSON response through gateway
```

The gateway also supports a guest-session route. Its auth middleware accepts a valid guest session for agent/chat routes; registered-user-only authorization is applied to billing.

## Microservices

| Component | Responsibility | Default port |
|---|---|---:|
| Gateway | CORS, session enforcement, guest request limits, routing/proxying | 8000 |
| Auth | Firebase ID-token verification, guest sessions, user/plan/credit operations | 8001 |
| Chat | Conversations and persisted messages | 8002 |
| Agent | LangGraph workflows, RAG indexing/retrieval, AI integrations | 8003 |
| Billing | Razorpay order/payment operations | 8004 |
| Frontend | React browser app served by Vite in development | 5173 |

The gateway is the browser-facing API. Internal services trust the forwarded `x-user-id` header, so their ports must remain private to trusted backend callers.

## Agent graph

```mermaid
flowchart TD
    Start([START]) --> Router[Router]
    Router -->|chat| Chat[Chat]
    Router -->|search| Search[Search]
    Router -->|coding| Coding[Coding]
    Router -->|pdf| PDF[PDF generation]
    Router -->|ppt| PPT[PPT generation]
    Router -->|vision| Vision[Vision]
    Router -->|pdfRag| PDFRAG[PDF RAG]
    Router -->|imageAnalyzer| Image[Image analysis]
    Search --> Chat
    Chat --> End([END])
    Coding --> End
    PDF --> End
    PPT --> End
    Vision --> End
    PDFRAG --> End
    Image --> End
```

The router honors an explicit agent selection, routes PDF/image attachments to their corresponding nodes, and uses the configured LLM router for other automatic choices. Search results are passed into the chat node. These are the graph nodes present in source; no additional Phase 2–5 agent suite is claimed.

## Conversation persistence and memory

The browser uses the gateway's chat routes to create conversations and load history. Agent requests save messages through the chat service. MongoDB stores conversations/messages; Redis caches an agent's recent context under `messages:<userId>:<conversationId>` for up to 24 hours, retaining at most 20 messages. On a cache miss the agent loads persisted history from the chat service, then rebuilds the cache.

## Local topology and CI

`backend/docker-compose.yml` runs Redis, MongoDB 8, and Qdrant on localhost. CI is defined in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml): agent/chat tests, offline benchmark, syntax checks, MongoDB/Qdrant integration tests, and frontend lint/build. The workflow definition does not assert that a particular GitHub Actions run succeeded.

Related documents: [RAG pipeline](rag-pipeline.md), [database design](database-design.md), [security model](security-model.md).
