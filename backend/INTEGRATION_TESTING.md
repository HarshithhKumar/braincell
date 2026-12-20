# Local RAG integration tests

The mandatory integration suite uses real MongoDB and Qdrant services with deterministic local embeddings. It does not call Gemini or require application credentials.

From the repository root, start the local services and wait for their health checks:

```sh
docker compose -f backend/docker-compose.yml up -d --wait
npm --prefix backend/services/agent run test:integration
```

The services bind only to localhost. Compose persists their data in named volumes. The test creates a uniquely named `braincell_rag_it_*` MongoDB database and Qdrant collection for each run, and removes only those resources during cleanup. The Redis service is included for local application development but is not required by the RAG integration suite.

To stop the services without deleting persistent local data:

```sh
docker compose -f backend/docker-compose.yml down
```

Optional Gemini provider smoke test (requires an API key and makes an external provider request):

```sh
GOOGLE_API_KEY=your-key npm --prefix backend/services/agent run test:integration:gemini
```

On PowerShell, set `$env:GOOGLE_API_KEY` before running the optional command. Never use a production API key for this smoke test.
