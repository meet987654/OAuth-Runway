# OAuth Runway: handoff

Written for a fresh session. Done: backend (P0–P2), UI (P3), quota-aware runs (correction 16), P4 step 1 (hand-check sample). **Next: P4 step 2 (verification report), then step 3 (/ops page).** Spec at the end of this file.

OAuth Runway takes an app name and returns a guide to getting a working OAuth integration with that app. The guide lists the setup stages and the review or approval gate, with the scopes, limits, gotchas and blockers. It also gives a deterministic grade from A (self-serve) to E (no public OAuth), with every claim backed by evidence.

- Repo: https://github.com/meet987654/OAuth-Runway (branch `main`)
- Full rationale, in order of change: `docs/CORRECTIONS.md` (entries 1–17). Design summary: `README.md`.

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
- **Models:** extraction uses `openai/gpt-oss-120b`; a rate-limited section (429 with retry-after past the budget, or a second 429) is re-run on `openai/gpt-oss-20b` (`extractFallback`), and is uncertain only when both are limited. The quota check treats the pair as one group: busy only when both are. `qwen/qwen3.8-27b` is opt-in via `GROQ_EXTRACT_ALT_MODEL` (correction 17). The trace has `section_models`.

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
pnpm warm                    # Calendly, HubSpot, Asana, Pipedrive, Zoho CRM, Netflix, one at a time with pauses
pnpm warm --only "Asana,HubSpot" --force   # skips apps with a done guide unless --force
pnpm sample --dir <scratch>  # regenerate the hand-check sample elsewhere (never over the filled-in CSV)
```

On Windows Git Bash, run the binaries directly: `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/vitest run`, `./node_modules/.bin/tsx scripts/generate.ts …`.

## Environment variables (names only; see `.env.example`)

`GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_RESOLVE_MODEL`, `GROQ_EXTRACT_FALLBACK_MODEL` (default `openai/gpt-oss-20b`, `none` = off), `GROQ_EXTRACT_ALT_MODEL` (opt-in, unset by default), `GROQ_TPM_LIMIT`, `FIRECRAWL_API_KEY`, `LLM_PROVIDER`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `DATABASE_URL`, `RUN_BUDGET_MS`.

The current setup uses Groq (free tier) and Firecrawl, with SQLite at `data/runs.db`, which is gitignored.

## Tests

249 tests in 12 files (`tests/`), all passing, all offline (see the latest commit). Typecheck is clean. `tests/quota.test.ts` covers the busy check, Firecrawl spacing and guide versions; `tests/scripts.test.ts` checks that no package script is a pre/post hook of another, the warm planning, and the default extraction models (no qwen).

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

## P4: verification report + ops page

Commit per step (messages: "P4 step 2: verification report", "P4 step 3: ops page"), authored by Meet, no co-author lines, push after each. Run typecheck and tests after each step and paste the outputs, plus screenshots of /report and /ops (playwright-core + local Chrome; the dev server is `pnpm dev`). **Run no new live generations.**

### Step 1: done (commits 5e948e4, then "P4 step 1: rebalance agent sample")

- `scripts/sample.ts` (`pnpm sample`, seed `20261205`) wrote `docs/verification-sample.csv` and `docs/verification-sample.md`. It makes no network calls. The agent picks are pinned to version 1 of each guide, so later runs don't change the sample. Don't regenerate into `docs/` once the CSV is filled in (`--dir` writes elsewhere).
- 30 claims: V01–V24 library (4 per guide), V25–V28 Zoho CRM sourced, V29 Calendly probe, V30 Pipedrive probe.
- CSV columns: `id, app, origin (library|agent), field, claim, evidence_kind, source_url, quote, my_verdict (correct|corrected|unverifiable), my_note`. **The user fills in `my_verdict` and `my_note`; never write them yourself.** Start step 2 only after the user says "filled", and check that every row has a verdict (list any that don't).
- Agent guides live only in the local SQLite store (`data/runs.db`, gitignored). On 2026-12-05 the accidental `pregenerate` hook (correction 17) added versions: `zoho-crm`, `calendly`, `pipedrive`, `netflix` (v1–v3), `asana`, `hubspot` (v1–v2), and `github`, `slack` (v1, under library slugs; the library still wins on the guide page). Several of those failed `setup`/`scopes`, the sections qwen filled.

### Step 2: verification report

`scripts/report.ts` reads the filled CSV and all stored runs (`runs` table traces + guides) and writes `docs/VERIFICATION.md`; the `/report` page shows the same content (server-rendered; share one builder function between script and page).

1. **Hand check:** counts and % correct / corrected / unverifiable, split library vs agent. List every "corrected" row (what was wrong, what's right, from `my_note`).
2. **Agent vs library:** run nothing new. For apps with BOTH a library guide and an agent guide, compare per field (review required, review kind, managed OAuth, PKCE, test-mode cap): agree / disagree / agent-unknown. If none overlap, say so. (GitHub and Slack now overlap: the store has agent guides under those slugs, read with `findGuide(slug, { generatedOnly: true })`. Note in the report that GitHub's scopes section failed in that run.)
3. **Self-checks across all stored runs:** quotes selected, support-check downgrades (`trace.support_check`), verifier found/downgraded, claims dropped as unsourced, sections failed, runs not graded vs graded vs range.
4. **What we could not verify:** real approval wait times (only provider-stated), private vs listed app review where docs only cover listing (`review.applies_to = "listing"`), anything marked unverifiable.
5. **Corrections:** link `docs/CORRECTIONS.md` and summarise the top 5.

### Step 3: /ops page (the function's own metrics)

- Library guides count; agent guides count; versions (`listVersions`).
- Evidence: % sourced, % verified, uncertain claims waiting for review (list with app + field + note), effort estimates count (`ledger`, `evidenceCounts` in `lib/ui/view.ts`).
- Freshness: guides older than 30 days (none yet; show the rule).
- Live runs: total, graded / range / not graded / failed / busy, median time, tokens per model per run, Firecrawl searches per run (from traces: `tool_calls`, `tokens.by_model`).
- Quota now: Groq per model (stored headers via `loadQuota` + `dailyTokensLeft`), Firecrawl credits (`firecrawlCredits`).
- Server-rendered, plain tables, no charts. Link it in the footer.
