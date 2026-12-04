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

## Layout

- `lib/schema.ts`: guide schema and evidence rules.
- `lib/grade.ts`: deterministic grader.
- `lib/text.ts`: quote normaliser shared by check-quotes and the verifier.
- `data/guides/`: six hand-checked guides.
- `lib/agent/`: live pipeline: resolve, discover, probe, extract, verify, grade, save.
  - `net.ts`: safe fetch. http/https only. Refuses private, loopback, link-local and metadata IPs, checked at DNS time and again at connect time. At most 5 redirects, each re-checked. 2 MB and 10 s limits. No cookies or credentials.
  - `tools.ts`: search (Firecrawl), `fetch_page`, `probe_oauth`, `check_console`, and the budget.
  - `draft.ts`: the code that enforces the evidence rules on the model's draft.
  - `verify.ts`: re-fetches every quote.
  - `store.ts`: Postgres via Drizzle, or SQLite.

## Budgets

- **Time:** 90 s per run.
- **Page fetches:** at most 12, counting docs pages, the console check and the Composio toolkit page.
- **Probe requests:** capped separately at 8.
- **Verifier:** its re-fetches only revisit pages already read in the run, so they aren't counted again.
- **Over budget:** the guide is saved with `partial: true`.

## Limitations

- **Rate limit is in memory, per server instance.** The limit is 5 runs per IP per hour. It resets on restart, and serverless instances don't share it. Production would need a shared store such as Redis or a database table.
- **The OAuth probe can't tell whether a client_id is valid when the provider sends unknown clients to sign-in first.** Pipedrive and Zoho both do this, so the probe records the redirect rather than an error.
- **The client IP comes from `x-forwarded-for`.** That header is only trustworthy behind a proxy that sets it.
- **Effort hours are the agent's estimates** (`estimate: true`). Confidence scores exclude them.
- **Grade E (no public third-party OAuth) needs a fetched page as evidence.** If the model can't cite one, the guide is saved as partial and flagged "NOT BACKED".
