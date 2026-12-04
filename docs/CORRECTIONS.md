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
