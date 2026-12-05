# Verification report

> The verdicts below are an AI-assisted check: an AI tool compared each sampled claim with its source. They are not verified by a person. No one has independently re-checked them.

Generated 2026-12-05 from docs/verification-sample.csv (30 rows), the 6 library guides in data/guides and 39 stored run traces. Percentages are truncated to one decimal, never rounded up.

Verdict mapping. The AI tool answered with its own words; they are kept unchanged in the column ai_verdict_raw and mapped to the CSV's verdicts:

| AI tool's word | CSV verdict | CSV definition |
|---|---|---|
| supported | correct | the page says it and the claim follows from it |
| partial | corrected | wrong or overstated (the note says what's right) |

"partial" maps to "corrected" because each partial row says the claim goes beyond what its source shows (overstated). The tool's notes are kept unchanged: they say what the source doesn't support rather than giving a corrected claim. No row was mapped to "unverifiable".

## AI-assisted check (not verified by a person)

|  | Rows | correct | corrected | unverifiable |
|---|---|---|---|---|
| Library | 24 | 23 | 1 | 0 |
| Agent | 6 | 5 | 1 | 0 |
| All | 30 | 28 | 2 | 0 |

- Correct, all rows: 28 of 30 (93.3%); Wilson 95% CI 78.6% to 98.1%.
- Correct, library rows: 23 of 24 (95.8%); Wilson 95% CI 79.7% to 99.2%.
- Correct, agent rows: 5 of 6 (83.3%); Wilson 95% CI 43.6% to 96.9%.

> These rates measure agreement between the claims and an AI tool's reading of the sources, not a person's. With 30 rows the interval is wide.

## Rows the AI-assisted check did not mark correct

| ID | App | Field | Claim | AI verdict | Note (verbatim) |
|---|---|---|---|---|---|
| V04 | GitHub | setup_step | Set the Authorization callback URL to Composio's callback (https://backend.composio.dev/api/v3/toolkits/auth/callback). | partial -> corrected | Generic quote about typing the callback URL is present; specific Composio URL is not in the quote/page. |
| V30 | Pipedrive | probe | Developer console loads: https://developers.pipedrive.com/docs/authentication: HTTP 200; sign-in required: no; asks for business details: no | partial -> corrected | HTTP 200 confirmed, no sign-in required, but the page content is a "page doesn't exist" message rather than a functional developer console. |

## Known weak rows

| ID | App | Claim | Quote | AI verdict | Why it is weak |
|---|---|---|---|---|---|
| V02 | GitHub | Wait: no wait | For OAuth toolkits, the dashboard shows the redirect URI to add in the provider's developer portal. | supported | claims "no wait", but its quote is a redirect-URI sentence |
| V20 | Notion | Wait: no wait | For OAuth toolkits, the dashboard shows the redirect URI to add in the provider's developer portal. | supported | claims "no wait", but its quote is a redirect-URI sentence |
| V01 | GitHub | Paid tier required: no | You can create and register an OAuth app under your personal account or under any organization you have administrative access to. | supported | absence claim (no paid tier): a quote can't prove that something isn't required |
| V10 | LinkedIn | Wait: no wait | LinkedIn products can be enabled after creating a new application. | supported | absence claim (no wait): a quote can't prove that there is no wait |
| V19 | Notion | Security assessment: no | You can create and use a public connection without listing it. | supported | absence claim (no assessment): a quote can't prove that no assessment is required |

> The AI verdicts for these rows may be too lenient. The project owner has not independently re-checked them.

## Automated checks (code, separate from the AI-assisted check)

Library guides: every claim by evidence kind. "Quote re-found" means the quote was found again on a fresh fetch of its page (pnpm check-quotes).

| Guide | Claims | Tested | Sourced | Sourced, quote re-found | Uncertain | Our estimates |
|---|---|---|---|---|---|---|
| GitHub | 31 | 0 | 20 | 20 | 8 | 3 |
| Gmail (Google) | 52 | 0 | 43 | 43 | 2 | 7 |
| LinkedIn | 34 | 0 | 25 | 25 | 6 | 3 |
| Microsoft Outlook (Graph) | 35 | 0 | 26 | 26 | 5 | 4 |
| Notion | 29 | 0 | 22 | 22 | 4 | 3 |
| Slack | 34 | 0 | 25 | 25 | 4 | 5 |
| All library guides | 215 | 0 | 161 | 161 | 29 | 25 |

Agent runs: 39 stored run traces (including the unplanned runs of 2026-12-05, see CORRECTIONS 17).

| Check | Result |
|---|---|
| Support check (does the quote back the claim?) | 25 runs: 234 claims checked, 47 downgraded to uncertain, 2 left unchecked (a batch failed) |
| Verifier (quote re-found on a fresh fetch) | 31 runs: 265 sourced claims, 254 found, 11 downgraded, 0 not re-fetched in time |
| List items dropped as unsourced | 3 |

## Agent vs library

GitHub: agent guide version 1, generated 2026-12-05 by openai/gpt-oss-120b + qwen/qwen3.8-27b; partial; sections failed: scopes.

| Field | Library | Agent | Result |
|---|---|---|---|
| Review required for production | false (uncertain) | false (uncertain) | agent-unknown |
| Review kind | none (uncertain) | none (uncertain) | agent-unknown |
| Composio-managed OAuth | true (sourced, quote re-found) | true (sourced, quote re-found) | agree |
| PKCE | supported (sourced, quote re-found) | not stated (not stated) | agent-unknown |
| Test-mode user cap | not stated (uncertain) | not stated (uncertain) | agent-unknown |

- scopes failed: the model's output-tokens-per-minute limit (request larger than the limit). Recorded reason: model rate limit (model rate limit: qwen/qwen3.8-27b 429 twice: {"error":{"message":"Request too large for model `qwen/qwen3.8-27b` in organization `org_[redacted]` service tier `on_demand` on output tokens per minute (OTPM): Limit 1000, Re…

Slack: agent guide version 1, generated 2026-12-05 by openai/gpt-oss-120b + qwen/qwen3.8-27b; partial; sections failed: review_gate, review_details, limits.

| Field | Library | Agent | Result |
|---|---|---|---|
| Review required for production | true (sourced, quote re-found) | false (uncertain) | agent-unknown |
| Review kind | app_review (sourced, quote re-found) | none (uncertain) | agent-unknown |
| Composio-managed OAuth | true (sourced, quote re-found) | true (sourced, quote re-found) | agree |
| PKCE | not stated (not stated) | not advertised in the discovery document (tested) | library: not stated |
| Test-mode user cap | not stated (uncertain) | not stated (uncertain) | agent-unknown |

- review_gate failed: a 429 whose retry-after was longer than the remaining run budget. Recorded reason: model rate limit (model rate limit: openai/gpt-oss-120b 429, retry-after 1021 s is past the run budget)
- review_details failed: a 429 whose retry-after was longer than the remaining run budget. Recorded reason: model rate limit (model rate limit: openai/gpt-oss-120b 429, retry-after 1004 s is past the run budget)
- limits failed: a 429 whose retry-after was longer than the remaining run budget. Recorded reason: model rate limit (model rate limit: openai/gpt-oss-120b 429, retry-after 695 s is past the run budget)

> The agent guides are shown as stored, not re-run. Fields in a failed section are uncertain, so they count as agent-unknown, not as disagreements. These runs predate the extraction fallback (CORRECTIONS 17).

## Method

- Sample: 30 claims drawn by scripts/sample.ts with seed 20261205 from 9 apps: 24 from the library guides and 6 from agent guides. Only tested or sourced claims; fields spread across the sample.
- Agent rows are pinned to version 1 of each agent guide, so later runs don't change the sample.
- Each row lists the claim, its source URL and the quote. Verdicts come from an AI tool reading the sources; its word is kept in ai_verdict_raw and its note unchanged in the note column. checked_by is "ai" on every such row.
- No independent check by a person yet. Rows re-checked later by the project owner get checked_by = me and appear in their own group.
- Small sample (30 rows): treat the rates as rough.

## Limitations

- Free-tier quota: live runs were limited by Groq and Firecrawl free tiers; several stored agent guides are partial because sections hit rate limits.
- qwen/qwen3.8-27b was removed from the default rotation: its output-tokens-per-minute limit (1,000) is below what the scopes section requests (about 1,200), and it returned malformed JSON.
- Absence claims (no paid tier, no wait, no assessment) can't be proven by a quote; a quote can only show what a page says, not what it leaves out.
- Approval wait times are only what providers state; no real approval was timed.
- Where the docs describe review only for a marketplace listing, review for private or unlisted apps stays unconfirmed (review.applies_to = listing).
- The verdicts are from an AI tool and may be lenient (see Known weak rows).

## Corrections

[docs/CORRECTIONS.md (17 entries)](https://github.com/meet987654/OAuth-Runway/blob/main/docs/CORRECTIONS.md)

- 1. Notion: "a public integration needs extra details" is not supported
- 2. Slack: not "medium". Grade D, driven by the stated review wait
- 3. The rubric's "C = days" doesn't hold
- 4. Gmail: read-only is harder than send
- 5. Microsoft: publisher verification is optional, so B rather than "medium"
- 6. GitHub: "no review" can't be sourced
- 7. Composio's managed-auth directory can't be checked with a plain fetch
- 8. My own count was wrong
- 9. Model provider: Groq instead of Anthropic for the live runs (PRD deviation)
- 10. Free-tier redesign: discovery in code, extraction in four sections (P2c)
- 11. The review section failed on every live run: nested schema, estimated pacing
- 12. Selected quotes, sourced-only lists, JS fallback
- 13. Cited review gate, support check, clean passages, docs hosts
- 14. Grade range for unknown review, review-policy discovery
- 15. Range needs sourced setup; rejected claims never graded; listing-only gate
- 16. Quota-aware runs, persistent guides
- 17. Quota burned by a script name and an unsuitable second model
