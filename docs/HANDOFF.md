# OAuth Runway: handoff

Written for a fresh session. The backend (P0–P2) is done. **Next phase: P3, the UI.** `app/page.tsx` is still a placeholder.

OAuth Runway takes an app name and returns a guide to getting a working OAuth integration with that app. The guide lists the setup stages and the review or approval gate, with the scopes, limits, gotchas and blockers. It also gives a deterministic grade from A (self-serve) to E (no public OAuth), with every claim backed by evidence.

- Repo: https://github.com/meet987654/OAuth-Runway (branch `main`)
- Full rationale, in order of change: `docs/CORRECTIONS.md` (entries 1–14). Design summary: `README.md`.

## Ground rules (still in force)

- Secrets go in `.env` only, which is gitignored. `.env.example` is committed. No keys in the repo, logs or traces.
- Org and account IDs are redacted (`lib/agent/redact.ts`) from errors, traces and terminal output.
- The agent never submits forms, never logs in and never creates accounts. Probes only use GETs with a dummy client id.
- Free-tier models only (Groq). Wait times that no official page states stay `null`. Quotes are never edited to make them pass.
- Commits use the exact messages the user gives, authored by "Meet", with no co-author lines. Push after each commit.
- Generated guides from live runs go to the scratchpad and are not committed. Only `data/guides/*.json`, the hand-checked library, is committed.
- If a run fails or goes over budget, show the raw error. Don't retry silently.

## Architecture

### Pipeline (`lib/agent/pipeline.ts`, `runAgent(query, deps)`)

| # | Step | What it does | Files |
|---|------|--------------|-------|
| 1 | resolve | `gpt-oss-20b` turns the query into the app name, homepage, docs/console URLs, `official_domains`, `docs_hosts` (e.g. `pipedrive.readme.io`), `review_hosts` (e.g. `marketplace.zoho.com`), `oauth_hosts` and Composio slug guesses. Unknown or fake apps stop here with `not_found`. | `draft.ts` (`ResolveSchema`) |
| 2 | cache | Returns a saved guide unless `useCache: false`. | `store.ts` |
| 3 | Composio | Checks the Composio toolkit page for managed OAuth. | `composio.ts` |
| 4 | discover | Runs 10 fixed Firecrawl queries (gate queries early). `pickPages` keeps official hosts only, round-robin across queries, at most 8 pages. Pages are fetched with `safeFetch` (SSRF-guarded). Pages with 0 passages are fetched again through Firecrawl scrape to render JS. The console URL is GET-checked. | `discover.ts`, `tools.ts`, `net.ts` |
| 5 | passages | `cleanText` removes markdown images, unwraps links and drops query URLs. Passages are numbered by sentence as `[P{n}.S{m}]`. | `text.ts`, `discover.ts` |
| 6 | probe | Fetches OAuth discovery docs and requests the authorize endpoint with a dummy client. This is the only source of **tested** evidence. | `pipeline.ts`, `draft.ts` (`probeChecks`) |
| 7 | extract | `gpt-oss-120b` runs five strict-JSON calls: review_gate, setup, review_details, scopes, limits. Each claim is `{value, evidence_kind, cite_ids, note}`. If a call's output won't parse, it is retried once with half the passages; a section that still fails goes into `sections_failed`. | `draft.ts` (`SECTIONS`), `groq.ts`, `llm.ts` |
| 8 | build | `resolveCites` turns cite ids into exact quotes with their URL. Unknown ids are rejected and the claim becomes uncertain. List items without a cite are dropped. The review gate counts only if it is cited. | `draft.ts` (`buildDraft`, `draftToGuide`) |
| 9 | support check | `gpt-oss-20b`, 8 (claim, quote) pairs per call: does the quote back the claim? If not, the claim becomes uncertain. A failed batch stays *unchecked*, never "supported". | `support.ts` |
| 10 | verify | Every `source_url` is fetched again (JS pages through the scraper). A quote that isn't found there is downgraded. | `verify.ts` |
| 11 | grade | `gradeGate` decides between a single grade, a range, or "not graded" with unknowns and a code-written provider email. `computeGrade` and `gradeRange` are deterministic. | `draft.ts`, `grade.ts` |
| 12 | save | Saves the guide and the run trace (steps, tool calls, tokens per model, `llm_calls` timing, `support_check`). SQLite locally, Postgres when `DATABASE_URL` is set. | `store.ts` |

### Pacing and budget

- **Pacing:** `TokenBucket` in `groq.ts` reads Groq's `x-ratelimit-*` headers. It sizes the next call from real usage plus a 15% margin and waits only when that call won't fit. A 429 waits for `retry-after` once; a second 429 throws `ModelRateLimitError`.
- **Budget:** 240 s on Groq, 6 searches (spaced 6.5 s apart, Firecrawl free tier), 14 page fetches, 8 probes (`tools.ts`, `DEFAULT_BUDGET`). When the budget runs out, the guide is published as `partial`.
- **Quota check:** `lib/agent/quota.ts`, before resolve. Busy means the run returns `status: "busy"` and saves nothing. Snapshots are stored in the `kv` table so the CLI and the server share them (see correction 16).
- **Models:** extraction sections alternate `openai/gpt-oss-120b` / `qwen/qwen3.8-27b` (`sectionModel` in `pipeline.ts`); the trace has `section_models`.

### Other files

- `lib/schema.ts`: Zod schema for the Guide (below).
- `lib/grade.ts`: the grade, the clocks (time to first connection and to production), confidence and `gradeRange`.
- `lib/ui/result.ts`: `resultHeadline(finalEvent)`.
- `app/api/generate/route.ts`: `POST`, streamed as SSE. It sends one event per step, `{step, status, detail}`, and then a final event, one of:
  - `{slug, partial, grade?, not_graded?, grade_range?}`
  - `{failed, message, reason}`
  - `{error, not_found?}`

  The route has a per-IP rate limit (`ratelimit.ts`) and `maxDuration` 300.
- `data/guides/*.json`: six hand-checked library guides (GitHub, Gmail, LinkedIn, Outlook, Notion, Slack).
- `scripts/`:
  - `generate.ts`: live run from the CLI.
  - `check-quotes.ts`: re-verifies the quotes in the library guides.
  - `probe.ts`, `fetch-text.ts`: debugging helpers.

## Evidence rules

Every claim is `{value, evidence}`. `evidence.kind` is one of three:

- **tested**: the agent observed it directly (OAuth discovery doc, authorize endpoint response, console GET). Never written by the model.
- **sourced**: an exact quote **selected** from a fetched official page by cite id (quotes are never written by the model). It must also pass the support check and be found again by the verifier (`verified: true`).
- **uncertain**: everything else, with a `note` that says why. `unsupported: true` marks a claim the support check rejected; the grader ignores it. For example: "unknown: …", "rejected citation (…)", "quote doesn't support the claim: …", "quote not found on re-fetch", "not cited from a fetched page (model said …)".

The rules that follow from this:

- **Lists are sourced-only.** Requirements, gotchas, scopes and blockers without a fetched source are dropped. An empty section shows one placeholder: "No sourced information found for this section".
- **The review gate must be cited.** `required_for_production` and `kind` count only if sourced, supported and verified. The one exception is grade E (`kind = closed`), which still needs a fetched page behind it.
- **Grades are never computed from placeholders or uncited gates.**
- **Official sources only:** `official_domains`, `docs_hosts`, `review_hosts` and `docs.composio.dev`. On shared hosting (readme.io, gitbook.io, zendesk.com and others), only the exact hostname counts.
- **Confidence** is the share of claims that are tested or sourced *and* verified. Our own effort estimates are excluded.

## What the guide JSON contains (`lib/schema.ts`)

| Field | Meaning |
|---|---|
| `slug`, `app_name`, `homepage`, `docs_url` | Identity |
| `composio` | `toolkit_slug?`, `managed_oauth` claim |
| `stages[]` | `{id, title, steps[{text, url?, evidence}], wait_days: claim(Range \| UpTo \| null), effort_hours, …}`. Setup and production stages |
| `requirements[]`, `gotchas[]` | `claim(string)`, sourced-only |
| `scopes[]` | `{name, tier, triggers_review: claim(bool), …}` |
| `review` | `applies_to?` (`listing` when the cited review only covers Marketplace listing), `required_for_production`, `kind` (none / optional_listing / light_review / app_review / verification / security_assessment / partner / closed), `security_assessment`, `paid_tier_required`, `test_mode_user_cap` (all claims) |
| `blockers[]` | `{symptom, cause, fix, evidence}` |
| `agent_checks[]` | Probe and console results (tested) |
| `you_do[]` | Steps only the user can do (sign in, register the app) |
| `provider_email_draft?` | With unknowns: a code-written email asking exactly the unknown questions |
| `partial?` | Budget ran out, sections failed, or not graded |
| `sections_failed?[]` | `{section, reason}`: content is missing, not guessed |
| `not_graded?` | "Not graded: review requirements unknown" or "Not graded: setup steps unknown" |
| `unknowns?[]` | `{field, question, confirm_with}`: what's unknown and which page type would confirm it |
| `grade_range?` | `{min, max, max_kind, label}`, e.g. "A–C · review requirement unknown". Only when the gate is uncited and setup is known |
| `generated` | `{by: library \| agent, model?, at, run_id?}` |

The grade itself, `{grade, reason, time_to_first_connection, time_to_production, confidence}`, is computed from the guide (`computeGrade`). It is not stored in the guide.

## Commands

```bash
pnpm install
pnpm dev                     # Next.js dev server
pnpm typecheck               # tsc --noEmit
pnpm test                    # vitest run
pnpm generate "Pipedrive" --no-cache --out <dir>   # live run; prints steps, grade/range, evidence, support, verify, time, tokens
pnpm check-quotes            # re-verify quotes in data/guides/*.json
pnpm pregenerate             # Calendly, HubSpot, Asana, Pipedrive, Zoho CRM, Netflix, one at a time with pauses
```

On Windows Git Bash, run the binaries directly: `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/vitest run`, `./node_modules/.bin/tsx scripts/generate.ts …`.

## Environment variables (names only; see `.env.example`)

`GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_RESOLVE_MODEL`, `GROQ_EXTRACT_ALT_MODEL` (`none` = off), `GROQ_TPM_LIMIT`, `FIRECRAWL_API_KEY`, `LLM_PROVIDER`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `DATABASE_URL`, `RUN_BUDGET_MS`.

The current setup uses Groq (free tier) and Firecrawl, with SQLite at `data/runs.db`, which is gitignored.

## Tests

238 tests in 11 files (`tests/`), all passing (see the latest commit). Typecheck is clean. `tests/quota.test.ts` covers the busy check, Firecrawl spacing and guide versions.

Most agent behaviour is in `tests/agent.test.ts`, which uses a scripted fake LLM and fake fetchers. It covers:

- cite resolution, sourced-only lists and the cited gate
- the support check, the grade range and passage cleaning
- the JS fallback and the budget

## Last live runs (commit 8005c60)

| App | Result | Gate cited | Support downgrades | Verifier | Time |
|---|---|---|---|---|---|
| Pipedrive | A–C · review requirement unknown | no | 0 of 8 (2 unchecked: a batch failed Groq JSON validation) | 10/10 found, 0 downgraded | 60.2 s |
| Zoho CRM | C: app review required, stated wait 2 weeks | yes (zoho.com/marketplace/help-guide/review-process-guidelines.html) | 3 of 18 | 16/16 found, 0 downgraded | 88.9 s |
| Netflix | A–C · review requirement unknown (**wrong, see limits**) | no | 0 of 0 | 0/0 | 13.5 s |

## Known limits

1. ~~The range applied even when setup had no sourced claims (Netflix "A–C").~~ Fixed in correction 15.
2. ~~Gate quotes about listing passed as "required for production".~~ Fixed in correction 15 (`review.applies_to = "listing"`). The detection is a keyword rule, so new phrasings may slip through.
3. ~~The support check had false negatives on unit conversions.~~ Fixed in correction 15 (waits are checked in code). Rejected claims are now ignored by the grader (`evidence.unsupported`).
4. **Firecrawl search 429s.** Mitigated in correction 16 (6 searches, spaced). A 429 is still skipped and logged, not retried.
5. **One failed support batch** (Groq `json_validate_failed`) leaves its claims unchecked. There is no retry yet.
6. **Resolve is not deterministic.** It returned `pipedrive.readme.io` in one Pipedrive run and not in the next, so the pages found vary from run to run.
7. **Groq free tier: 8K TPM per model.** Extraction spends 40–60 s waiting on pacing. A run takes 60–95 s, and the budget is 240 s.
8. ~~No UI yet.~~ P3 done. **Qwen extraction has not been run live** (added in correction 16, after the last live runs).

## Next phase: P3 UI

Build `app/page.tsx` (and the components) on top of `POST /api/generate` (SSE) and the saved guides.

- **Input:** an app name, with a live step log streamed from SSE (`step / status / detail`).
- **Result headline:** use `resultHeadline`. It handles three cases:
  - a single grade;
  - a **range** ("A–C · review requirement unknown");
  - **not graded**.

  Treat "not graded" and the range as first-class states, not errors. Show `unknowns` (question and confirm-with page) and `provider_email_draft` with a copy button.
- **Guide view:**
  - Stages with steps, waits and effort.
  - The review gate, scopes, requirements, gotchas and blockers.
  - The clocks and confidence.
- **Evidence on every claim:**
  - A badge for tested, sourced or uncertain.
  - The quote and source link for sourced claims.
  - The note for uncertain claims (why it's uncertain).
- **Other states:**
  - `partial` and `sections_failed` shown as banners.
  - The Composio managed-OAuth badge.
- **Library:** browse the six `data/guides`.
