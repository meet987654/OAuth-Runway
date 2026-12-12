# OAuth Runway: handoff

Written for a fresh session. Done: backend (P0–P2), UI (P3), quota-aware runs and fallback model (corrections 16–17), P4 (verification sample, AI-assisted check, `/report`, `/ops`), P5 in the repo (Railway config, README, secret scan, submission checklist). **Left: the owner deploys on Railway and fills in `docs/SUBMISSION.md`.**

OAuth Runway takes an app name and returns a guide to getting a working OAuth integration with that app. The guide lists the setup stages and the review or approval gate, with the scopes, limits, gotchas and blockers. It also gives a deterministic grade from A (self-serve) to E (no public OAuth), with every claim backed by evidence.

- Repo: https://github.com/meet987654/OAuth-Runway (branch `main`)
- Full rationale, in order of change: `docs/CORRECTIONS.md` (entries 1–17). Design summary: `README.md`.

## Ground rules (still in force)

- Secrets go in `.env` only, which is gitignored. `.env.example` is committed. No keys in the repo, logs or traces.
- Org and account IDs are redacted (`lib/agent/redact.ts`) from errors, traces and terminal output.
- The agent never submits forms, never logs in and never creates accounts. Probes only use GETs with a dummy client id.
- Free-tier models only (Groq). Wait times that no official page states stay `null`. Quotes are never edited to make them pass.
- Commits use the exact messages the user gives, authored by "Meet", with no co-author lines. Push after each commit.
- Generated guides from live runs go to the scratchpad and are not committed. Only `data/guides/*.json`, the library (AI-assisted check), is committed.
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
- `data/guides/*.json`: six library guides, AI-assisted check (GitHub, Gmail, LinkedIn, Outlook, Notion, Slack).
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
pnpm sample --dir <scratch>  # regenerate the verification sample elsewhere (never over the filled-in CSV)
pnpm report                  # docs/VERIFICATION.md from the CSV + library guides + stored runs (no network); --csv/--out to override
```

On Windows Git Bash, run the binaries directly: `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/vitest run`, `./node_modules/.bin/tsx scripts/generate.ts …`.

## Environment variables (names only; see `.env.example`)

`GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_RESOLVE_MODEL`, `GROQ_EXTRACT_FALLBACK_MODEL` (default `openai/gpt-oss-20b`, `none` = off), `GROQ_EXTRACT_ALT_MODEL` (opt-in, unset by default), `GROQ_TPM_LIMIT`, `FIRECRAWL_API_KEY`, `LLM_PROVIDER`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `DATABASE_URL`, `RUN_BUDGET_MS`, `TRUSTED_PROXY_HOPS` (per-IP limit; Railway: 1).

The current setup uses Groq (free tier) and Firecrawl, with SQLite at `data/runs.db`, which is gitignored.

## Tests

273 tests in 15 files (`tests/`), all passing, all offline (see the latest commit). Typecheck is clean. `tests/report.test.ts` covers the report (wording rule, counts, Wilson CI, re-check group, loud failures) and /ops (metrics, no queries/IPs/org IDs). `tests/quota.test.ts` covers the busy check, Firecrawl spacing and guide versions; `tests/scripts.test.ts` checks that no package script is a pre/post hook of another, the warm planning, and the default extraction models (no qwen).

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

## P4: done

- **Sample** (`scripts/sample.ts`, seed `20261205`): 30 claims in `docs/verification-sample.csv` (V01–V24 library, V25–V28 Zoho CRM sourced, V29 Calendly probe, V30 Pipedrive probe), agent rows pinned to version 1.
- **Verdicts are an AI-assisted check, not a person's.** An AI tool read each source; its word is in `ai_verdict_raw` (supported / partial), mapped to the CSV's verdicts (supported -> correct, partial -> corrected), its note unchanged in `my_note`, and `checked_by = ai` on every row. Never call these human-verified or hand-checked (a test fails on that wording while no row has `checked_by = me`). When the owner re-checks a row: set `checked_by = me` and the owner's verdict; the report then shows a "My re-check" group with the rows that differ.
- **Report:** `lib/report/verification.ts` (pure builder; fails loudly on empty verdicts, unknown words, mismatches or a changed weak row), `lib/report/doc.ts` (document model -> Markdown and React, CSV parser, Wilson CI, truncating percentages), `lib/report/load.ts`, `scripts/report.ts` -> `docs/VERIFICATION.md`, page `app/report/page.tsx`. Result: 28 of 30 correct (93.3%, Wilson 95% CI 78.6% to 98.1%); V04 and V30 partial. Known weak rows V01, V02, V10, V19, V20 are flagged as possibly lenient.
- **Ops:** `lib/report/ops.ts` + `lib/report/loadOps.ts`, page `app/ops/page.tsx`: runs by status/result, per-model attempts / 429s / latency / tokens, failed sections with causes, fallback use, busy count (`noteBusy` in `quota.ts`, kv `busy_log`, counted from this commit on), Firecrawl searches, stored quota snapshot. No API calls; text goes through `redactIds`; runs are listed by slug, never by raw query.
- Footer links Library, Report, Ops, Status (`app/_components/ui/Footer.tsx`). `/report` reads the CSV and CORRECTIONS at request time (`outputFileTracingIncludes` in `next.config.ts`).
- Both pages read the **local** store (`data/runs.db`). A deployed instance has its own store, so its `/ops` and the report's run sections start empty until runs happen there.

## UI (startup-style redesign, visual only)

- The design system is written up in `docs/DESIGN.md`. The landing hero and the "How it works" section are the reference for every page: Hedvig serif titles, pill chips and buttons, 16/20/24px radii, `SkyBand` page headers, the ink focus card and the full footer.

- Look: warm paper and ink, one signal colour (runway orange `--sys-accent`), mono uppercase eyebrows (`.eyebrow`), a faint grid behind the hero (`.bg-grid`) and dither art. Full-bleed layout with a sticky top bar and a footer (no macOS window frame).
- Design tokens in `app/globals.css` (`--sys-*` raw values, light only whatever the system setting, mapped in `@theme inline`; `--color-*: initial` so only tokens exist). New tokens: `ink`, `on-ink`, `art`. Type: 14 body, 12 caption, 16/22/34 headings, `text-display` for the hero, weights 400/500/600. Fonts: Instrument Sans, JetBrains Mono and Hedvig Letters Serif (landing headlines), all Google Fonts via `next/font`. Landing hero: one generated image `public/hero/hero.webp` (sky, mountains, the Runway screen, hills), covering the section from `sm` up with the headline in its sky; on phones the text sits above it. The product is named "Runway" in the UI.
- Dither art: `app/_components/ui/Dither.tsx`, an 8x8 Bayer ordered dither drawn on a low-res canvas and scaled with hard pixels. Variants: `runway` (unused since the photo hero), `field` (seeded by slug: guide banner, library cards, report/ops headers), `wave` (run screen, animated while the agent works), `orb` (404). Ink colour is the CSS `color`; static under `prefers-reduced-motion`; `aria-hidden`.
- Logo: `app/_components/ui/Logo.tsx` (7x7 pixel runway) and `app/icon.svg`.
- The root wrapper uses `overflow-x: clip`: hidden evidence popovers would otherwise widen the page.
- Components in `app/_components/ui/` (Toolbar, Sidebar, Card/Group/Rows, Badge/GradeBadge, EvidencePill, Segmented, Toggle, Banner, StatTile, Table, Button). Icons: `lucide-react` only. No Radix: the popover and the switch are hand-built (keyboard, Esc, aria).
- `EvidencePill` popover is `position: fixed` so tables don't clip it; it closes on scroll, outside click and Esc. Without JS, CSS hover/focus still opens it.
- Orange text uses deeper shades (`--sys-link`, `--sys-accent-strong`) so it passes WCAG AA; the bright signal orange is for fills, rings, switches and art. Primary buttons are ink on paper.
- `/report` and `/ops` tiles: `lib/report/tiles.ts` (report tiles are read back from the committed report, so they can't disagree with VERIFICATION.md).
- `tests/ui.test.ts` guards: no raw Tailwind palette colours in `app/`, no emoji, no bold weight, lucide-only icons.
- `pnpm lint` (ESLint 9 + `eslint-config-next`).
- Screenshots: `docs/screenshots/` (taken with `/api/generate` replaced in the browser by fixture streams: no live runs). Files over 300 KB are listed in `docs/screenshots/.gitignore`.
- On Windows/OneDrive, `next build` can lose files in `.next` mid-build (missing `BUILD_ID` or chunk); `rm -rf .next` and rebuild.

## P5: done in the repo

- **Deploy:** `.railway/railway.ts` (Railway IaC; `railway.json` is deprecated and new services can't use it). Build `pnpm build`, start `pnpm start` (`$PORT`), health check `/api/health` (`app/api/health/route.ts`: 200 `{ok, db, library}`, 503 without details), 1 replica, Postgres referenced as `DATABASE_URL`, secrets via `preserve()`. Dev dependency `railway` (the official SDK) typechecks the file. Steps and every variable name: `docs/DEPLOY.md`.
- **Rate limit IP:** `clientIp` uses the right-most `X-Forwarded-For` entry, `TRUSTED_PROXY_HOPS` from the right (Railway: 1). The left-most entry is client-controlled; `X-Real-IP` is ignored.
- **/report on a deployed server** renders the committed snapshot `docs/verification-report.json` (written by `pnpm report` with `docs/VERIFICATION.md`; a test checks they match), so it doesn't depend on the deployed store. `/ops` reads the deployed store and starts empty.
- **Secret scan (working tree + all 28 commits, 2026-12-05):** no keys. The only `org_` match is the fake fixture `org_0fake…` (a made-up id) in the redaction tests. `.env` and `data/runs.db` are ignored and never committed; the only `.env*` path in history is `.env.example`.
- `next build` passes; `next start` served `/api/health`, `/report`, `/ops` and `/` with 200 locally.
- **Left for the owner:** create the Railway project, set `GROQ_API_KEY` and `FIRECRAWL_API_KEY`, apply, generate a domain, run the checklist in `docs/SUBMISSION.md` (live URL and repo URL blanks). No video.
