# Feedback Intake Service

Users submit freeform feedback. An AI model extracts a structured summary; the service validates it against a Zod
contract, stores it (in memory), and exposes it through a typed API and a small dashboard. Infrastructure is described
in AWS CDK (synthesised, **not deployed**).

| Doc | What it is |
|---|---|
| [PLAN.md](PLAN.md) | Scope, in/out, risks, **Gherkin acceptance criteria** (written before the code) |
| [HARDENING.md](HARDENING.md) | What was tightened, and what is deliberately left out |
| [DECISIONS.md](DECISIONS.md) | Key choices, limitations, AI vs. human calls |

## What is real and what is fake (read this first)

- **The AI extractor is a MOCK by default.** `MockExtractor` is a deterministic keyword heuristic, *not* a model. It exists
  so the project runs offline with no API key. Classifications from it are crude by design.
- **A real model extractor is implemented** (`AnthropicExtractor`) and selected with `AI_PROVIDER=anthropic`. It has
  **not been exercised against the live API** in this repo's automated tests (no key or network in CI-less local runs);
  the tests drive the validation gate with a fake extractor instead. Treat the real provider as untested until you run it once with a key.
- **Storage is in memory.** Restarting the API loses all records. This is intended by the brief.
- **The CDK stack is never deployed.** It synthesises (`cdk synth`) and the bundled Lambda was smoke-tested locally, but
  nothing has been run in AWS. The stack provisions a DynamoDB table that the app does not use yet (see DECISIONS.md).

## Run it locally

Requires Node 20+ (developed on Node 22).

```bash
# 1. install everything
npm run install:all

# 2. terminal A: API on http://localhost:3000 (mock extractor, no key needed)
npm run dev:api

# 3. terminal B: dashboard on http://localhost:5173 (proxies /feedback to the API)
npm run dev:web
```

Open http://localhost:5173, submit some feedback, and watch the table and aggregate counts update.

Or use the API directly:

```bash
curl -X POST localhost:3000/feedback -H 'content-type: application/json' \
  -d '{"text":"The app crashes every time I log in."}'
curl localhost:3000/feedback
curl localhost:3000/feedback/<id>
```

### Using a real model (optional)

```bash
cd backend
AI_PROVIDER=anthropic ANTHROPIC_API_KEY=sk-ant-... npm run dev
```

| Variable | Default | Meaning |
|---|---|---|
| `AI_PROVIDER` | *(unset = mock)* | `anthropic` to use a real model |
| `ANTHROPIC_API_KEY` | | Required when `AI_PROVIDER=anthropic`; the app refuses to start without it |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Model id |
| `EXTRACTOR_TIMEOUT_MS` | `20000` | Per-attempt timeout for the model call |
| `PORT` | `3000` | API port |

## API

| Method & path | Success | Errors |
|---|---|---|
| `POST /feedback` `{ "text": string }` | `201` + `FeedbackRecord` | `400 INVALID_INPUT`, `502 EXTRACTION_INVALID` (model broke the contract), `503 EXTRACTOR_UNAVAILABLE` (model unreachable / timed out) |
| `GET /feedback` | `200` + `FeedbackRecord[]` (newest first) | |
| `GET /feedback/:id` | `200` + `FeedbackRecord` | `404 NOT_FOUND` |

`FeedbackRecord` = the brief's fields + `text` (the original submission). The model supplies only
`category / sentiment / severity / summary / suggestedAction`; `id`, `submittedAt`, `status` (`new`) and `text` are set by our code.

## Tests

```bash
npm test          # 19 tests, no network, no API key
```

Test files map to the Gherkin scenarios in PLAN.md:

| File | Scenarios |
|---|---|
| `backend/test/scenario2.invalid-model-output.spec.ts` | Scenario 2 (written **first**, committed failing; see `git log`) |
| `backend/test/scenario1-3.feedback-intake.spec.ts` | Scenario 1, 2b (retry recovers), 3 (input boundary) |
| `backend/test/hardening.spec.ts` | Hardening-phase error paths and provider selection |

## Infrastructure (AWS CDK, not deployed)

`infra/` is **independent of the app code**: it never reads `backend/` or `frontend/` source. It is given two *built artifacts*
through CDK context and stops with a clear error if either is missing:

| Context | What it is | How it is built |
|---|---|---|
| `-c apiBundleDir=<dir>` | Folder containing `index.js`, the bundled Lambda | `npm run bundle:lambda` (in `backend/`) |
| `-c siteDir=<dir>` | Folder containing the built dashboard | `npm run build` (in `frontend/`) |

```bash
npm run synth     # convenience: builds both artifacts, then synthesises into infra/cdk.out (no AWS credentials needed)

# or run the infra package on its own, pointing it at any built artifacts:
cd infra && npx cdk synth -c apiBundleDir=/path/to/lambda-bundle -c siteDir=/path/to/site-build
```

`cdk synth` may log a blocked STS call when run without credentials; that is an account lookup and is harmless for a
synth-only stack.

Shape: CloudFront serves the S3-hosted dashboard and routes `/feedback*` to API Gateway (HTTP API) -> Lambda (NestJS).
Secrets Manager holds the model key (set the value out-of-band after deploy); DynamoDB is provisioned as the target store.

## Layout

```
backend/   NestJS API (Zod contract, extraction gate, in-memory repo, Lambda entry) + Jest tests
frontend/  React + Vite + Mantine dashboard (standalone: shares no source code with the backend)
infra/     AWS CDK stack (standalone: takes built artifacts as input, shares no source code)
```
