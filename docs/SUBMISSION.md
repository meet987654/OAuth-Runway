# Submission checklist

- Live URL: ______________________________
- Repo URL: ______________________________

No video.

## Deploy (docs/DEPLOY.md)

- [ ] Railway project created; `GROQ_API_KEY` and `FIRECRAWL_API_KEY` set in the dashboard (names only in the repo).
- [ ] Postgres added; `DATABASE_URL` references it. `LLM_PROVIDER=groq`, `TRUSTED_PROXY_HOPS=1`.
- [ ] `railway config plan` reviewed, then `railway config apply` (or the same settings by hand in the dashboard).
- [ ] Public domain generated.
- [ ] `<live URL>/api/health` returns `{"ok":true,"db":"postgres","library":6}`.

## Smoke test on the live URL

- [ ] Home lists the six library guides with grades and both clocks.
- [ ] A library guide opens (e.g. `/guides/slack`): chips show the quote and source on hover; Markdown and JSON exports download.
- [ ] Gmail scope picker: read-only grades D, send grades C.
- [ ] One live lookup (e.g. "Asana") streams its steps and ends in a guide, or, if the free-tier quota is used up, in the "Free-tier quota reached. Try again in ~N min" state with links to existing guides.
- [ ] An unknown app (e.g. "Flurbix") ends in "Couldn't identify this app".
- [ ] `/report` shows the AI-assisted check (28 of 30 correct), labelled as not verified by a person.
- [ ] `/ops` loads (empty run tables on a fresh deploy are expected).
- [ ] Toolbar links (Library, Report, Ops) and the toolbar search work; light and dark mode both look right; a phone-width window (375 px) has no sideways scroll.

## Repo

- [ ] `pnpm test` passes (all offline) and `pnpm typecheck` is clean.
- [ ] Secret scan of the working tree and full history: no keys (last run: clean; only the fake test fixture `org_0fake…` (a made-up id)).
- [ ] `.env` is not committed; `.env.example` lists every variable name with no values.
- [ ] README: what it does, the review problem, decisions, evidence model, verification (AI-assisted check), limitations, local run.
- [ ] docs: VERIFICATION.md, CORRECTIONS.md, DEPLOY.md, HANDOFF.md.
- [ ] Commits authored by Meet, no co-author lines.
