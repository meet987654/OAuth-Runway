/**
 * resolve -> discover -> probe -> extract -> verify -> grade -> save
 * Code owns the control flow and every rule about evidence; the model only reads pages and fills a draft.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { computeGrade, type GradeResult } from "../grade";
import { Guide } from "../schema";
import { checkComposio } from "./composio";
import { DraftSchema, draftToGuide, ResolveSchema, slugify, type Downgrade, type MapContext, type Resolution } from "./draft";
import type { Llm } from "./llm";
import type { RunTrace, StepEvent, Store } from "./store";
import { Budget, BudgetExceeded, DEFAULT_BUDGET, Toolbox, type BudgetLimits, type ConsoleCheck, type Fetcher, type ProbeResult, type Searcher } from "./tools";
import { verifyGuide, type VerifyReport } from "./verify";
import { safeFetch } from "./net";
import { redactIds } from "./redact";

export const NOT_FOUND_MESSAGE = "couldn't identify this app";
/** What the UI shows instead of a grade when no guide could be built. */
export const FAILED_MESSAGE = "Couldn't build a guide";
export const CACHE_MS = 24 * 60 * 60 * 1000;

export const normKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type RunDeps = {
  llm: Llm;
  store: Store;
  fetcher?: Fetcher;
  searcher?: Searcher;
  budget?: Partial<BudgetLimits>;
  now?: () => number;
  onEvent?: (e: StepEvent) => void;
  useCache?: boolean;
};

export type RunOutcome = {
  status: "done" | "partial" | "not_found" | "error" | "cached" | "failed";
  /** Why the run failed (status failed/error), already redacted. */
  reason?: string;
  slug: string | null;
  message?: string;
  guide?: Guide;
  grade?: GradeResult;
  verify?: VerifyReport;
  downgrades?: Downgrade[];
  trace: RunTrace;
};

// ---------------------------------------------------------------- prompts

const RESOLVE_SYSTEM = `You identify which software product a short query names, for a tool that explains how to set up OAuth for that product.
Set is_real_app=true only if the query clearly names a real, existing software product or online service (use the search results and what you reliably know). Invented or unrecognisable names, random words and non-software things are false: do not guess.
For real apps give the official homepage, the developer documentation URL, hostnames likely to serve OAuth (e.g. accounts.example.com, login.example.com, api.example.com), and likely Composio toolkit slugs (lowercase, e.g. "pipedrive", "zoho", "googledrive").`;

const DISCOVER_SYSTEM = `You research how a third-party developer gets OAuth working for a given app so their users can connect it. Use the tools to read OFFICIAL pages (the provider's own docs and developer site; Composio's docs for Composio specifics).
Find, in this order: (1) whether third-party developers can register a public OAuth app at all; (2) how to register an OAuth app and where the developer console is; (3) the scopes and which ones need review; (4) any app review, marketplace, verification or partner programme, and whether it is required to let any user connect (and any stated waiting times); (5) test-mode user caps, paid-plan requirements, regional data centres or other gotchas.
Rules: fetch at most 8 pages; prefer one good page over many; call probe_oauth once on the provider's OAuth/OIDC host (or the authorize URL you found); call check_console once on the developer console URL. Never try to sign in or submit anything. When you have enough, stop calling tools and reply with one short paragraph saying what you found and which URLs hold it.`;

const EXTRACT_SYSTEM = `You turn research notes into a JSON draft of an OAuth setup guide. Every claim carries evidence.
Evidence rules (strict):
- kind "sourced" ONLY when you copy a verbatim quote (1-2 sentences, under 300 characters, exactly as written on the page) from one of the <source> blocks, and source_url is that block's url, character for character. Never paraphrase inside quote.
- Otherwise kind "uncertain" with a note saying what is inferred or missing. Never use "tested": probe results are added by code.
- Never invent waiting times. If the official page doesn't state a wait, wait_days.value is null. If it states only a maximum ("up to 10 days"), set max_only true and lo null.
- active_hours is your own estimate of hands-on hours for that stage (providers don't state it): give a small range and kind "uncertain".
Content rules:
- public_third_party_oauth: false when third-party developers cannot register an OAuth app that ANY user of the provider can authorize (only API keys / personal tokens, invite-only, or no public API). Then keep stages minimal, review.kind is irrelevant (code sets "closed"), and write provider_email_draft asking for access.
- review.kind: none | optional_listing (a marketplace listing exists but isn't needed) | light_review | app_review | verification | partner_program | closed. required_for_production says whether review is needed before users outside your own account/org can connect.
- Stages: first_connection = what's needed to connect your own account (register app, set redirect URI, test). production = what's needed before any user can connect. Mark optional stages. Use only_for_tiers when a stage applies only to sensitive/restricted/admin/partner scopes.
- Scopes: list the main ones a typical agent needs (read + write), tier basic unless the provider marks them sensitive/restricted/admin-only/partner-only.
- gotchas: regional data centres, token expiry, test-mode limits, redirect URI rules, PKCE, anything that commonly breaks a first connection.
- you_do: the steps the human must do that an agent cannot (sign in, create the app, paste the client secret into Composio, submit review).
- If Composio has managed OAuth for this app, the first_connection can use it; if not, the user brings their own OAuth app and sets Composio's redirect URI https://backend.composio.dev/api/v3/toolkits/auth/callback.`;

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search", description: "Web search. Returns titles, URLs and snippets.", strict: true,
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "fetch_page", description: "Fetch a public web page and return its visible text (max 30k chars). Repeat fetches of the same URL are free.", strict: true,
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false },
  },
  {
    name: "probe_oauth",
    description: "Without any account: GET the OIDC/OAuth discovery documents on a host or issuer, then call its authorize endpoint with a dummy client_id and record the status, final URL and error text. Pass authorize_url if you found one in the docs and the host has no discovery document.",
    strict: true,
    input_schema: { type: "object", properties: { domain_or_issuer: { type: "string" }, authorize_url: { type: ["string", "null"] } }, required: ["domain_or_issuer", "authorize_url"], additionalProperties: false },
  },
  {
    name: "check_console", description: "Load the developer console URL and report whether it loads, needs sign-in, or asks for business/work-email details. Never signs in.", strict: true,
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false },
  },
];

// ---------------------------------------------------------------- run

export async function runAgent(rawQuery: string, deps: RunDeps): Promise<RunOutcome> {
  const now = deps.now ?? Date.now;
  const limits = { ...DEFAULT_BUDGET, ...deps.budget };
  const budget = new Budget(limits, now);
  const fetcher = deps.fetcher ?? safeFetch;
  const tb = new Toolbox(budget, fetcher, deps.searcher, () => new Date(now()));
  const runId = randomUUID();
  const query = rawQuery.trim().replace(/\s+/g, " ").slice(0, 80);
  const steps: StepEvent[] = [];
  const probes: ProbeResult[] = [];
  let consoleCheck: ConsoleCheck | null = null;
  const extraUrls: string[] = [];
  let stepStart = now();

  const emit = (step: string, status: StepEvent["status"], detail: string) => {
    const e: StepEvent = { step, status, detail: redactIds(detail), ms: now() - stepStart };
    if (status === "start") { stepStart = now(); e.ms = 0; }
    steps.push(e);
    deps.onEvent?.(e);
  };
  const trace = (status: RunTrace["status"], slug: string | null, appKey: string | null): RunTrace => ({
    id: runId, query, query_key: normKey(query), app_key: appKey, status, slug, steps,
    urls: [...new Set([...tb.log.filter((l) => l.tool !== "search").map((l) => l.input), ...extraUrls])],
    tool_calls: tb.log,
    tokens: { input: budget.inputTokens, output: budget.outputTokens, cache_read: budget.cacheReadTokens },
    ms: budget.elapsed(), model: deps.llm.model, created_at: now(),
  });
  const usage = (m: Anthropic.Beta.BetaMessage) => budget.addUsage(m.usage);
  const llmTimeout = (cap: number) => Math.max(1_000, Math.min(cap, budget.remainingMs()));

  if (query.length < 2) {
    emit("resolve", "error", NOT_FOUND_MESSAGE);
    const t = trace("not_found", null, null);
    await deps.store.saveRun(t);
    return { status: "not_found", slug: null, message: NOT_FOUND_MESSAGE, trace: t };
  }

  // Cache by normalised query.
  if (deps.useCache !== false) {
    const hit = await deps.store.findFresh({ query_key: normKey(query) }, now() - CACHE_MS);
    if (hit && !hit.guide.partial) {
      emit("cache", "done", `cached guide from ${new Date(hit.created_at).toISOString()}`);
      return { status: "cached", slug: hit.slug, guide: hit.guide, grade: computeGrade(hit.guide), trace: trace("done", hit.slug, hit.app_key) };
    }
  }

  // ---------------- resolve
  emit("resolve", "start", query);
  let resolution: Resolution;
  try {
    const hits = await tb.search(`${query} developer API OAuth`, 5).catch(() => []);
    const r = await deps.llm.parse({
      system: RESOLVE_SYSTEM,
      messages: [{ role: "user", content: `Query: ${JSON.stringify(query)}\n\nSearch results:\n${hits.length ? hits.map((h) => `- ${h.title} | ${h.url} | ${h.description.slice(0, 200)}`).join("\n") : "(none)"}` }],
      schema: ResolveSchema, effort: "low", maxTokens: 2_000, timeoutMs: llmTimeout(30_000),
    });
    usage(r.message);
    if (!r.parsed) throw new Error("resolve returned no JSON");
    resolution = r.parsed;
  } catch (e) {
    emit("resolve", "error", (e as Error).message);
    const t = trace("error", null, null);
    await deps.store.saveRun(t);
    return { status: "error", slug: null, message: (e as Error).message, trace: t };
  }
  if (!resolution.is_real_app) {
    emit("resolve", "done", `${NOT_FOUND_MESSAGE}: ${resolution.reason}`);
    const t = trace("not_found", null, null);
    await deps.store.saveRun(t);
    return { status: "not_found", slug: null, message: NOT_FOUND_MESSAGE, trace: t };
  }
  const appKey = normKey(resolution.app_name);
  emit("resolve", "done", `${resolution.app_name} (${resolution.homepage ?? "no homepage"})`);

  if (deps.useCache !== false) {
    const hit = await deps.store.findFresh({ app_key: appKey }, now() - CACHE_MS);
    if (hit && !hit.guide.partial) {
      emit("cache", "done", `cached guide for ${resolution.app_name} from ${new Date(hit.created_at).toISOString()}`);
      const t = trace("done", hit.slug, appKey);
      await deps.store.saveRun(t);
      return { status: "cached", slug: hit.slug, guide: hit.guide, grade: computeGrade(hit.guide), trace: t };
    }
  }

  // ---------------- discover
  emit("discover", "start", "Composio toolkit page, then the provider's docs");
  let stopped: string | null = null;
  const composio: { composio: Guide["composio"]; tried: string[] } = await checkComposio(resolution.composio_slug_guesses.length ? resolution.composio_slug_guesses : [resolution.app_name], fetcher, () => new Date(now()), () => budget.takePage())
    .catch((e: Error) => { if (e instanceof BudgetExceeded) stopped = e.message; return { composio: { managed_oauth: { value: false, evidence: { kind: "uncertain" as const, note: `Composio check failed: ${e.message}` } } }, tried: [] as string[] }; });
  extraUrls.push(...composio.tried);
  emit("discover", "info", composio.composio.toolkit_slug
    ? `Composio toolkit "${composio.composio.toolkit_slug}": managed OAuth ${composio.composio.managed_oauth.value ? "available" : "not available (bring your own app)"}`
    : "no Composio toolkit page found");

  const discoverDeadline = budget.start + limits.ms * 0.55;
  const messages: Anthropic.Beta.BetaMessageParam[] = [{
    role: "user",
    content: `App: ${resolution.app_name}\nHomepage: ${resolution.homepage ?? "unknown"}\nDeveloper docs: ${resolution.developer_docs_url ?? "unknown"}\nLikely OAuth hosts: ${resolution.oauth_hosts.join(", ") || "unknown"}\nComposio: ${composio.composio.toolkit_slug ? `toolkit ${composio.composio.toolkit_slug}, managed OAuth ${composio.composio.managed_oauth.value ? "yes" : "no"}` : "no toolkit page found"}\n\nResearch it.`,
  }];
  const runTool = async (b: Anthropic.Beta.BetaToolUseBlock): Promise<string> => {
    const input = b.input as Record<string, string | null>;
    switch (b.name) {
      case "search": return JSON.stringify(await tb.search(String(input.query ?? "")));
      case "fetch_page": {
        const p = await tb.fetchPage(String(input.url ?? ""));
        return `URL: ${p.finalUrl}\nHTTP ${p.status}${p.truncated ? " (truncated)" : ""}\n\n${p.text}`;
      }
      case "probe_oauth": {
        const r = await tb.probeOAuth(String(input.domain_or_issuer ?? ""), input.authorize_url);
        probes.push(r);
        return JSON.stringify(r);
      }
      case "check_console": {
        const c = await tb.checkConsole(String(input.url ?? ""));
        consoleCheck ??= c;
        return JSON.stringify(c);
      }
      default: throw new Error(`unknown tool ${b.name}`);
    }
  };
  try {
    for (let turn = 0; turn < 10 && !stopped; turn++) {
      if (now() > discoverDeadline) { stopped = "discover time slice used"; break; }
      budget.checkTokens();
      const m = await deps.llm.turn({ system: DISCOVER_SYSTEM, messages, tools: TOOLS, effort: "low", maxTokens: 4_000, timeoutMs: llmTimeout(Math.max(5_000, discoverDeadline - now())) });
      usage(m);
      messages.push({ role: "assistant", content: m.content });
      const uses = m.content.filter((c): c is Anthropic.Beta.BetaToolUseBlock => c.type === "tool_use");
      if (m.stop_reason !== "tool_use" || uses.length === 0) break;
      const results = await Promise.all(uses.map(async (u): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        try {
          return { type: "tool_result", tool_use_id: u.id, content: await runTool(u) };
        } catch (e) {
          if (e instanceof BudgetExceeded) stopped = e.message;
          return { type: "tool_result", tool_use_id: u.id, is_error: true, content: e instanceof BudgetExceeded ? `${e.message}: stop calling tools.` : `error: ${(e as Error).message}` };
        }
      }));
      messages.push({ role: "user", content: results });
      emit("discover", "info", uses.map((u) => `${u.name}(${Object.values(u.input as object).filter(Boolean).join(", ")})`).join("; "));
    }
  } catch (e) {
    stopped = e instanceof BudgetExceeded ? e.message : `discover failed: ${(e as Error).message}`;
  }
  emit("discover", stopped ? "error" : "done", `${tb.pages.size ? new Set([...tb.pages.values()].map((p) => p.url)).size : 0} pages read${stopped ? `; stopped: ${stopped}` : ""}`);

  // ---------------- probe (deterministic fallback when the model didn't probe)
  emit("probe", "start", "OAuth discovery + authorize endpoint with a dummy client");
  if (probes.length === 0) {
    for (const host of resolution.oauth_hosts.slice(0, 2)) {
      try {
        const r = await tb.probeOAuth(host);
        probes.push(r);
        if (r.metadata || r.authorize) break;
      } catch (e) {
        if (e instanceof BudgetExceeded) { stopped ??= e.message; break; }
      }
    }
  }
  emit("probe", probes.length ? "done" : "skip", probes.length
    ? probes.map((p) => `${p.target}: ${p.metadata ? "discovery found" : "no discovery doc"}, authorize ${p.authorize ? (p.authorize.status ?? p.authorize.error) : "not probed"}`).join("; ")
    : "no OAuth host to probe");

  // ---------------- extract
  const generated: Guide["generated"] = { by: "agent", model: deps.llm.model, at: new Date(now()).toISOString(), run_id: runId };
  const ctx: MapContext = { slug: slugify(resolution.app_name), resolution, composio: composio.composio, pages: tb.pages.values(), probes, consoleCheck, generated };
  emit("extract", "start", "draft guide JSON");
  let guide: Guide | null = null;
  let downgrades: Downgrade[] = [];
  let lastExtractError: string | null = null;
  const seen = new Set<string>();
  const sources = [...tb.pages.values()].filter((p) => !seen.has(p.url) && seen.add(p.url))
    .map((p) => `<source url="${p.url}" status="${p.status}">\n${p.text}\n</source>`).join("\n\n");
  const notes = messages.slice(1).flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content : []))
    .filter((c): c is Anthropic.Beta.BetaTextBlock => (c as { type: string }).type === "text").map((c) => c.text).join("\n");
  const extractMsgs: Anthropic.Beta.BetaMessageParam[] = [{
    role: "user",
    content: `App: ${resolution.app_name}\nComposio: ${JSON.stringify(composio.composio)}\nProbe results (code adds these as tested evidence; don't restate them as sourced): ${JSON.stringify(probes).slice(0, 4_000)}\nConsole check: ${JSON.stringify(consoleCheck)}\nResearcher notes: ${notes.slice(0, 3_000) || "(none)"}\n\n${sources || "(no pages were fetched: every claim must be uncertain)"}`,
  }];
  for (let attempt = 1; attempt <= 2 && !guide; attempt++) {
    if (budget.remainingMs() < 5_000) { stopped ??= "budget exceeded: time"; budget.exceeded.push("time"); break; }
    try {
      budget.checkTokens();
      const r = await deps.llm.parse({ system: EXTRACT_SYSTEM, messages: extractMsgs, schema: DraftSchema, effort: "medium", maxTokens: 16_000, timeoutMs: llmTimeout(60_000) });
      usage(r.message);
      if (!r.parsed) throw new Error("no JSON returned");
      const mapped = draftToGuide(r.parsed, ctx);
      const v = Guide.safeParse(mapped.guide);
      if (!v.success) throw new Error(`Guide validation: ${v.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      if (mapped.unbackedClosed && attempt === 1) throw new Error("public_third_party_oauth is false but its evidence.source_url is not one of the fetched <source> urls. Cite the fetched page that shows there is no public third-party OAuth (kind sourced with a verbatim quote, or uncertain with that page as source_url).");
      guide = v.data;
      downgrades = mapped.downgrades;
      if (mapped.unbackedClosed) { stopped ??= "no-public-OAuth claim not backed by a fetched page"; emit("extract", "error", "grade E is not backed by any fetched page: guide marked partial"); }
    } catch (e) {
      if (e instanceof BudgetExceeded) { stopped ??= e.message; break; }
      lastExtractError = (e as Error).message.slice(0, 300);
      emit("extract", "error", `attempt ${attempt}: ${lastExtractError}`);
      extractMsgs.push({ role: "assistant", content: "(previous output rejected)" }, { role: "user", content: `Your previous output was rejected: ${(e as Error).message.slice(0, 500)}. Output the full JSON again, fixing that.` });
    }
  }
  if (!guide) {
    // No guide and no grade: placeholder values must never reach the grader.
    const reason = redactIds(`extraction failed: ${lastExtractError ?? stopped ?? "no valid JSON"}`);
    emit("extract", "error", reason);
    emit("grade", "skip", `${FAILED_MESSAGE}: not graded`);
    const t = trace("failed", null, appKey);
    t.reason = reason;
    await deps.store.saveRun(t);
    return { status: "failed", slug: null, message: FAILED_MESSAGE, reason, trace: t };
  }
  if (downgrades.length) emit("extract", "info", `${downgrades.length} claims made uncertain before verify (${[...new Set(downgrades.map((d) => d.reason))].join("; ")})`);
  emit("extract", "done", `${guide.stages.length} stages, ${guide.scopes.length} scopes`);

  // ---------------- verify
  emit("verify", "start", "re-fetching every source_url");
  const report = await verifyGuide(guide, fetcher, { deadline: budget.start + limits.ms, now });
  extraUrls.push(...report.urls);
  if (report.skipped) { stopped ??= "budget exceeded: time (verify)"; if (!budget.exceeded.includes("time")) budget.exceeded.push("time"); }
  emit("verify", "done", `${report.checked} sourced claims checked on ${report.urls.length} URLs: ${report.found} found, ${report.downgraded.length} downgraded${report.skipped ? `, ${report.skipped} not re-fetched in time` : ""}`);

  // ---------------- grade
  if (stopped) guide.partial = true;
  const grade = computeGrade(guide);
  emit("grade", "done", `${grade.grade}: ${grade.reason}`);

  // ---------------- save
  const status = guide.partial ? "partial" : "done";
  await deps.store.saveGuide({ slug: guide.slug, app_key: appKey, guide, created_at: now() });
  emit("save", "done", `${guide.slug}${guide.partial ? " (partial)" : ""}`);
  const t = trace(status, guide.slug, appKey);
  await deps.store.saveRun(t);
  return { status, slug: guide.slug, guide, grade, verify: report, downgrades, trace: t };
}
