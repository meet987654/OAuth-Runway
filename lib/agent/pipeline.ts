/**
 * resolve -> discover -> probe -> extract (4 sections) -> verify -> grade -> save
 * Free-tier design: discovery is code (fixed searches, official domains, verbatim passages), and extraction is
 * four small structured-output calls merged in code. The model never chooses what to fetch.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { computeGrade, gradeRange, type GradeRange, type GradeResult } from "../grade";
import { Guide } from "../schema";
import { checkComposio } from "./composio";
import { extractPassages, MAX_DOC_PAGES, numberPassages, officialDomains, pickPages, resolveCites, searchQueries, sectionSources, type Passage } from "./discover";
import {
  buildDraft, draftToGuide, EvidenceMapper, gradeGate, listingGate, NOT_GRADED_REVIEW, UNKNOWN_TEXT, unknownsEmail, ResolveSchema, SECTIONS, slugify,
  type Downgrade, type FailedSection, type MapContext, type Resolution, type SectionName, type SectionOut,
} from "./draft";
import { ModelOutputError, ModelRateLimitError, type CallTiming, type Llm } from "./llm";
import { safeFetch } from "./net";
import { redactIds } from "./redact";
import type { RunTrace, StepEvent, Store } from "./store";
import { Budget, BudgetExceeded, DEFAULT_BUDGET, FIRECRAWL_INTERVAL_MS, Toolbox, type BudgetLimits, type ConsoleCheck, type Fetcher, type Page, type ProbeResult, type SearchHit, type Searcher } from "./tools";
import { noteBusy, persistQuota, type Busy } from "./quota";
import { checkSupport, type SupportReport } from "./support";
import { verifyGuide, type VerifyReport } from "./verify";

export const NOT_FOUND_MESSAGE = "couldn't identify this app";
/** What the UI shows instead of a grade when no guide could be built. */
export const FAILED_MESSAGE = "Couldn't build a guide";
export const CACHE_MS = 24 * 60 * 60 * 1000;
/** Passage budget per section call (~1.5K tokens); halved on the one retry after unparseable output. */
export const SECTION_SOURCE_CHARS = 6_000;
const SECTION_ORDER: SectionName[] = ["review_gate", "setup", "review_details", "scopes", "limits"];
/** Output cap per call (completion tokens, reasoning included; reasoning_effort is low). */
export const SECTION_MAX_TOKENS: Record<SectionName, number> = { review_gate: 800, setup: 2_000, review_details: 1_500, scopes: 1_200, limits: 1_500 };

export const normKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type RunDeps = {
  /** extractAlt: alternate extraction sections between extract and this model (each has its own free-tier quota). */
  /** extractFallback: used for a section whose model is rate limited (both limited: the section is uncertain). */
  models: { resolve: Llm; extract: Llm; extractAlt?: Llm; extractFallback?: Llm };
  /** Pre-run quota check: a Busy result stops the run before it spends anything; nothing is saved. */
  quota?: () => Promise<Busy | null>;
  store: Store;
  fetcher?: Fetcher;
  searcher?: Searcher;
  budget?: Partial<BudgetLimits>;
  now?: () => number;
  onEvent?: (e: StepEvent) => void;
  useCache?: boolean;
  /** JS-rendering fetcher (Firecrawl scrape) for official pages that give no passages over a plain fetch. */
  scraper?: Fetcher;
};

export type RunOutcome = {
  status: "done" | "partial" | "not_found" | "error" | "cached" | "failed" | "busy";
  /** status busy: free-tier quota reached; try again in about this long (null = unknown). */
  retry_in_ms?: number | null;
  busy_reasons?: string[];
  slug: string | null;
  message?: string;
  /** Why the run failed (status failed/error), already redacted. */
  reason?: string;
  /** Set instead of a grade when the grade can't be computed honestly, e.g. "Not graded: review requirements unknown". */
  not_graded?: string;
  /** With an unknown review gate: grade bounds, e.g. "B–D · review requirement unknown". */
  grade_range?: GradeRange;
  guide?: Guide;
  grade?: GradeResult;
  verify?: VerifyReport;
  support?: SupportReport;
  downgrades?: Downgrade[];
  trace: RunTrace;
};

// ---------------------------------------------------------------- prompts

const RESOLVE_SYSTEM = `You identify which software product a short query names, for a tool that explains how to set up OAuth for that product.
Set is_real_app=true only if the query clearly names a real, existing software product or online service (use the search results and what you reliably know). Invented or unrecognisable names, random words and non-software things are false: do not guess.
For real apps give: the official homepage; the developer documentation URL (null if the provider has no public developer docs); the developer console URL where OAuth apps are registered (null if none); the provider's own registrable domains (e.g. "zoho.com", "zohoapis.com"); the exact hostnames serving its developer docs, including on shared hosting (e.g. "pipedrive.readme.io", "developers.pipedrive.com"); the hostnames of its app marketplace, partner programme or app directory (e.g. "marketplace.zoho.com", "www.pipedrive.com/en/marketplace" -> "www.pipedrive.com"); hostnames likely to serve OAuth (e.g. accounts.zoho.com); likely Composio toolkit slugs (lowercase, e.g. "pipedrive", "zoho").`;

const RULES = `Use ONLY the <source> passages below. Every sentence has an id like [P3.S2]. Every claim has flat evidence fields:
- evidence_kind "sourced" only with cite_ids = the id(s) of the sentence(s) that state the fact: one sentence, or adjacent sentences of one passage. Never write quotes: the tool copies the cited sentences.
- otherwise evidence_kind "uncertain", a short note, and cite_ids = [] (or the id of a sentence on the page that is related but doesn't state the fact).
- Never cite an id that isn't in the sources.
- unknown values are null, never guessed. Never invent waiting times: wait.days_hi is null unless a passage states it; if only a maximum is stated, max_only true and days_lo null.
- hours_lo / hours_hi: your own small estimate of hands-on hours, or null.
Fill every field. At most 6 items per list.`;

const SECTION_SYSTEM: Record<SectionName, string> = {
  review_gate: `Section: REVIEW GATE. ${RULES}
required_for_production.value: is a review, approval or listing required before users outside the developer's own account can connect? null if the passages don't say.
kind.value: none | optional_listing (a marketplace listing exists but isn't needed to connect) | light_review | app_review | verification | partner_program | closed. null if the passages don't say.`,
  setup: `Section: SETUP (first connection). ${RULES}
public_third_party_oauth.value: can a third-party developer register an OAuth app that ANY user of the provider can authorize? false only if a sentence shows API keys/personal tokens only, invite-only/partner-only access, or no public (or a discontinued) API; then cite that sentence. null if unknown.
stages: what the developer does to connect their own account (register the app, set the redirect URI; with no Composio-managed app that is Composio's https://backend.composio.dev/api/v3/toolkits/auth/callback; test). who is you/agent/provider.
you_do: the steps the human must do (sign in, create the app, paste the client secret into Composio).`,
  review_details: `Section: REVIEW DETAILS (production). ${RULES}
security_assessment, paid_tier_required: true/false only if a passage says so, else null. test_mode_user_cap: the stated number of users allowed before review, else null.
stages: production steps only (review, marketplace listing, verification), with stated waits only. provider_email_draft: null unless access is invite-only or partner-only.`,
  scopes: `Section: SCOPES. ${RULES}
List the main scopes an agent needs (read and write), only scopes named in the sources; an empty list if none are. tier is basic unless a passage marks a scope sensitive, restricted, admin-only or partner-only. triggers_review: true/false only if a passage says, else null.`,
  limits: `Section: LIMITS AND GOTCHAS. ${RULES}
Only items the sources state; empty lists if none. requirements: account or plan prerequisites. gotchas: rate limits, token expiry, regional data centres or API domains, redirect URI rules. blockers: symptom, cause, fix for common first-connection errors.`,
};

// ---------------------------------------------------------------- run

/** Runs the agent; the quota snapshot (rate-limit headers seen during the run) is saved whatever the outcome. */
export async function runAgent(rawQuery: string, deps: RunDeps): Promise<RunOutcome> {
  try {
    return await runAgentInner(rawQuery, deps);
  } finally {
    await persistQuota(deps.store).catch(() => undefined);
  }
}

/** Section i uses extract (even) or extractAlt (odd): review_gate, review_details and limits stay on extract. */
export const sectionModel = (models: RunDeps["models"], i: number): Llm => (i % 2 === 1 && models.extractAlt ? models.extractAlt : models.extract);

async function runAgentInner(rawQuery: string, deps: RunDeps): Promise<RunOutcome> {
  const now = deps.now ?? Date.now;
  const limits = { ...DEFAULT_BUDGET, ...deps.budget };
  const budget = new Budget(limits, now);
  const deadline = budget.start + limits.ms;
  const fetcher = deps.fetcher ?? safeFetch;
  const tb = new Toolbox(budget, fetcher, deps.searcher, () => new Date(now()));
  const runId = randomUUID();
  const query = rawQuery.trim().replace(/\s+/g, " ").slice(0, 80);
  const steps: StepEvent[] = [];
  const probes: ProbeResult[] = [];
  let consoleCheck: ConsoleCheck | null = null;
  const extraUrls: string[] = [];
  const byModel: RunTrace["tokens"]["by_model"] = {};
  const llmCalls: NonNullable<RunTrace["llm_calls"]> = [];
  const timing = (step: string) => (t: CallTiming) => llmCalls.push({ step, ...t });
  const jsUrls = new Set<string>();
  // eslint-disable-next-line prefer-const -- assigned inside a nested closure later in the run
  let supportCheck: RunTrace["support_check"];
  const sectionModels: Record<string, string> = {};
  let stepStart = now();

  const emit = (step: string, status: StepEvent["status"], detail: string) => {
    const e: StepEvent = { step, status, detail: redactIds(detail), ms: now() - stepStart };
    if (status === "start") { stepStart = now(); e.ms = 0; }
    steps.push(e);
    deps.onEvent?.(e);
  };
  const trace = (status: RunTrace["status"], slug: string | null, appKey: string | null, reason?: string): RunTrace => ({
    id: runId, query, query_key: normKey(query), app_key: appKey, status, slug, steps,
    ...(reason ? { reason: redactIds(reason) } : {}),
    urls: [...new Set([...tb.log.filter((l) => l.tool !== "search").map((l) => l.input), ...extraUrls])],
    tool_calls: tb.log,
    tokens: { input: budget.inputTokens, output: budget.outputTokens, cache_read: budget.cacheReadTokens, by_model: byModel },
    llm_calls: llmCalls,
    ...(supportCheck ? { support_check: supportCheck } : {}),
    ...(Object.keys(sectionModels).length ? { section_models: sectionModels } : {}),
    ms: budget.elapsed(), model: [...new Set([deps.models.resolve.model, deps.models.extract.model, ...(deps.models.extractAlt ? [deps.models.extractAlt.model] : []), ...Object.values(sectionModels)])].join(" + "), created_at: now(),
  });
  const usage = (model: string, m: Anthropic.Beta.BetaMessage) => {
    budget.addUsage(m.usage);
    const u = (byModel[model] ??= { input: 0, output: 0, calls: 0 });
    u.input += (m.usage.input_tokens ?? 0) + (m.usage.cache_read_input_tokens ?? 0);
    u.output += m.usage.output_tokens ?? 0;
    u.calls++;
  };
  const llmTimeout = (cap: number) => Math.max(1_000, Math.min(cap, budget.remainingMs()));
  const finish = async (status: RunTrace["status"], appKey: string | null, reason: string, message: string): Promise<RunOutcome> => {
    const t = trace(status, null, appKey, reason);
    await deps.store.saveRun(t);
    return { status: status as RunOutcome["status"], slug: null, message, reason: redactIds(reason), trace: t };
  };

  if (query.length < 2) {
    emit("resolve", "error", NOT_FOUND_MESSAGE);
    return finish("not_found", null, "query too short", NOT_FOUND_MESSAGE);
  }

  if (deps.useCache !== false) {
    const hit = await deps.store.findFresh({ query_key: normKey(query) }, now() - CACHE_MS);
    if (hit && !hit.guide.partial) {
      emit("cache", "done", `cached guide from ${new Date(hit.created_at).toISOString()}`);
      return { status: "cached", slug: hit.slug, guide: hit.guide, grade: computeGrade(hit.guide), trace: trace("done", hit.slug, hit.app_key) };
    }
  }

  // ---------------- quota: don't start a run that can't finish (nothing is saved)
  if (deps.quota) {
    const busy = await deps.quota().catch(() => null);
    if (busy) {
      await noteBusy(deps.store, "cli");
      emit("quota", "error", `${busy.message} (${busy.reasons.join("; ")})`);
      return { status: "busy", slug: null, message: busy.message, retry_in_ms: busy.retry_in_ms, busy_reasons: busy.reasons, trace: trace("error", null, null, busy.reasons.join("; ")) };
    }
  }

  // ---------------- resolve (small model)
  emit("resolve", "start", `${query} (${deps.models.resolve.model})`);
  let resolution: Resolution;
  let resolveHits: SearchHit[] = [];
  try {
    const hits = await tb.search(`${query} developer API OAuth`, 5).catch(() => [] as SearchHit[]);
    resolveHits = hits;
    const r = await deps.models.resolve.parse({
      system: RESOLVE_SYSTEM,
      messages: [{ role: "user", content: `Query: ${JSON.stringify(query)}\n\nSearch results:\n${hits.length ? hits.map((h) => `- ${h.title} | ${h.url} | ${h.description.slice(0, 160)}`).join("\n") : "(none)"}` }],
      schema: ResolveSchema, effort: "low", maxTokens: 1_500, timeoutMs: llmTimeout(30_000), deadline,
      onWait: (ms, why) => emit("resolve", "info", `waiting ${Math.ceil(ms / 1000)} s: ${why}`),
      onTiming: timing("resolve"),
    });
    usage(deps.models.resolve.model, r.message);
    if (!r.parsed) throw new Error("resolve returned no JSON");
    resolution = r.parsed;
  } catch (e) {
    emit("resolve", "error", (e as Error).message);
    return finish("error", null, `resolve failed: ${(e as Error).message}`, "run failed");
  }
  if (!resolution.is_real_app) {
    emit("resolve", "done", `${NOT_FOUND_MESSAGE}: ${resolution.reason}`);
    return finish("not_found", null, resolution.reason, NOT_FOUND_MESSAGE);
  }
  const appKey = normKey(resolution.app_name);
  const domains = officialDomains(resolution);
  emit("resolve", "done", `${resolution.app_name}; official domains: ${domains.join(", ") || "none"}`);

  if (deps.useCache !== false) {
    const hit = await deps.store.findFresh({ app_key: appKey }, now() - CACHE_MS);
    if (hit && !hit.guide.partial) {
      emit("cache", "done", `cached guide for ${resolution.app_name} from ${new Date(hit.created_at).toISOString()}`);
      const t = trace("done", hit.slug, appKey);
      await deps.store.saveRun(t);
      return { status: "cached", slug: hit.slug, guide: hit.guide, grade: computeGrade(hit.guide), trace: t };
    }
  }

  // ---------------- discover (code, not a model loop)
  let stopped: string | null = null;
  emit("discover", "start", "Composio toolkit page");
  const composio: { composio: Guide["composio"]; tried: string[] } = await checkComposio(
    resolution.composio_slug_guesses.length ? resolution.composio_slug_guesses : [resolution.app_name], fetcher, () => new Date(now()), () => budget.takePage(),
  ).catch((e: Error) => {
    if (e instanceof BudgetExceeded) stopped = e.message;
    return { composio: { managed_oauth: { value: false, evidence: { kind: "uncertain" as const, note: `Composio check failed: ${redactIds(e.message)}` } } }, tried: [] as string[] };
  });
  extraUrls.push(...composio.tried);
  emit("discover", "info", composio.composio.toolkit_slug
    ? `Composio toolkit "${composio.composio.toolkit_slug}": managed OAuth ${composio.composio.managed_oauth.value ? "available" : "not available (bring your own app)"}`
    : "no Composio toolkit page found");

  const queries = searchQueries(resolution.app_name);
  emit("discover", "info", `${queries.length} searches, spaced ${FIRECRAWL_INTERVAL_MS / 1000} s apart (Firecrawl free tier: 10/min)`);
  const results = await Promise.all(queries.map((q) => tb.search(q, 8).catch((e: Error) => {
    emit("discover", "error", `search "${q}": ${e.message}`);
    return [] as SearchHit[];
  })));
  queries.forEach((q, i) => emit("discover", "info", `search "${q}": ${results[i]!.length} results, ${pickPages({ ...resolution, developer_docs_url: null }, [results[i]!], 99).picked.length} official`));
  // Resolve's hits ("<app> developer API OAuth") are picked from too, after the targeted queries.
  const { picked, dropped } = pickPages(resolution, [...results, resolveHits], MAX_DOC_PAGES);
  emit("discover", "info", `picked ${picked.length} official pages (dropped ${dropped.length} off-domain results): ${picked.join(" , ")}`);

  const pages: Page[] = [];
  await Promise.all(picked.map(async (url) => {
    try {
      pages.push(await tb.fetchPage(url));
    } catch (e) {
      if (e instanceof BudgetExceeded) stopped ??= e.message;
      emit("discover", "error", `fetch ${url}: ${(e as Error).message}`);
    }
  }));
  let okPages = pages.filter((p) => p.status < 400);
  // JS fallback: an official page with no passages over a plain fetch is re-fetched once, rendered (Firecrawl scrape).
  const empty = okPages.filter((p) => extractPassages(p).length === 0);
  if (empty.length && deps.scraper) {
    await Promise.all(empty.map(async (p) => {
      try {
        const js = await tb.refetchWith(p.url, deps.scraper!);
        jsUrls.add(p.url);
        if (js.finalUrl !== p.url) jsUrls.add(js.finalUrl);
        const n = js.status < 400 ? extractPassages(js).length : 0;
        emit("discover", "info", `${p.url}: 0 passages over plain fetch; JS-rendered re-fetch: HTTP ${js.status}, ${n} passages`);
        okPages = okPages.map((x) => (x.url === p.url ? js : x));
      } catch (e) {
        emit("discover", "info", `${p.url}: 0 passages; JS re-fetch skipped: ${(e as Error).message}`);
      }
    }));
    okPages = okPages.filter((p) => p.status < 400);
  } else if (empty.length) emit("discover", "info", `${empty.length} pages gave 0 passages; no JS-rendering fetcher configured`);
  const passages: Passage[] = okPages.flatMap((p) => extractPassages(p));
  const numbered = numberPassages(passages);
  const cite = (ids: string[]) => resolveCites(ids, numbered);
  for (const p of okPages) {
    const mine = passages.filter((x) => x.url === p.url);
    emit("discover", "info", `${p.url}: HTTP ${p.status}, ${mine.length} passages, ${mine.reduce((a, x) => a + x.text.length, 0)} chars`);
  }
  for (const p of pages.filter((x) => x.status >= 400)) emit("discover", "info", `${p.url}: HTTP ${p.status} (not used)`);
  if (resolution.developer_console_url) {
    try {
      consoleCheck = await tb.checkConsole(resolution.developer_console_url);
    } catch (e) {
      if (e instanceof BudgetExceeded) stopped ??= e.message;
    }
  }
  emit("discover", "done", `${okPages.length} pages, ${passages.length} passages${consoleCheck ? `; console ${consoleCheck.loads ? "loads" : "doesn't load"}, sign-in ${consoleCheck.sign_in_required ? "required" : "not detected"}` : ""}`);

  // ---------------- probe
  emit("probe", "start", "OAuth discovery + authorize endpoint with a dummy client");
  for (const host of resolution.oauth_hosts.slice(0, 2)) {
    try {
      const r = await tb.probeOAuth(host);
      probes.push(r);
      if (r.metadata || r.authorize) break;
    } catch (e) {
      if (e instanceof BudgetExceeded) { stopped ??= e.message; break; }
    }
  }
  emit("probe", probes.length ? "done" : "skip", probes.length
    ? probes.map((p) => `${p.target}: ${p.metadata ? "discovery found" : "no discovery doc"}, authorize ${p.authorize ? (p.authorize.status ?? p.authorize.error) : "not probed"}`).join("; ")
    : "no OAuth host to probe");

  // ---------------- extract: four small calls
  const extractModels = [...new Set(SECTION_ORDER.map((_, i) => sectionModel(deps.models, i).model))];
  const generated: Guide["generated"] = { by: "agent", model: extractModels.join(" + "), at: new Date(now()).toISOString(), run_id: runId };
  const ctx: MapContext = { slug: slugify(resolution.app_name), resolution, composio: composio.composio, pages: tb.pages.values(), probes, consoleCheck, generated };
  const mapper = new EvidenceMapper(tb.pages.values());
  const out: Partial<SectionOut> = {};
  const failed: FailedSection[] = [];
  const header = `App: ${resolution.app_name}\nComposio: ${composio.composio.toolkit_slug ? `toolkit ${composio.composio.toolkit_slug}, managed OAuth ${composio.composio.managed_oauth.value ? "yes" : "no (bring your own app)"}` : "no toolkit page"}\n\n`;

  for (const [si, section] of SECTION_ORDER.entries()) {
    const llm = sectionModel(deps.models, si);
    sectionModels[section] = llm.model;
    emit("extract", "start", `${section} (${llm.model})`);
    if (budget.remainingMs() < 10_000) {
      failed.push({ section, reason: "run budget used up" });
      stopped ??= "budget exceeded: time";
      emit("extract", "error", `${section}: skipped, run budget used up`);
      continue;
    }
    const call = async (llm: Llm, chars: number, extra = ""): Promise<unknown> => {
      const sources = sectionSources(numbered, section, chars);
      const r = await llm.parse({
        system: SECTION_SYSTEM[section],
        messages: [{ role: "user", content: `${header}${sources || "(no passages matched this section: every claim must be uncertain)"}${extra}` }],
        schema: SECTIONS[section] as never,
        effort: "low", maxTokens: SECTION_MAX_TOKENS[section], timeoutMs: llmTimeout(60_000), deadline,
        onWait: (ms, why) => emit("extract", "info", `${section}: waiting ${Math.ceil(ms / 1000)} s: ${why}`),
        onTiming: timing(section),
      });
      usage(llm.model, r.message);
      if (!r.parsed) throw new ModelOutputError("no JSON returned");
      return r.parsed;
    };
    let retried = false;
    // One section with one model: one retry on unparseable output, one on an uncited "no public OAuth".
    const extractWith = async (m: Llm): Promise<unknown> => {
      retried = false;
      let result: unknown;
      try {
        result = await call(m, SECTION_SOURCE_CHARS);
      } catch (e) {
        if (!(e instanceof ModelOutputError)) throw e;
        emit("extract", "error", `${section}: ${e.message.slice(0, 300)}; retrying once with a shorter prompt`);
        retried = true;
        result = await call(m, SECTION_SOURCE_CHARS / 2);
      }
      // Grade E needs a fetched page behind "no public OAuth"; one retry with that feedback if it isn't.
      if (section === "setup" && !retried) {
        const s = result as SectionOut["setup"];
        const c = cite(s.public_third_party_oauth.cite_ids);
        if (s.public_third_party_oauth.value === false && !(c.ok && mapper.fetchedOk(c.url))) {
          emit("extract", "error", `${section}: "no public OAuth" not backed by a fetched page; retrying once`);
          retried = true;
          result = await call(m, SECTION_SOURCE_CHARS, `\n\nYour previous answer set public_third_party_oauth=false without citing one of the <source> urls. Cite the sentence id that shows it in cite_ids, or set it null if no sentence shows it.`);
        }
      }
      return result;
    };
    const fallback = deps.models.extractFallback;
    try {
      let result: unknown;
      try {
        result = await extractWith(llm);
      } catch (e) {
        // Rate limited (retry-after past the run budget, or a second 429): the fallback model has its own quota.
        if (!(e instanceof ModelRateLimitError) || !fallback || fallback.model === llm.model) throw e;
        emit("extract", "info", `${section}: ${llm.model} rate limited (${e.message.slice(0, 200)}); switching to ${fallback.model}`);
        sectionModels[section] = fallback.model;
        try {
          result = await extractWith(fallback);
        } catch (e2) {
          if (e2 instanceof ModelRateLimitError) throw new ModelRateLimitError(`both models rate limited: ${llm.model}: ${e.message}; ${fallback.model}: ${e2.message}`);
          throw e2;
        }
      }
      (out as Record<string, unknown>)[section] = result;
      emit("extract", "done", `${section}: ok${sectionModels[section] !== llm.model ? ` (${sectionModels[section]}, fallback)` : ""}`);
    } catch (e) {
      const reason = e instanceof ModelRateLimitError ? `model rate limit (${e.message})`
        : e instanceof ModelOutputError ? `model output could not be parsed${retried ? " after one retry" : ""} (${e.message.slice(0, 200)})`
        : (e as Error).message;
      failed.push({ section, reason: redactIds(reason) });
      emit("extract", "error", `${section}: marked uncertain: ${reason}`);
    }
  }

  // The models that actually filled sections (a fallback may have stepped in).
  generated.model = [...new Set(Object.values(sectionModels))].join(" + ");

  if (failed.length === SECTION_ORDER.length) {
    const reason = `extraction failed: every section failed (${failed.map((f) => `${f.section}: ${f.reason}`).join("; ")})`;
    emit("grade", "skip", `${FAILED_MESSAGE}: not graded (no section extracted)`);
    return finish("failed", appKey, reason, FAILED_MESSAGE);
  }

  // Failed sections keep their place with "extraction failed: <reason>" evidence; the rest are kept as extracted.
  const built = buildDraft(out, failed, cite);
  if (built.dropped.length) emit("extract", "info", `dropped ${built.dropped.length} list items with no fetched source: ${built.dropped.map((d) => `${d.list}: ${d.value.slice(0, 60)}`).join("; ")}`);
  const mapped = draftToGuide(built.draft, ctx);
  const valid = Guide.safeParse({
    ...mapped.guide,
    ...(failed.length ? { sections_failed: failed } : {}),
  });
  if (!valid.success) {
    const reason = `extraction failed: Guide validation: ${valid.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
    emit("grade", "skip", `${FAILED_MESSAGE}: not graded`);
    return finish("failed", appKey, reason, FAILED_MESSAGE);
  }
  const guide = valid.data;
  const downgrades = mapped.downgrades;
  if (mapped.unbackedClosed) { stopped ??= "no-public-OAuth claim not backed by a fetched page"; emit("extract", "error", "grade E is not backed by any fetched page: guide marked partial"); }
  if (failed.length) stopped ??= `sections failed: ${failed.map((f) => f.section).join(", ")}`;
  if (downgrades.length) emit("extract", "info", `${downgrades.length} claims made uncertain before verify (${[...new Set(downgrades.map((d) => d.reason))].join("; ")})`);
  emit("extract", "done", `merged: ${guide.stages.length} stages, ${guide.scopes.length} scopes, ${guide.gotchas.length} gotchas${failed.length ? `; failed: ${failed.map((f) => f.section).join(", ")}` : ""}`);

  // ---------------- support check: does each selected quote back its claim? (small model, before the verifier)
  emit("support", "start", `checking that each quote supports its claim (${deps.models.resolve.model})`);
  const support = await checkSupport(guide, deps.models.resolve, {
    deadline, timeoutMs: llmTimeout(30_000),
    onWait: (ms, why) => emit("support", "info", `waiting ${Math.ceil(ms / 1000)} s: ${why}`),
    onTiming: timing("support"),
    onUsage: (m) => usage(deps.models.resolve.model, m),
  });
  supportCheck = { checked: support.checked, downgraded: support.downgraded.length, unchecked: support.unchecked, items: support.downgraded, errors: support.errors };
  for (const d of support.downgraded) emit("support", "info", `downgraded ${d.id}: "${d.claim.slice(0, 80)}" vs "${d.quote.slice(0, 80)}": ${d.reason}`);
  for (const e of support.errors) emit("support", "error", e);
  emit("support", "done", `${support.checked} checked, ${support.downgraded.length} downgraded${support.unchecked ? `, ${support.unchecked} unchecked` : ""}`);

  // ---------------- verify
  emit("verify", "start", "re-fetching every source_url");
  // Pages read through the JS-rendering fetcher are re-checked through it too.
  const verifyFetcher: Fetcher = (url, o) => (jsUrls.has(url) && deps.scraper ? deps.scraper(url, o) : fetcher(url, o));
  const report = await verifyGuide(guide, verifyFetcher, { deadline, now });
  extraUrls.push(...report.urls);
  if (report.skipped) stopped ??= "budget exceeded: time (verify)";
  emit("verify", "done", `${report.checked} sourced claims on ${report.urls.length} URLs: ${report.found} found, ${report.downgraded.length} downgraded${report.skipped ? `, ${report.skipped} not re-fetched in time` : ""}`);

  // ---------------- grade (never from placeholders or uncited review answers)
  const gate = gradeGate(guide, !!out.setup);
  // Setup is "known" only if at least one setup step is tested or sourced: a range on unsourced stages would be a guess.
  const setupKnown = !!out.setup && guide.stages.some((s) => s.steps.some((st) => st.evidence.kind !== "uncertain"));
  if (gate.notGraded) {
    guide.not_graded = gate.notGraded;
    const unknowns = [...gate.unknowns];
    if (gate.notGraded === NOT_GRADED_REVIEW && setupKnown) guide.grade_range = gradeRange(guide);
    else if (!unknowns.some((u) => u.field === "stages")) unknowns.push(UNKNOWN_TEXT.stages!);
    guide.unknowns = unknowns;
    guide.provider_email_draft = unknownsEmail(guide.app_name, unknowns);
    stopped ??= gate.notGraded;
    emit("grade", "info", `unknown: ${unknowns.map((u) => `${u.field} (confirm with ${u.confirm_with})`).join("; ")}`);
  } else {
    const listing = listingGate(guide);
    if (listing.length) {
      guide.unknowns = listing;
      guide.provider_email_draft = unknownsEmail(guide.app_name, listing);
      emit("grade", "info", `review cited for Marketplace listing only; unknown: ${listing.map((u) => u.field).join("; ")}`);
    }
  }
  if (stopped) guide.partial = true;
  const grade = guide.not_graded ? undefined : computeGrade(guide);
  if (grade) emit("grade", "done", `${grade.grade}: ${grade.reason}`);
  else emit("grade", "skip", guide.grade_range ? `${guide.grade_range.label} (not graded: gate not cited; max assumes ${guide.grade_range.max_kind})` : guide.not_graded!);

  // ---------------- save
  const status = guide.partial ? "partial" : "done";
  await deps.store.saveGuide({ slug: guide.slug, app_key: appKey, guide, created_at: now() });
  emit("save", "done", `${guide.slug}${guide.partial ? ` (partial: ${stopped})` : ""}`);
  const t = trace(status, guide.slug, appKey);
  await deps.store.saveRun(t);
  return { status, slug: guide.slug, guide, grade, ...(guide.not_graded ? { not_graded: guide.not_graded } : {}), ...(guide.grade_range ? { grade_range: guide.grade_range } : {}), support, verify: report, downgrades, trace: t };
}
