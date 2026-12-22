# Security model

This describes current application controls and their trust assumptions. It is not a security certification or an independent penetration-test report.

## Request trust boundary

```mermaid
flowchart LR
    Browser[Browser]
    Firebase[Firebase Authentication]
    Gateway[Public API gateway]
    Redis[(Redis sessions)]
    Internal[Private auth chat agent billing services]
    Mongo[(MongoDB)]
    Qdrant[(Qdrant)]
    Providers[External AI and payment providers]

    Browser -->|ID token at login| Gateway
    Gateway -->|verify identity| Firebase
    Gateway -->|session lookup| Redis
    Browser -->|HttpOnly session cookie| Gateway
    Gateway -->|trusted x-user-id header| Internal
    Internal --> Mongo
    Internal --> Qdrant
    Internal --> Providers
```

### Authentication and sessions

- The browser signs in with Firebase and sends its ID token to the gateway login endpoint. The auth service verifies the token with Firebase Admin.
- Guest bootstrap is also available. Registered and guest sessions are represented by a Redis-backed `session` cookie.
- The gateway validates the cookie before forwarding protected chat, agent, or billing requests. Cookie settings include `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
- Billing uses an additional registered-user check. Agent routes, including knowledge-base routes, accept a valid guest session subject to guest and agent limits.
- CORS is configured to the gateway's `FRONTEND_URL` with credentials enabled.

## Internal identity and isolation

The gateway attaches `x-user-id` from the validated session when proxying to internal services. Agent endpoints require that header, but the agent service does not independently verify Firebase tokens or a signed internal assertion. **The security boundary therefore depends on keeping service ports private and permitting calls only from the gateway/trusted backend network.** Do not expose agent, chat, auth, billing, MongoDB, Redis, or Qdrant ports directly to the public internet.

Knowledge-base queries require both an owner-scoped ready-document query in MongoDB and user/document/status filters in Qdrant. List, delete, ingestion deduplication, and keyword retrieval also use the owner ID. A request using another user's document ID does not return or delete that document.

## Upload and citation handling

- General chat attachment handling accepts PDF and image MIME types, up to 20 MiB per file. The persistent knowledge-base upload accepts PDF only, up to five files by default and 20 MiB each; the gateway body limit is separately configurable.
- Document ingestion verifies the PDF signature, sanitizes stored filenames, uses temporary files, and removes upload files after processing.
- Retrieved passages are treated as untrusted data in generation prompts. Citation markers are checked against the source IDs supplied to the model. This validates citation references, not the truth of every generated factual statement.
- Evaluation resources must be isolated. Live benchmark mode requires a dedicated, empty `braincell_rag_eval_*` Mongo database and a new `braincell_rag_eval_*` Qdrant collection; it refuses existing named resources and cleans only resources it created.

## Secrets and operational limits

Keep provider keys, database URLs, Firebase Admin credentials, AWS secrets, and Razorpay secrets in local untracked environment files or a deployment secret manager. The Firebase browser API key is delivered to the browser and must be restricted in Firebase/Google Cloud settings. Never include secret values in screenshots, reports, or support logs.

Guest bootstrap is rate-limited per IP and guest agent calls are limited per day by the gateway. Agent routes also use per-user/per-agent rate limits. These do not replace provider quotas, monitoring, abuse detection, or secure network configuration.

## Limitations

- There is no independent internal service-authentication mechanism beyond network trust and the forwarded identity header.
- This documentation does not claim a completed threat model, external audit, penetration test, or production deployment review.
- Citation validation does not substitute for faithfulness evaluation; the benchmark's citation correctness is only a retrieved-source/page match.
