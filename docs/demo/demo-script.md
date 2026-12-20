# Two-minute Braincell 2.0 demo

## Before recording

- Start Redis, MongoDB, and Qdrant with `docker compose -f backend/docker-compose.yml up -d --wait`, then start the services and frontend as described in the [root README](../../README.md).
- Use two separate test accounts or browser profiles for the isolation step. Sign in before the timed demo so authentication does not consume the two-minute walkthrough.
- Prepare two small original/license-safe PDFs with distinct, easily checked facts (for example one gardening/rainwater guide and one compost guide). Do not use private user uploads or real credentials.
- Keep the latest benchmark report open and, if a GitHub Actions run exists, open the actual run for `v2.0-development`. Do not describe a pending or absent run as passing.

## Walkthrough (about 2 minutes)

| Time | Action and narration |
|---|---|
| 0:00–0:12 | Show the existing Braincell workspace and its agent selector. Select **Knowledge Base**. This is the existing workspace UI, not a separate demo frontend. |
| 0:12–0:30 | In **Your Knowledge Base**, choose **Fixed-size chunks** or **Semantic chunks**, then select both prepared PDFs in one upload. Point out that the UI sends repeated `files` fields and the selected strategy. |
| 0:30–0:43 | Show the indexed document list and chunk counts. Explain that each document is parsed, page metadata is retained, and MongoDB chunks plus Qdrant vectors are stored under the signed-in user. |
| 0:43–1:02 | Ask a question that requires both PDFs, such as: “Which guide warns against drinking roof runoff, and what brown-to-green balance does the compost guide recommend?” Show the answer and its numbered sources. Expand each citation to show filename, page, and passage. |
| 1:02–1:20 | Switch to the second, separately authenticated test profile. Show that its knowledge-base list does not contain the first user's PDFs; ask the same question and show the no-indexed-evidence response. Return to the first profile if needed. |
| 1:20–1:32 | Delete one document using its trash control. Show it disappearing from the list; explain that deletion removes the user's MongoDB chunks and Qdrant vectors as well as the document record. |
| 1:32–1:48 | Open `docs/benchmarks/performance-comparison.md` or the committed report. State that it is an offline deterministic proxy benchmark, not live Gemini/Qdrant evidence; call out the 100% unanswerable false-positive rate and that faithfulness was not measured. |
| 1:48–2:00 | Open GitHub Actions, choose the actual workflow run for `v2.0-development`, and show its real job states. If no completed run exists, say so and show the configured CI jobs without claiming a passing result. |

## Demo safety and evidence

- Use only the prepared synthetic/license-safe PDFs.
- Keep API keys, `.env` files, service-account JSON, personal account details, and unrelated user documents off-screen.
- Capture only real application and GitHub Actions screens. No screenshots, video, deployment URL, or remote CI result is included in this repository yet.
- The document API and result shapes are in [`docs/api/openapi.yaml`](../api/openapi.yaml); test and benchmark caveats are in [integration results](../testing/integration-results.md) and [benchmark methodology](../benchmarks/performance-comparison.md).
