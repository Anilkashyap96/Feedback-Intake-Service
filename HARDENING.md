# HARDENING.md

## What I did to make it resilient

**1. Invalid-model-output gate (the main one).** Model output is treated as untrusted input. `extractWithGate`
parses it (JSON if it is a string), validates it against a **strict** Zod schema (closed enums, length caps, unknown
keys rejected), retries **once** with the validation error fed back to the model, and otherwise fails with
`502 EXTRACTION_INVALID`. Nothing is stored on failure. There is deliberately no coercion or defaulting: a wrongly
classified record stored silently is worse than a visible error. Because the schema is strict, the model also cannot
smuggle in `id`, `status` or `submittedAt`.

**2. Three validation boundaries.** Client input (trimmed, 1-2000 chars, unknown keys rejected -> `400`, before the model
is ever called), model output (above), and the assembled record (re-validated against `FeedbackRecordSchema` before it is stored).

**3. Distinct failure modes, found after the first green run.** The first version returned a generic `500` if the model
call itself failed. I split it: *"model answered wrongly"* is `502`, *"model unreachable / errored / timed out"* is
`503 EXTRACTOR_UNAVAILABLE`. Each model call has a timeout (`EXTRACTOR_TIMEOUT_MS`); transport failures are **not** retried
(the one retry is for contract violations). Upstream error text is never returned to the client.

**4. Fail fast on misconfiguration.** `AI_PROVIDER=anthropic` without an API key stops the app at startup instead of failing
on the first user request. The default is the offline mock, so a missing key cannot silently break a demo.

**5. Prompt-injection posture.** Feedback text is passed to the model as delimited data with an instruction not to follow it.
This is not a guarantee; the real defence is that output is schema-gated, so the worst outcome is a wrong-but-valid classification.

**6. A bug the unit tests could not see.** Synthesising the CDK stack and *invoking the bundled Lambda* showed every request
returning `500`: esbuild does not emit decorator metadata, so NestJS type-based injection gave `undefined`. Fixed with explicit
`@Inject(...)`. The lesson is that ts-jest and the production bundle are different compilers; a bundle-level smoke test belongs in CI.

## What I would add before production, and why it was rightly left out here

| Add | Why it matters | Why not in a 4-5 hour exercise |
|---|---|---|
| **CI gates**: typecheck, tests, `cdk synth`, dependency audit, bundle smoke test | Catches the class of bug in item 6 automatically | Explicitly a non-goal; no pipeline to run it in |
| **Real persistence** (DynamoDB adapter behind `FeedbackRepository`) | In-memory data is lost on restart, and Lambda instances do not share memory | The brief asks for in-memory; the table is already in the CDK stack |
| **Live-provider contract test** against the real model, run on a schedule | The real extractor is currently untested here; prompt or model drift would only show up in production | Needs a key, network and spend |
| **Observability**: structured logs with a request id, metrics on gate-failure rate, retry rate and latency, alarms | The gate-failure rate is the single best signal of model drift | Non-goal (no observability stack) |
| **Promotion with approvals and rollback**: per-stage env, manual approval to prod, Lambda aliases with gradual (canary) deploys and automatic rollback on alarms | Safe change of a paid, user-facing path | No real deployment is allowed |
| **Auth, per-client rate limiting, WAF, budget alarm** | Every request can trigger a paid model call; only API-wide throttling exists today | Auth is an explicit non-goal |
| **End-to-end tests** (browser against a deployed or local stack) | Verifies the dashboard-to-API path | Broad coverage is a non-goal |
| **Idempotency key on `POST`** | A client retry after a timeout currently creates a duplicate record | Needs persistence first |
| **PII handling**: feedback may contain personal data; define retention, redaction before sending to a third-party model | Compliance, especially if this sits in a regulated domain | Out of scope without a data policy |
