# Deploying OAuth Runway on Railway

The deploy config is `.railway/railway.ts` (Railway Infrastructure as Code). Railway's older `railway.json` ("config as code") is deprecated: new services can't use it, and existing files stop being read on 2027-01-01 ([Railway docs](https://docs.railway.com/infrastructure-as-code)).

## What the config sets

| Setting | Value | Why |
|---|---|---|
| Build | `pnpm build` | `next build` |
| Start | `pnpm start` | `next start` listens on `$PORT`, which Railway sets |
| Health check | `/api/health`, 60 s timeout | 200 `{ok, db, library}` when the app is up and the store answers; 503 with no details otherwise |
| Replicas | 1 | the per-IP rate limit (5 runs per IP per hour) is kept in memory, per instance |
| Node | `>=22` (`engines` in package.json) | |
| Database | Railway Postgres, `DATABASE_URL` referenced from it | see below |
| Client IP | `TRUSTED_PROXY_HOPS=1` | Railway's edge appends the client IP to `X-Forwarded-For`; the app uses that right-most entry, so a client can't pick its own IP by sending the header |

## Postgres or SQLite?

**Use Postgres (the default in the config).** The store supports both, and both create their tables on first start.

- **Railway Postgres** is managed (backups, its own service), and the web service stays stateless, so redeploys can overlap old and new deployments.
- **SQLite on a volume** works (`DATABASE_URL=file:/data/runs.db`, volume mounted at `/data`; the lines are commented in `.railway/railway.ts`). But a volume attaches to one service, and Railway notes "a small amount of downtime when re-deploying a service that has a volume attached, even if there is a healthcheck endpoint" ([Volumes reference](https://docs.railway.com/volumes/reference)). Back it up with `railway volume files download`.

## Steps

1. Push the repo (done: `main`).
2. In the Railway dashboard, create a project, then set the secret variables below on the service **before** applying (the config uses `preserve()` for secrets, which keeps the value set in Railway; no secret is ever in the repo).
3. Locally: `railway login`, `railway link` (choose the project), `railway config plan` (review), `railway config apply`.
   - Or skip the CLI: create a service from the GitHub repo in the dashboard and set the same build command, start command, health check path and variables by hand.
4. Generate a public domain for the service (Settings > Networking).
5. Check: `https://<domain>/api/health` returns `{"ok":true,"db":"postgres","library":6}`.

## Variables (names only, from `.env.example`)

Set in the Railway dashboard. Never commit values.

| Name | Set it? | Notes |
|---|---|---|
| `GROQ_API_KEY` | **required** | secret |
| `FIRECRAWL_API_KEY` | **required** | secret. Without it, discovery finds no pages |
| `DATABASE_URL` | **required** | reference the Postgres service's `DATABASE_URL` (the config does this). SQLite: `file:/data/runs.db` |
| `LLM_PROVIDER` | recommended: `groq` | forces Groq even if an Anthropic key is present |
| `TRUSTED_PROXY_HOPS` | recommended: `1` | Railway's edge is one proxy |
| `GROQ_MODEL` | optional | default `openai/gpt-oss-120b` |
| `GROQ_RESOLVE_MODEL` | optional | default `openai/gpt-oss-20b` |
| `GROQ_EXTRACT_FALLBACK_MODEL` | optional | default `openai/gpt-oss-20b`; `none` turns the fallback off |
| `GROQ_EXTRACT_ALT_MODEL` | leave unset | opt-in second model; qwen failed in live runs (CORRECTIONS 17) |
| `GROQ_TPM_LIMIT` | optional | default 8000 (free tier) |
| `RUN_BUDGET_MS` | optional | default 240000 on Groq |
| `ANTHROPIC_API_KEY` | leave unset | setting it switches the provider to Anthropic (paid) unless `LLM_PROVIDER=groq` |
| `ANTHROPIC_MODEL` | leave unset | only with Anthropic |

## After the first deploy

- The six library guides work immediately (they're in the repo).
- `/report` renders the committed report snapshot (`docs/verification-report.json`, the same content as `docs/VERIFICATION.md`), so it doesn't depend on the deployed store.
- `/ops` reads the deployed store: it starts empty and fills as runs happen there. Agent guides generated locally live in the local `data/runs.db` and are not deployed.
- To pre-generate guides into the deployed store, run `pnpm warm` locally with `DATABASE_URL` set to the Postgres **public** URL from Railway (only when the free-tier quota is fresh).
