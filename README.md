# OAuth Runway

Look up an app (Slack, Gmail, Zoho CRM, …) and see how long it takes before an AI agent's users can connect it over OAuth, what blocks them, and what the agent already checked. Each guide gives two clocks, **time to first connection** (you, in test mode) and **time to production** (any user), plus an A–E grade, the setup steps, scopes, limits, gotchas and blockers. Every claim carries its evidence.

![Home: search an app, library with grades and both clocks](docs/screenshots/home-light-1280.png)

<p>
  <img src="docs/screenshots/gmail-popover-light-1280.png" alt="Gmail guide: an evidence popover with the quote, its source and the verify status" width="49%">
  <img src="docs/screenshots/progress-dark-1280.png" alt="Live run in dark mode: each step with a spinner, check or warning and its time" width="49%">
</p>

More screens, in light and dark at 1280 and 375 px wide: [docs/screenshots](docs/screenshots).

## The problem: OAuth app review

Registering an OAuth app takes minutes. Letting *any* user connect it often doesn't. Many providers put a review gate between the two, and their docs rarely say how long it takes:

- **Google:** `gmail.send` is a *sensitive* scope (verification, estimated "10 Business days"). `gmail.readonly` is *restricted*: verification plus a CASA security assessment, estimated "6 weeks". So read-only is the harder one.
- **Slack:** the Marketplace is "the only appropriate channel for commercially distributing apps", and non-Marketplace apps get 1 request per minute on `conversations.history`. Functional review takes "up to 10 weeks for new submissions".
- **Notion:** a public connection can be used without listing it. The security review only applies to the optional Marketplace listing.

These quotes are from the providers' own pages (sources in [docs/CORRECTIONS.md](docs/CORRECTIONS.md)). An agent builder planning a launch needs this per app, with sources, before writing code. Composio's managed OAuth apps can skip the gate where they exist, and each guide says whether one does.

## How it works

```
resolve -> discover -> probe -> extract (5 sections) -> support check -> verify -> grade -> save
```

1. **Resolve** (`openai/gpt-oss-20b`): what the app is, and its official domains. Fake apps stop here.
2. **Discover** (code, not an LLM loop): 6 Firecrawl searches, official domains only, up to 8 pages, with verbatim passages split into numbered sentences.
3. **Probe**: the agent fetches the OAuth discovery document and calls the authorize endpoint with a dummy client id. It never signs in, submits forms or creates accounts.
4. **Extract** (`openai/gpt-oss-120b`, falling back to `openai/gpt-oss-20b` when rate limited): five small strict-JSON calls. The model **selects sentence ids**; it never writes quotes.
5. **Support check**: a second model checks that each quote backs its claim. **Verify**: every quote is fetched again and must be found on the page.
6. **Grade**: deterministic code turns fields into A–E. The model never writes the grade.

The UI streams these steps live (`/run`), and guides are saved with versions (`/guides/<slug>`, `?v=N`). Each guide exports as Markdown, a checklist or JSON for agents.

## Evidence model

Every claim is `{value, evidence}`, and the evidence is one of three kinds:

| Kind | Meaning |
|---|---|
| **Tested** | The agent observed it itself: discovery document, authorize-endpoint response, developer console GET. Never written by a model. |
| **Sourced** | An exact quote, selected by sentence id from an official page fetched in this run. It passed the support check and was found again by the verifier (`verified: true`). |
| **Uncertain** | Everything else, with a note saying why (not cited, quote didn't support the claim, quote not found on re-fetch, section failed). |

What follows from this:
- The **review gate must be cited**. If it isn't, the guide says "Not graded", or gives a range such as "A–C · review requirement unknown". It lists what's unknown and which page would confirm it, with an email to the provider.
- Lists (scopes, gotchas, requirements, blockers) are **sourced-only**: anything without a fetched source is dropped.
- A claim the support check rejected never feeds the grade or its reason.
- **Effort hours are our estimates**, shown as "Our estimate". Confidence scores exclude them.
- **Wait times that no official page states stay null.** Nothing is guessed.

## Key decisions

- **Code decides, models select.** Discovery, page picking, quote building, grading and the provider email are code. Models fill small schemas and cite sentence ids. An unknown id makes the claim uncertain.
- **Free-tier only.** The agent uses Groq (`openai/gpt-oss-120b` / `openai/gpt-oss-20b`) and Firecrawl's free plans. Everything is paced from the providers' own rate-limit headers.
- **Quota-aware runs.** Before a run starts, the server checks the stored quota. If the run couldn't finish, nothing runs or gets saved, and the user sees "Free-tier quota reached. Try again in ~N min" with links to existing guides.
- **A fallback model, not a second rotation.** `qwen/qwen3.8-27b` was removed from the default: its free tier allows 1,000 output tokens per minute and the scopes section asks for about 1,200, and it returned malformed JSON. A rate-limited section is re-run on `openai/gpt-oss-20b` instead.
- **The sources changed the plan.** 17 documented corrections, e.g. Slack is D (not "medium"), Gmail read-only is harder than send, and GitHub's "no review" can't be sourced. See [docs/CORRECTIONS.md](docs/CORRECTIONS.md).

## Verification

Full results: [docs/VERIFICATION.md](docs/VERIFICATION.md) (also at `/report`). Regenerate it with `pnpm report`.

- **AI-assisted check of 30 sampled claims** (24 from library guides, 6 from agent guides; seed 20261205). The verdicts come from an AI tool reading each source. **A person has not verified them.**
  - Correct: 28 of 30 (93.3%; Wilson 95% CI 78.6% to 98.1%). Library 23 of 24, agent 5 of 6.
  - Two rows are partial: V04 (the Composio callback URL is not on the cited page) and V30 (the Pipedrive "console" URL returns 200 but shows a "page doesn't exist" message).
  - Five rows are flagged as possibly too lenient. V02 and V20 claim "no wait" from a redirect-URI quote, and V01, V10 and V19 are absence claims that no quote can prove.
- **Automated checks** (code):
  - All 161 sourced quotes in the six library guides were found again on a fresh fetch.
  - Across 39 stored agent runs, the support check downgraded 47 of 234 claims, and the verifier found 254 of 265 quotes again and downgraded 11.

## Limitations and free-tier constraints

- **Groq free tier:** 8K tokens per minute and 200K tokens per day per model. A run takes 60–130 s, mostly pacing, within a 240 s budget. A day's quota covers a limited number of runs. After that, the app answers "busy".
- **Firecrawl free plan:** 10 searches per minute, so searches are spaced 6.5 s apart (6 per run). A search that hits 429 is skipped and logged.
- **Partial guides:** sections that hit rate limits are marked uncertain, and the guide says which sections failed. Several stored agent guides are partial for this reason.
- **Absence claims** (no paid tier, no wait, no assessment) can't be proven by a quote.
- **Approval waits** are only what providers state. No real approval was timed.
- **Listing vs private:** where the docs describe review only for marketplace listings, review for unlisted apps stays unconfirmed.
- **Resolve is not deterministic**, so the pages found can vary between runs.
- **The per-IP rate limit** (5 runs per IP per hour) is in memory, per instance, so the deployment runs one replica.
- **Probes:** some providers send unknown clients to sign-in first, so the probe can't tell whether a client id is valid there.

## Run locally

```bash
pnpm install
cp .env.example .env          # add GROQ_API_KEY and FIRECRAWL_API_KEY; .env is gitignored
pnpm dev                      # http://localhost:3000 (home, /run, /guides/<slug>, /report, /ops)
pnpm test                     # 273 tests, all offline (mocked models and fetches)
pnpm typecheck
pnpm lint
pnpm generate "Asana" --no-cache   # one live run from the terminal (checks the quota first)
pnpm warm                     # pre-generate a list of apps, one at a time (skips apps with a done guide)
pnpm check-quotes             # re-fetch every quote in the library guides
pnpm report                   # docs/VERIFICATION.md + /report snapshot from the sample CSV and stored runs
```

Requires Node 22+ and pnpm. SQLite is the default local store (`data/runs.db`, gitignored); set `DATABASE_URL` to a Postgres URL to use Postgres.

## Deploy

Railway: see [docs/DEPLOY.md](docs/DEPLOY.md) (config in `.railway/railway.ts`, health check `/api/health`, Postgres recommended, variable names).

## Layout

- `lib/agent/`: the pipeline (`pipeline.ts`), discovery, probes, extraction schemas (`draft.ts`), support check, verifier, Groq client and pacing, quota, store (SQLite or Postgres via Drizzle), SSRF-guarded fetch (`net.ts`).
- `lib/grade.ts`: deterministic grade, clocks, confidence and range. `lib/schema.ts`: the guide schema and evidence rules.
- `lib/report/`: the verification report and `/ops` (shared document model, CSV parser, Wilson interval).
- `data/guides/`: six library guides, written from the providers' docs. Every quote is re-checked by `pnpm check-quotes`.
- `app/`: home, live run, guide pages, exports, `/report`, `/ops`, `/api/generate` (SSE), `/api/health`.
- `app/_components/ui/`: the design system (paper and ink with a runway-orange signal colour, Instrument Sans type, light and dark): Toolbar, Footer, Logo, Dither (8x8 Bayer dither art), Sidebar, Card, Badge, EvidencePill, Segmented, Toggle, Banner, StatTile, Table, Button. Colours, type scale and shadows are CSS variables in `app/globals.css` (`@theme`); only those tokens exist as Tailwind colours.
- `docs/`: [HANDOFF](docs/HANDOFF.md), [CORRECTIONS](docs/CORRECTIONS.md), [VERIFICATION](docs/VERIFICATION.md), [DEPLOY](docs/DEPLOY.md), [SUBMISSION](docs/SUBMISSION.md), and the verification sample.
