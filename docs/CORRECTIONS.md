# Corrections: where the sources changed the plan

The PRD was written before the provider docs were checked. These are the places where the official sources (fetched 2026-12-04) disagreed with it, and what changed as a result. Each correction cites the page that caused it. Quotes are verbatim and checked by `pnpm check-quotes`.

## 1. Notion: "a public integration needs extra details" is not supported

- **Plan said:** Notion is "easy, but a public integration needs extra details."
- **Sources say:** Creating a public connection needs a name, OAuth as the method, redirect URIs, and *Installable in: Any workspace*. Nothing else is required to let any user connect. The security review applies only to the **optional** Marketplace listing.
  - *"You can start authorization as soon as you configure the integration's client credentials and redirect URI; Marketplace submission or review is not required."* ([Authorization](https://developers.notion.com/docs/authorization))
  - *"Public connections must undergo a Notion security review before being listed on the Marketplace . You can create and use a public connection without listing it."* ([Public integrations](https://developers.notion.com/guides/connections-and-tokens/public-integrations/overview))
- **Change:** grade **B** (`kind: optional_listing`, not required for production). The real Notion gotchas are different: installation scope and the development workspace can't be changed after creation.

## 2. Slack: not "medium". Grade D, driven by the stated review wait

- **Plan said:** Slack is medium; distributing differs from listing in the marketplace.
- **Sources say:** Unlisted distribution is self-serve, but two things push commercial apps into Marketplace review, whose stated maximum is weeks:
  - *"The updated terms confirm that the Slack Marketplace is the only appropriate channel for commercially distributing apps built with Slack APIs"* ([changelog, 2025-05-29](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps))
  - Apps that aren't Marketplace-approved get 1 request/minute on `conversations.history` and `conversations.replies` (same page).
  - Preliminary review: *"up to 10 business days to receive feedback"*. Functional review: *"up to 10 weeks for new submissions"* ([review guide](https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide)).
- **Change:** grade **D** via a new grader rule: a required production stage with a stated maximum wait over 28 days grades at least D. Waits are stored as `{ "up_to": N }` because Slack states no minimum. The faster path is Composio's *Standard* managed Slack app, which Slack has approved.

## 3. The rubric's "C = days" doesn't hold

- **Plan said:** C means review with a wait of *days*; D means verification, security assessment, partner programme or paid tier, with a wait of *weeks*.
- **Sources say:** An app review can take weeks (Slack above).
- **Change:** the grade comes from fields, and a long stated wait raises the grade. Grade reasons no longer contain hard-coded "days"/"weeks"; they quote the stated wait ("stated wait up to 10 weeks").

## 4. Gmail: read-only is harder than send

- **Plan said:** read-only and send fall in different classes (the direction wasn't stated; it's easy to assume read-only is the easy one).
- **Sources say:** `gmail.readonly` is **restricted**: verification plus a CASA security assessment when data is stored on or passes through servers, estimated at *"6 weeks"*. `gmail.send` is **sensitive**: verification only, estimated at *"10 Business days"*. ([Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [verification FAQ](https://support.google.com/cloud/answer/13463817))
- **Change:** in the scope picker, read-only grades **D** and send grades **C**. When both are selected, only the restricted stage counts (`supersedes`). How the two reviews combine is **not stated by Google**, so that rule is marked uncertain.

## 5. Microsoft: publisher verification is optional, so B rather than "medium"

- **Plan said:** Microsoft is medium (publisher verification and admin consent).
- **Sources say:** Publisher verification is free and not mandatory. It takes *"minutes"* once you have a verified Cloud Partner Program account. It matters because tenants can restrict user consent to verified publishers. Delegated `Mail.Read`/`Mail.Send` don't need admin consent; only application permissions do.
- **Change:** grade **B**. The scope picker shows admin consent for application permissions. The time to get the Cloud Partner Program account verified is not stated, so it stays null.

## 6. GitHub: "no review" can't be sourced

- **Plan said:** GitHub is easy, with no review.
- **Sources say:** No official page states that OAuth apps need no review; the registration steps simply have none. One targeted search found nothing explicit.
- **Change:** `review.required_for_production` and `review.kind` are **uncertain**, with the note "inferred: no review step exists in the registration docs". Grade **A (unconfirmed)**.

## 7. Composio's managed-auth directory can't be checked with a plain fetch

- **Plan said:** set `managed_oauth` from https://docs.composio.dev/toolkits/managed-auth.
- **Sources say:** That page's list of toolkits is rendered in the browser, so a plain fetch (and our verifier) can't see the names. Each toolkit page carries the badge *"Composio-managed OAuth available"* in its HTML, and only on managed toolkits. Pipedrive, a bring-your-own toolkit, has no badge.
- **Change:** `managed_oauth` cites the toolkit page. Slack's two managed apps are cited from the directory page itself, where that section *is* in the HTML.

## 8. My own count was wrong

- In the P1 review I reported "29 effort estimates". The actual count was 30 `active_hours` values: 25 of them my estimates, and 5 null values a provider didn't state. Only the 25 estimates carry `estimate: true`. Null values are not estimates.

## 9. Model provider: Groq instead of Anthropic for the live runs (PRD deviation)

- **PRD:** P2 uses the Anthropic TypeScript SDK with `ANTHROPIC_API_KEY`.
- **What happened:** only a Groq key was available for the live runs.
- **First model choice was wrong:** `llama-3.3-70b-versatile` is not listed on https://console.groq.com/docs/structured-outputs in either mode. Only `openai/gpt-oss-20b` and `openai/gpt-oss-120b` support `strict: true`.
- **Change:** `lib/agent/groq.ts` implements the same `Llm` interface for Groq. The model is `openai/gpt-oss-120b`, and structured output uses `response_format: json_schema, strict: true`. The Anthropic path is unchanged and is still chosen whenever `ANTHROPIC_API_KEY` is set. `LLM_PROVIDER` can force either one.
- **Limit:** Groq doesn't allow tool use and structured outputs in the same request. The discover turns use tools; the extract step uses the schema. That matches how the pipeline already splits the work, so nothing else changed.

## 10. Free-tier redesign: discovery in code, extraction in four sections (P2c)

- **What broke:** the first live Pipedrive run on Groq's free tier failed. One discover turn sent about 30k characters of page text, so the run hit `openai/gpt-oss-120b`'s limit of 8,000 tokens per minute (HTTP 429). Another turn returned `400 output_parse_failed`. Then the fallback guide was graded A, which was fixed in the previous commit.
- **Limits checked** on https://console.groq.com/docs/rate-limits (free tier, set per model at the organisation level). `openai/gpt-oss-120b` and `openai/gpt-oss-20b` each allow 30 requests per minute, 1K requests per day, 8K tokens per minute and 200K tokens per day.
- **Change 1, discovery is code.** It runs four fixed Firecrawl searches (register, scopes, review/verification/marketplace, rate limits). Only results on the provider's official domains are kept, plus docs.composio.dev. The official domains come from resolve. At most 6 pages are fetched. From each page, the code keeps the verbatim lines that mention OAuth terms, plus one line either side, up to about 1,500 tokens per page. The model no longer chooses what to fetch. Entry 9's note about tool turns no longer applies, because no LLM call uses tools now.
- **Change 2, extraction is four calls.** The sections are setup, scopes, review, and limits/gotchas. Each call stays under about 4K tokens, schema included, and uses strict JSON schema output. The results are merged in code. Setup and review are required: if either fails, the run is `failed` and gets no grade. If scopes or limits fails, that section is empty, listed in `sections_failed`, and the guide is partial.
- **Change 3, one model per step.** Resolve runs on `openai/gpt-oss-20b` and the sections run on `openai/gpt-oss-120b`, so each step draws on its own per-model token limit.
- **Change 4, pacing.** The Groq client counts the tokens each model used in the last 60 s. Before sending, it waits until the call fits within 95% of 8K. On a 429 it waits for `retry-after` once. If the second try also gets a 429, it throws "model rate limit"; the pipeline marks that section uncertain and moves on. On `output_parse_failed`, the pipeline retries the section once with half the passages. A second failure marks the section uncertain. Nothing loops.
- **Budget:** 240 s per run on Groq, 90 s on Anthropic. The route's `maxDuration` is now 300 s.
- **Fallback providers were checked and not added.** Cerebras's free trial offers 30K tokens per minute on gpt-oss-120b, but its docs say there is no permanent free tier. Gemini's rate-limits page lists no free-tier token limit for text models (it points to AI Studio). Its structured-output page lists limits on JSON Schema support, so strict output isn't confirmed. The user's rule was to add a fallback only if its docs confirm strict JSON output.

## 11. The review section failed on every live run: nested schema, estimated pacing

- **Diagnosis:** Groq's `failed_generation` from a live Pipedrive review call, with IDs redacted, shows that gpt-oss-120b flattened the nested `review: {required_for_production, kind, ...}` object itself. It put the `kind` claim under `review` and lifted the other four claims to the top level. Strict mode then rejected the JSON: "missing properties: 'required_for_production', 'kind', 'security_assessment', 'paid_tier_required', 'test_mode_user_cap'". The output also set `active_hours.value: null` where the schema expected an object.
- **Change 1, flat strict schemas.** Each claim the model fills is now `{value, evidence_kind, source_url, quote, note}`, and code builds the Claim objects. Every property is required, every object has `additionalProperties: false`, and "unknown" is `null` (sent as `type: [X, "null"]`), never a missing field. A test walks each schema, both the Zod definition and the JSON that is sent, and fails on any property missing from `required`, any object without `additionalProperties: false`, any `anyOf`, or any schema over ~600 tokens.
- **Change 2, review split in two.** `review_gate` holds required_for_production and kind (~230 tokens of schema). `review_details` holds security assessment, paid tier, test-mode cap, production stages and waits (~530 tokens).
- **Change 3, effort and output caps.** `reasoning_effort: "low"` is set on every call; Groq supports it for GPT-OSS 20B and 120B only, per its docs. Output is capped per call: review_gate 800, setup 2,000, review_details 1,500, scopes 1,200, limits 1,500.
- **Change 4, pacing from real numbers.** Groq always sends `x-ratelimit-remaining-tokens` and `x-ratelimit-reset-tokens` (TPM). Together they give the tokens free now and the refill rate. The live values were 4,480 remaining with a 26.4 s reset, which is 8,000 per minute. The expected size of the next call comes from prompt characters, calibrated by real `prompt_tokens`, plus the average real completion. The client waits only when that doesn't fit. The old estimate (schema text plus 1,500 output tokens) caused needless 61 s waits.
- **Change 5, partial results instead of total failure.** A section that still fails after its one retry keeps its place in the guide. Its claims are made uncertain with the note "extraction failed: <reason>", and the other sections are kept; the status is partial. If review_gate failed or answered null, the guide shows "Not graded: review requirements unknown" instead of a grade. The same applies when setup fails ("Not graded: setup steps unknown"). Grades are never computed from placeholders. The run counts as failed only when every section fails.

## 12. Selected quotes, sourced-only lists, JS fallback

- **Quotes written by the model failed verification.** In the reruns for entry 11, 11 of 29 quotes were abbreviated with "..." and the verifier rejected them. The Netflix guide also listed 6 scopes and 4 gotchas with no source ("scope inferred as typical"). Shared hosting was too loose: resolve gave `readme.io` as an official domain, which would have made every `*.readme.io` site count.
- **Change: selected quotes.** Passages are split into numbered sentences, `[P{n}.S{m}]`, each an exact substring of the page. The schemas return `cite_ids`, and code builds the quote and `source_url`. An unknown ID makes the claim uncertain. Tests check three things: the quote equals the exact source text, a made-up ID is rejected, and no combination of IDs yields text the passage lacks.
- **Change: sourced-only lists.** A list item without a `source_url` fetched in this run is dropped and the drop is logged in the step log. An empty list gets one uncertain "No sourced information found for this section".
- **Change: shared hosting** (readme.io, gitbook.io, notion.site, github.io, zendesk.com, intercom.help, helpscoutdocs.com, webflow.io, vercel.app) is matched by exact hostname only.
- **Change: JS fallback.** A fetched official page with 0 passages is re-fetched once through Firecrawl scrape (`POST /v2/scrape`, markdown), and the verifier uses the same fetcher for that URL. For example, Zoho's `api-limits.html` gave 0 passages over plain fetch, and scraping returned 72K chars. Two discovery queries were added: `<app> developer API` and `<app> public API discontinued OR deprecated`. Searches per run go from 6 to 8.
- **Change: per-call timing.** Each model HTTP attempt is stored in the trace (`llm_calls`) with four parts: waiting, request, response, and Groq's queue and total time (`usage.queue_time`, `usage.total_time`). A timed-out attempt is recorded too.

## 13. Cited review gate, support check, clean passages, docs hosts

- **Zoho was graded C from model knowledge.** Its review gate (`true / app_review`) carried uncertain evidence with no citation ("It is common for Zoho Marketplace apps…"). The gate only checked for null, so it passed. **Change:** `required_for_production` and `kind` count only with a `cite_id` from a fetched page. Uncertain or uncited answers count as null, and so does any gate claim the support check or the verifier downgrades. The result is not graded. A not-graded guide lists each unknown with the page type that would confirm it, and carries a code-written `provider_email_draft` asking exactly those questions.
- **A real quote supported the wrong claim.** "Some Marketplace extensions are not available in certain regions" was sourced with "Payment facility is not available in your region yet." **Change:** a support check runs on `openai/gpt-oss-20b` before the verifier. It sends batches of 8 (claim, quote) pairs and expects strict JSON `{id, supports, reason}`. When `supports=false`, the claim becomes uncertain. Failed batches stay unchecked.
- **A Netflix "quote" was a markdown image whose URL carried an AWS signed token.** **Change:** before sentences are numbered, markdown images are removed, links become their text, bare URLs with query strings are dropped, and whitespace is collapsed. The verifier matches against the same cleaning.
- **Pipedrive's review pages on pipedrive.readme.io were excluded** by the exact-host rule, because resolve hadn't named that host. **Change:** resolve now returns `docs_hosts`, the exact docs hostnames, and those count as official. One discovery query was added: `<app> marketplace publish app review OR approval OR listing`. Searches per run go from 8 to 9.
- **Pacing:** five 429s in three runs. The expected size of the next call now has a 15% margin.

## 14. Grade range for unknown review, review-policy discovery

- **"Not graded" alone threw away what we did know.** When the gate isn't cited and setup is known, the guide now carries `grade_range {min, max, max_kind, label}`, e.g. "A–C · review requirement unknown". The low end assumes review isn't required. The high end assumes it is, with the hardest review kind a cited sentence supports, or `app_review` if none does. The calculation is deterministic and uses the same grader. If setup is unknown, no range is shown, because placeholder stages would make it a guess. The cited-gate rule is unchanged: a single grade still requires a cited gate.
- **The review policy page wasn't being found.** Resolve now returns `review_hosts`, the marketplace, partner and app-directory hostnames, and those count as official. Three gate queries were added ("publish app marketplace requirements", "app approval process public app", "partner program app listing review"). Queries are reordered so the gate queries come early in the round-robin page pick. Limits: 12 searches, 8 docs pages, 14 page fetches.

## 15. Range needs sourced setup; rejected claims never graded; listing-only gate

- **Netflix got "A–C".** The setup *call* succeeded but nothing in setup was sourced. **Change:** a range needs at least one tested or sourced setup step. Otherwise the result is "Not graded", and `stages` is added to the unknowns.
- **A downgraded wait still appeared in Zoho's grade reason** ("stated wait 2 weeks"). **Change:** the support check sets `evidence.unsupported` on every claim it rejects. The grader treats those claims as absent: waits count as unstated, scope, security and paid-tier drivers are skipped, and the review gate is ignored. This also holds when the browser recomputes the grade.
- **"14–14 days" was rejected against "around two weeks".** **Change:** waits are checked in code first. Durations are parsed from the quote ("around two weeks" = 14, "up to 10 weeks" = up_to 70, "2-4 weeks", business days), and a match counts as support without a model call. Claim sentences render "14 days (2 weeks)". The prompt now states the approximate-number rule.
- **Zoho's gate quote covers listing only** ("Before listing, an application undergoes a complete review"). **Change:** when every gate quote talks about listing or publishing and none mentions install, authorize, production or private apps, the guide gets `review.applies_to = "listing"`. The reason then reads "Review before Marketplace listing (unlisted apps: unconfirmed)", and an unknowns entry and the provider email ask whether unlisted or private apps also need review.

## 16. Quota-aware runs, persistent guides

- **Live runs failed on quota, not on facts.** Calendly hit Groq's daily token limit (retry-after 968–1249 s) and every extraction section failed, so the run saved a "Not graded" guide that said nothing about Calendly. Pipedrive's 10 parallel searches all got Firecrawl 429s. **Change:** a pre-run quota check (`lib/agent/quota.ts`). It uses the stored Groq rate-limit headers, a daily-limit 429, a daily-token estimate from our own run traces (a bucket refilling at 200K per 24 h; Groq sends no TPD header), Firecrawl 429s and Firecrawl's remaining credits. When the run couldn't finish, the result is a first-class **busy** state, "Free-tier quota reached. Try again in ~N min", with links to existing guides. Nothing is run or saved.
- **Firecrawl:** at most 6 searches per run (5 discovery queries instead of 10, plus resolve, whose hits are now reused), spaced 6.5 s apart for the free plan's 10 requests/min per endpoint; scrapes are spaced the same way. A 429 still skips that query and logs it.
- **Two extraction models.** Sections alternate between `openai/gpt-oss-120b` and `qwen/qwen3.8-27b`, which has its own per-model quota and is listed for strict JSON mode. Qwen is called with `reasoning_effort` and `reasoning_format: "hidden"`. The trace records `section_models`. **Qwen has not been run live yet.**
- **Guides were overwritten and could look expired.** **Change:** every save adds a version (`guide_versions`, backfilled from `guides`). Display never expires; Re-check creates a new version. Home lists "Generated by the agent".

## 17. Quota burned by a script name and an unsuitable second model

- **`pnpm generate "X"` ran the whole pregeneration list first.** pnpm runs a script named `pre<name>` before `<name>`, so `pregenerate` was a pre-hook of `generate`. **Change:** the script is now `warm` (`pnpm warm`). It skips apps that already have a done guide unless `--force`, and takes `--only "A,B"`. A test fails if any package script is a pre/post hook of another. The committed library guides (`data/guides`) were not changed by those runs: runs write only to the local store.
- **qwen/qwen3.8-27b failed the sections it filled** (setup, scopes). Its free tier allows 1,000 output tokens per minute and the scopes section asks for about 1,200; it also returned malformed JSON (`failed_generation`). **Change:** it's out of the default rotation and only used with `GROQ_EXTRACT_ALT_MODEL` set.
- **A rate-limited section was marked uncertain** even when another model had quota. **Change:** on a 429 whose retry-after is past the run budget (or a second 429), the section is re-run on `openai/gpt-oss-20b`. It's marked uncertain only if both models are rate limited. The pre-run quota check treats the two as one group.

