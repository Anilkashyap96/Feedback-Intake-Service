# PLAN.md — Feedback Intake Service

> Written **before** implementation. The Gherkin scenarios below are the spec; the tests are named to them.

## 1. Scope

A small service that accepts freeform feedback text, asks an AI model to extract structured content, validates it against a Zod contract, stores it in memory, and exposes it via a typed API and a minimal dashboard. Infrastructure is described in AWS CDK (not deployed).

**Stack (chosen for speed and explainability):** TypeScript throughout. NestJS + Zod (API), React + Vite (dashboard), Jest + supertest (tests), AWS CDK (IaC). NestJS is the stack I know best, so I can extend it live in the interview without friction. I use Zod rather than class-validator so the contract is a single source of truth, shared by the API input, the model-output gate and the stored record. (The dashboard later got its own copy of the types so the frontend has no dependency on backend source; see section 9.)

**NestJS shape (kept deliberately small):** one `FeedbackModule` with a controller, a service and an in-memory repository. A global-style `ZodValidationPipe` validates request bodies. The AI provider sits behind a one-method interface (`FeedbackExtractor`), injected by a DI token, with a real implementation and a mock one for offline runs. Tests swap the extractor with `Test.createTestingModule(...).overrideProvider(...)`, which makes the invalid-model-output scenarios easy to drive. An exception filter maps `ExtractionInvalidError` to `502 EXTRACTION_INVALID`.

### Ownership split (the core design decision)
| Owned by the **model** (content only) | Owned by **our code** |
|---|---|
| `category`, `sentiment`, `severity`, `summary`, `suggestedAction` | `id`, `submittedAt`, `status` (always starts `new`), the original `text`, normalisation (trim, length caps) |

The model's output is treated as untrusted input. It never sets identifiers, timestamps or status.

### Schema (`FeedbackRecord`)
The brief's fields, plus `text` (the original submission, so a record can be re-triaged and audited). Enums are closed. `summary` is 1–200 chars, `suggestedAction` 1–300 chars.

## 2. In / Out

**In:** Zod contract validated at three boundaries (API input, model output, API output); one model call; `POST /feedback`, `GET /feedback`, `GET /feedback/:id`; in-memory store; dashboard with record table and counts by category and severity; targeted tests; CDK stack; README, HARDENING.md, DECISIONS.md.

**Out (deliberately):** auth, real deployment, persistent DB, CI, containers, observability stack, UI polish/theming, exhaustive tests, status-update endpoint (the `status` field exists in the contract; changing it is a next step).

## 3. Invalid-model-output policy
1. Parse the model response as JSON, then validate against the content schema (`ExtractionSchema`, strict, no unknown keys).
2. On failure, **retry once**, feeding the validation error back to the model.
3. If the retry also fails, **reject the submission with `502 Bad Gateway`** and a stable error code (`EXTRACTION_INVALID`). **Nothing is stored.**
4. No silent coercion or "best guess" defaults: a wrong category stored quietly is worse than a visible failure.

## 4. Risks
| Risk | Mitigation |
|---|---|
| Model returns malformed JSON, extra fields, or out-of-enum values | Strict Zod gate + one retry + 502 (above) |
| Model tries to set `id`/`status`/`submittedAt` | Strict schema rejects unknown keys; code owns those fields |
| Prompt injection inside feedback text | Text is passed as data; output is schema-gated, so the worst case is a wrong-but-valid classification |
| Oversized or empty input | Input schema: trimmed, 1–2000 chars, else `400` |
| Needing an API key to run the project | Mock extractor is the default; real provider enabled by env var |
| Scope creep / overrunning the 4–5 hour budget | The Out list above; time-box each phase |

## 5. Acceptance criteria (Gherkin)

```gherkin
Feature: Feedback intake

  # Scenario 1 — the happy path
  Scenario: A valid submission produces a conforming record
    Given the extractor returns valid content:
      | category | sentiment | severity | summary                   | suggestedAction        |
      | bug      | negative  | high     | Login fails on mobile app | Investigate login crash |
    When a user submits the feedback "The app crashes every time I try to log in on my phone"
    Then the response status is 201
    And the response body satisfies the FeedbackRecord schema
    And the record has a server-generated id and a submittedAt timestamp
    And the record status is "new"
    And the original text is preserved on the record
    And the record can be retrieved with GET /feedback/{id}
    And the record appears in GET /feedback

  # Scenario 2 — the model breaks the contract
  Scenario Outline: The model returns content that violates the contract
    Given the extractor returns <bad_output> on every attempt
    When a user submits the feedback "Something is wrong with checkout"
    Then the response status is 502
    And the error code is "EXTRACTION_INVALID"
    And no record is stored
    And GET /feedback does not contain the submission

    Examples:
      | bad_output                                        |
      | an unknown category "complaint"                   |
      | a missing "severity" field                        |
      | an extra field "status" set to "resolved"         |
      | a non-JSON string                                 |

  # Scenario 2b — the retry path
  Scenario: The model recovers on retry
    Given the extractor returns invalid content on the first attempt
    And valid content on the second attempt
    When a user submits the feedback "Please add dark mode"
    Then the response status is 201
    And the extractor was called exactly 2 times

  # Scenario 3 — the input boundary
  Scenario Outline: Invalid input is rejected before reaching the model
    When a user submits <input>
    Then the response status is 400
    And the extractor is not called

    Examples:
      | input                    |
      | empty text               |
      | whitespace-only text     |
      | text over 2000 characters|
      | a body with no text field|
```

## 6. Test mapping
Each test name begins with its scenario, e.g. `Scenario 1: valid submission produces a conforming record`. Plain Jest cases, one-to-one with the scenarios above (no Cucumber runner; it adds setup time without adding signal).

**Test-first:** Scenario 2 (invalid model output) is written first. The failing test is committed before the extraction gate exists, and the commit history shows it.

## 7. Phases and time budget (~5 hours)
| Phase | Work | Budget |
|---|---|---|
| **Plan** | This document; commit | 0.5 h |
| **Execute** | Failing test for Scenario 2 → contract + gate → Scenario 1 and 3 → API → dashboard → CDK stack | 3.5 h |
| **Harden** | Error paths, tightened validation, HARDENING.md, DECISIONS.md, README, fresh-clone run-through | 1 h |

Commit sequence: `plan` → `test: scenario 2 (failing)` → `feat: contract + gate` → `feat: api` → `feat: dashboard` → `infra: cdk` → `harden`.

## 8. Definition of done
- All scenario tests pass; `npm run dev` works from a fresh clone with no API key (mock extractor).
- README states what is mocked.
- Nothing from the Out list has been built.

## 9. Changes since this plan was written (honest log)
The plan above is the original, committed before any code. What changed during execution and hardening:
- **Test runner:** Jest (not Vitest), the NestJS default, to avoid SWC decorator setup. Already reflected in section 6.
- **New failure mode (hardening):** a model that is unreachable or times out now returns `503 EXTRACTOR_UNAVAILABLE`, distinct from
  `502 EXTRACTION_INVALID`. Transport failures are not retried; only contract violations get the single retry.
- **Extra tests:** `backend/test/hardening.spec.ts` covers the 503 paths and provider selection. They are not Gherkin scenarios.
- **Dashboard aggregates:** counts by category, severity, sentiment and status. "% resolved" was dropped because there is no way
  to change `status` (the status-update endpoint is in the Out list), so it would always read 0%.
- **Pinned versions:** NestJS 11 and TypeScript 5.9 (newer majors broke the Jest setup).
- **Frontend decoupled:** the dashboard no longer imports types from the backend; it keeps its own `frontend/src/types.ts`. Trade-off: contract changes are mirrored by hand.
