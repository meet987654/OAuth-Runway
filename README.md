# OAuth Runway

Look up an app and see how long until an agent's users can connect it, what blocks them, and what the agent already checked. Every claim is **tested** (an OAuth probe), **sourced** (URL + verbatim quote, re-checked) or **uncertain**. The A–E grade is computed from fields, never written by the model.

## Run

```bash
pnpm install
cp .env.example .env        # fill in keys; .env is gitignored
pnpm test                   # mocked LLM + mocked fetch, no network
pnpm typecheck
pnpm check-quotes           # re-fetch every quote in data/guides
pnpm generate "Pipedrive"   # live agent run from the terminal
pnpm dev                    # POST /api/generate {query} -> SSE
```

Warm the store when the free-tier quota is fresh (one app at a time, with pauses; waits or stops when the quota is busy). Apps that already have a done guide (library, or stored and not partial) are skipped unless `--force`:

```bash
pnpm warm                              # Calendly, HubSpot, Asana, Pipedrive, Zoho CRM, Netflix
pnpm warm --only "Asana,Trello" --pause 120 --max-wait 20
pnpm warm --only "Calendly" --force    # re-run even though a done guide exists
```

(It was called `pregenerate`; pnpm runs a script with that name as a pre-hook of `generate`, so `pnpm generate "X"` ran the whole list first.)

## Verification and ops

- **`/report`** and `docs/VERIFICATION.md` (`pnpm report`, no network calls): an **AI-assisted check** of 30 sampled claims (`docs/verification-sample.csv`). The verdicts came from an AI tool, not from a person, and nothing calls them more than that. The report shows the counts with a Wilson 95% interval, every row not marked correct, the rows whose verdicts may be too lenient, the automated checks (support check, quotes re-found on a fresh fetch), and the agent-vs-library comparison for GitHub and Slack. Rows re-checked later by the project owner get `checked_by = me` and appear in their own group.
- **`/ops`**: the agent's own metrics from stored run traces: runs by status and result, per-model HTTP attempts / 429s / latency / tokens, failed sections and their recorded causes, fallback-model use, quota "busy" answers, Firecrawl searches. No IPs, keys, raw queries or org IDs.

## Layout

- `lib/schema.ts`: guide schema and evidence rules.
- `lib/grade.ts`: deterministic grader.
- `lib/text.ts`: quote normaliser shared by check-quotes and the verifier.
- `data/guides/`: six library guides, written from the providers' docs; every quote is re-checked by `pnpm check-quotes`.
- `lib/agent/`: live pipeline: resolve, discover, probe, extract, verify, grade, save.
  - `net.ts`: safe fetch. http/https only. Refuses private, loopback, link-local and metadata IPs, checked at DNS time and again at connect time. At most 5 redirects, each re-checked. 2 MB and 10 s limits. No cookies or credentials.
  - `tools.ts`: search (Firecrawl), `fetch_page`, `probe_oauth`, `check_console`, and the budget.
  - `draft.ts`: the code that enforces the evidence rules on the model's draft.
  - `verify.ts`: re-fetches every quote.
  - `store.ts`: Postgres via Drizzle, or SQLite.

## Free-tier design

The live runs use Groq's free tier, which allows 8,000 tokens per minute per model. The pipeline is built to fit that limit (see docs/CORRECTIONS.md, entry 10).

- **Discovery is code, not an LLM tool loop.** It runs four fixed searches: `<app> OAuth app register`, `<app> OAuth scopes`, `<app> app review OR verification OR marketplace` and `<app> API rate limits`. Only results on the provider's official domains are kept, plus docs.composio.dev. The official domains come from the resolve step. At most 6 pages are fetched. The code keeps only the verbatim lines around OAuth terms, up to about 1,500 tokens per page. Because the quotes are copied straight from the page text, the verifier can find them again.
- **Extraction is five small calls:** setup, scopes, review_gate (is review required, and what kind), review_details (security assessment, paid tier, test-mode cap, production stages and waits), and limits/gotchas. Each schema is under ~600 tokens and each request under ~4K. The model fills flat fields per claim (`value, evidence_kind, source_url, quote, note`) and code builds the claims. Every property is required, no extra properties are allowed, and unknown values are `null`. A section that still fails after one retry keeps its place, with its claims marked uncertain ("extraction failed: <reason>"). The rest are kept and the guide is partial. If the review gate is unknown, the guide shows **"Not graded: review requirements unknown"** instead of a grade, so a grade is never computed from placeholders.
- **Quotes are selected, never written.** Every sentence in the passages is numbered `[P{n}.S{m}]`, and each is an exact substring of the fetched page. The model returns `cite_ids` instead of quote text. Code builds the quote by taking the cited sentences verbatim (one contiguous run from one passage) and sets `source_url` from that passage's page. An unknown ID is rejected and the claim becomes uncertain. The verifier still re-fetches every source and checks every quote.
- **The review gate must be cited.** `required_for_production` and `kind` count only with a `cite_id` from a fetched page, and only after both the support check and the verifier pass them. Otherwise the guide shows "Not graded: review requirements unknown" instead of a grade. It lists what's unknown and which page would confirm it (the provider's app review or marketplace publishing policy), and includes a `provider_email_draft` that asks exactly those questions.
- **Grade range when review is unknown.** If the gate isn't cited but setup is known, the guide shows a range such as "A–C · review requirement unknown" instead of only "Not graded". The low end assumes review isn't required. The high end assumes it is, using the hardest review kind a cited sentence supports, or `app_review` if none does. Everything else is graded as usual, and the result is deterministic. A single grade appears only when the gate is cited.
- **Support check.** After cite resolution and before the verifier, (claim, quote) pairs are sent in batches of 8 to `openai/gpt-oss-20b` with strict JSON `{id, supports, reason}`. When `supports=false`, the claim becomes uncertain ("quote doesn't support the claim: <reason>"). A batch that fails stays unchecked and is never counted as supported. The trace records checked, downgraded and unchecked counts.
- **Clean passages.** Before sentences are numbered, markdown images are removed, links are replaced by their text, bare URLs with query strings (signed URLs, tracking links) are dropped, and whitespace is collapsed. The verifier matches against the same cleaned text.
- **Lists are sourced-only.** A scope, gotcha, requirement or blocker without a `source_url` fetched in this run is dropped. A list left empty shows one uncertain claim: "No sourced information found for this section".
- **JS-rendered pages.** If an official page gives no passages over a plain fetch, it is re-fetched once through Firecrawl scrape, which renders JavaScript, and that text is used. The verifier re-checks that URL through the same fetcher. Two more discovery queries, `<app> developer API` and `<app> public API discontinued OR deprecated`, let "no public OAuth" be sourced.
- **Shared hosting.** Resolve also returns the provider's exact docs hostnames (e.g. `pipedrive.readme.io`) and its marketplace, partner or app-directory hostnames (e.g. `marketplace.zoho.com`), and those count as official. On readme.io, gitbook.io, notion.site, github.io, zendesk.com, intercom.help, helpscoutdocs.com, webflow.io and vercel.app, only the exact hostname from resolve counts as official (`pipedrive.readme.io`), never the whole domain.
- **Per-call timing.** The trace's `llm_calls` records every model HTTP attempt: our own wait (pacing or retry-after), request (send to headers), response (headers to body), and Groq's reported queue time and total time.
- **One model per step, with a fallback.** Resolve uses `openai/gpt-oss-20b` and extraction uses `openai/gpt-oss-120b`. Groq sets limits per model (each: 30 RPM, 1K RPD, 8K TPM, 200K TPD). When an extraction call is rate limited (a 429 whose retry-after is past the run budget, or a second 429), that section is re-run on `openai/gpt-oss-20b`; it's marked uncertain only if both models are rate limited. The trace's `section_models` records which model filled each section. `GROQ_EXTRACT_FALLBACK_MODEL=none` turns the fallback off. `qwen/qwen3.8-27b` is opt-in only (`GROQ_EXTRACT_ALT_MODEL=qwen/qwen3.8-27b` alternates sections with it): its free tier allows 1,000 output tokens per minute, the scopes section asks for about 1,200, and it returned malformed JSON in live runs.
- **Quota-aware runs.** Before a run starts, the server checks the stored quota: Groq `x-ratelimit-*` headers from the last calls, a daily-limit 429 (retry-after over a minute), Groq daily tokens estimated from our own run traces (Groq sends no daily-token header), a Firecrawl 429, and Firecrawl's remaining credits (`/v2/team/credit-usage`). If a run couldn't finish, it doesn't start: the user sees "Free-tier quota reached. Try again in ~N min" and links to existing guides. Nothing is run or saved.
- **Firecrawl pacing.** At most 6 searches per run (1 resolve + 5 discovery queries; resolve's hits are reused when picking pages), spaced 6.5 s apart process-wide, because the free plan allows 10 /search and 10 /scrape requests per minute. A 429 skips that query and is logged.
- **Guides persist.** Generated guides are kept (the 24 h window only decides whether a lookup reuses a guide instead of running). Each run, including "Re-check", saves a new version; the guide page links earlier versions (`?v=N`). The home page lists "Generated by the agent" next to the library.
- **Pacing from real numbers.** The client reads Groq's `x-ratelimit-remaining-tokens` and `x-ratelimit-reset-tokens` headers after every response. It sizes the next call from real usage plus a 15% margin, and waits only when that call won't fit. `reasoning_effort` is `low`, and output tokens are capped per call. On a 429 it waits for `retry-after` once. If the retry also fails, the section is marked uncertain ("model rate limit"). On `output_parse_failed`, it retries once with a shorter prompt. Nothing loops, and every wait is streamed to the UI as a step event.
- **240 s budget** per run on the free tier, because pacing needs the time. It is 90 s with Anthropic, and `RUN_BUDGET_MS` overrides either.

## Budgets

- **Time:** 90 s per run (240 s on Groq's free tier).
- **Page fetches:** at most 12, counting docs pages (up to 6 from search), JS re-fetches, the console check and the Composio toolkit page.
- **Searches:** at most 6 (1 for resolve, 5 fixed discovery queries with the review-gate queries early), spaced for Firecrawl's free tier. Up to 8 docs pages; 14 page fetches in all.
- **Probe requests:** capped separately at 8.
- **Verifier:** its re-fetches only revisit pages already read in the run, so they aren't counted again.
- **Over budget:** the guide is saved with `partial: true`.

## Limitations

- **Rate limit is in memory, per server instance.** The limit is 5 runs per IP per hour. It resets on restart, and serverless instances don't share it. Production would need a shared store such as Redis or a database table.
- **The OAuth probe can't tell whether a client_id is valid when the provider sends unknown clients to sign-in first.** Pipedrive and Zoho both do this, so the probe records the redirect rather than an error.
- **The client IP comes from `x-forwarded-for`.** That header is only trustworthy behind a proxy that sets it.
- **Effort hours are the agent's estimates** (`estimate: true`). Confidence scores exclude them.
- **Grade E (no public third-party OAuth) needs a fetched page as evidence.** If the model can't cite one, the guide is saved as partial and flagged "NOT BACKED".
