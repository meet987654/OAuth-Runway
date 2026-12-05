import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { Guide } from "@/lib/schema";
import { ResolveSchema, SECTIONS, type Resolution, type SectionName, type SectionOut } from "@/lib/agent/draft";
import { extractPassages, isOfficial, numberPassages, officialDomains, pickPages, registrableDomain, resolveCites, searchQueries, splitSentences } from "@/lib/agent/discover";
import { ModelOutputError, ModelRateLimitError, type Llm, type ParseParams } from "@/lib/agent/llm";
import { safeFetch, type Transport, type TransportRequest } from "@/lib/agent/net";
import { FAILED_MESSAGE, NOT_FOUND_MESSAGE, runAgent } from "@/lib/agent/pipeline";
import { NO_SOURCED_INFO, NOT_GRADED_REVIEW, NOT_GRADED_SETUP } from "@/lib/agent/draft";
import { NOT_SUPPORTED, SupportSchema, quoteDurations, waitSupported } from "@/lib/agent/support";
import { cleanText } from "@/lib/text";
import { RateLimiter } from "@/lib/agent/ratelimit";
import { memoryStore } from "@/lib/agent/store";
import { Budget, DEFAULT_BUDGET, PROBE_CLIENT_ID, Toolbox, type Fetcher, type SearchHit } from "@/lib/agent/tools";
import { QUOTE_NOT_FOUND, verifyGuide } from "@/lib/agent/verify";
import { resultHeadline } from "@/lib/ui/result";
import { computeGrade, gradeRange } from "@/lib/grade";
import { groqLlm, TokenBucket } from "@/lib/agent/groq";
import { resetLiveQuota } from "@/lib/agent/quota";

// ---------------------------------------------------------------- fakes

const DOCS = "https://developers.acme.test/oauth";
const REVIEW = "https://developers.acme.test/review";
const DOCS_HTML = `<html><body><h1>OAuth</h1><p>Create an app in the Acme developer console to get a client ID.</p><p>Public apps must pass App Review before other workspaces can install them.</p><p>Requested scopes are shown on the consent screen.</p><p>Payment facility is not available in your region yet.</p><p>This process usually takes around two weeks.</p><p>Before listing, an application undergoes a complete review to ensure the integrity, validity, and functionality of the application.</p></body></html>`;

function fakeFetcher(pages: Record<string, { status?: number; body: string; type?: string }>) {
  const calls: string[] = [];
  const f: Fetcher = async (url) => {
    calls.push(url);
    const p = pages[url];
    if (!p) return { status: 404, finalUrl: url, hops: [url], contentType: "text/html", body: "<p>not found</p>", truncated: false };
    return { status: p.status ?? 200, finalUrl: url, hops: [url], contentType: p.type ?? "text/html", body: p.body, truncated: false };
  };
  return { f, calls };
}

const resolution = (over: Partial<Resolution> = {}): Resolution => ({
  is_real_app: true, reason: "known product", app_name: "Acme", homepage: "https://acme.test/", developer_docs_url: DOCS,
  developer_console_url: null, docs_hosts: [], review_hosts: [], official_domains: ["acme.test"], oauth_hosts: ["auth.acme.test"], composio_slug_guesses: ["acme"], ...over,
});

// Sentence ids on DOCS: P1.S1 "OAuth", P1.S2 registration, P1.S3 review, P1.S4 consent screen, P1.S5 payment/region,
// P1.S6 "around two weeks", P1.S7 "Before listing, … complete review …" (Zoho's wording).
const cites = (...ids: string[]) => ({ evidence_kind: "sourced" as const, cite_ids: ids, note: null });
const unc = (note: string, ...ids: string[]) => ({ evidence_kind: "uncertain" as const, cite_ids: ids, note });
const REG_QUOTE = "Create an app in the Acme developer console to get a client ID.";
const REVIEW_QUOTE = "Public apps must pass App Review before other workspaces can install them.";

const sections = (): SectionOut => ({
  setup: {
    public_third_party_oauth: { value: true, ...cites("P1.S2") },
    stages: [{ key: "register", title: "Register an OAuth app", who: "you", optional: false, hours_lo: 0.25, hours_hi: 0.5,
      wait: { days_lo: null, days_hi: null, max_only: false, ...unc("instant") },
      steps: [{ text: "Create the app", url: DOCS, ...cites("P1.S2") }] }],
    you_do: [{ step: "Create the app", url: DOCS }],
  },
  scopes: { scopes: [{ name: "read", purpose: "read data", tier: "basic", triggers_review: false, ...unc("consent screen lists scopes", "P1.S4") }] },
  review_gate: {
    required_for_production: { value: true, ...cites("P1.S3") },
    kind: { value: "app_review", ...cites("P1.S3") },
  },
  review_details: {
    security_assessment: { value: false, ...unc("not mentioned") },
    paid_tier_required: { value: null, ...unc("not mentioned") },
    test_mode_user_cap: { value: null, ...unc("not mentioned") },
    stages: [{ key: "review", title: "App Review", who: "provider", optional: false, hours_lo: 2, hours_hi: 4, wait: { days_lo: null, days_hi: null, max_only: false, ...unc("wait not stated") } }],
    provider_email_draft: null,
  },
  limits: { requirements: [], gotchas: [], blockers: [] },
});

const msg = (): Anthropic.Beta.BetaMessage =>
  ({ id: "m", type: "message", role: "assistant", model: "fake", content: [], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) as unknown as Anthropic.Beta.BetaMessage;

type Reply = unknown | Error;
/** Scripted model. Each section gets a queue of replies (an Error is thrown); the last one repeats. */
type SupportIn = { id: string; claim: string; quote: string };
/** Scripted model. Support checks answer supports=true unless `support` says otherwise. */
function fakeLlm(opts: { resolve?: Resolution; sections?: Partial<Record<SectionName, Reply[]>>; onCall?: (p: ParseParams<unknown>) => void; support?: (x: SupportIn) => { supports: boolean; reason: string } } = {}) {
  const calls: { name: string; chars: number }[] = [];
  const supportSeen: SupportIn[] = [];
  const base = sections();
  const queues = Object.fromEntries((Object.keys(SECTIONS) as SectionName[]).map((k) => [k, [...(opts.sections?.[k] ?? [base[k]])]])) as Record<SectionName, Reply[]>;
  const llm: Llm = {
    model: "fake-model",
    async parse(p) {
      opts.onCall?.(p as ParseParams<unknown>);
      const chars = JSON.stringify(p.messages).length;
      if (p.schema === (SupportSchema as unknown)) {
        const items = JSON.parse(String(p.messages[0]!.content)) as SupportIn[];
        calls.push({ name: "support", chars });
        supportSeen.push(...items);
        return { parsed: { results: items.map((x) => ({ id: x.id, ...(opts.support?.(x) ?? { supports: true, reason: "states it" }) })) } as never, message: msg() };
      }
      if (p.schema === (ResolveSchema as unknown)) {
        calls.push({ name: "resolve", chars });
        return { parsed: (opts.resolve ?? resolution()) as never, message: msg() };
      }
      const name = (Object.keys(SECTIONS) as SectionName[]).find((k) => p.schema === (SECTIONS[k] as unknown))!;
      calls.push({ name, chars });
      const q = queues[name];
      const r = q.length > 1 ? q.shift() : q[0];
      if (r instanceof Error) throw r;
      return { parsed: structuredClone(r) as never, message: msg() };
    },
  };
  return { llm, calls, supportSeen, count: (n: string) => calls.filter((c) => c.name === n).length };
}

const basePages = {
  [DOCS]: { body: DOCS_HTML },
  "https://docs.composio.dev/toolkits/acme": { body: "<h1>Acme</h1><p>API key auth only</p>" },
};
const run = (llm: Llm, extra: Partial<Parameters<typeof runAgent>[1]> = {}) =>
  runAgent("Acme", { models: { resolve: llm, extract: llm }, store: memoryStore(), fetcher: fakeFetcher(basePages).f, ...extra });

// ---------------------------------------------------------------- discovery

describe("deterministic discovery", () => {
  it("uses five fixed queries (+1 for resolve = 6 searches), review-gate queries early", () => {
    expect(searchQueries("Pipedrive")).toEqual([
      "Pipedrive OAuth app register", "Pipedrive app review OR verification OR marketplace", "Pipedrive OAuth scopes",
      "Pipedrive app approval process public app", "Pipedrive API rate limits",
    ]);
    expect(DEFAULT_BUDGET.searches).toBe(6);
  });

  it("marketplace / partner / app-directory hosts from resolve count as official", () => {
    const d = officialDomains(resolution({ homepage: "https://www.zoho.com/crm/", developer_docs_url: null, official_domains: [], oauth_hosts: [], review_hosts: ["marketplace.zoho.com", "acme.zendesk.com"] }));
    expect(isOfficial("https://marketplace.zoho.com/app/crm/publish", d)).toBe(true);
    expect(isOfficial("https://acme.zendesk.com/hc/app-review", d)).toBe(true); // shared hosting: exact host
    expect(isOfficial("https://other.zendesk.com/hc", d)).toBe(false);
  });

  it("docs hosts from resolve count as official, exactly (pipedrive.readme.io)", () => {
    const d = officialDomains(resolution({ homepage: "https://www.pipedrive.com/", developer_docs_url: null, official_domains: ["pipedrive.com"], oauth_hosts: [], docs_hosts: ["pipedrive.readme.io", "developers.pipedrive.com"] }));
    expect(d.sort()).toEqual(["pipedrive.com", "pipedrive.readme.io"]);
    expect(isOfficial("https://pipedrive.readme.io/docs/marketplace-app-approval", d)).toBe(true);
    expect(isOfficial("https://other.readme.io/docs", d)).toBe(false);
  });

  it("shared hosting: only the exact hostname from resolve is official, never the whole platform domain", () => {
    const r = resolution({ homepage: "https://www.pipedrive.com/", developer_docs_url: "https://pipedrive.readme.io/docs/marketplace-oauth-authorization", official_domains: ["pipedrive.com", "readme.io"], oauth_hosts: [] });
    const d = officialDomains(r);
    expect(d).toContain("pipedrive.readme.io");
    expect(d).not.toContain("readme.io");
    expect(isOfficial("https://pipedrive.readme.io/docs/x", d)).toBe(true);
    expect(isOfficial("https://evilcorp.readme.io/docs/x", d)).toBe(false);
    expect(isOfficial("https://api.pipedrive.readme.io/x", d)).toBe(false); // exact host only
    expect(isOfficial("https://developers.pipedrive.com/x", d)).toBe(true); // normal domains still match subdomains
    for (const host of ["acme.gitbook.io", "acme.notion.site", "acme.github.io", "acme.zendesk.com", "acme.intercom.help", "acme.helpscoutdocs.com", "acme.webflow.io", "acme.vercel.app"]) {
      const dd = officialDomains(resolution({ homepage: `https://${host}/`, developer_docs_url: null, official_domains: [], oauth_hosts: [] }));
      expect(dd).toEqual([host]);
      expect(isOfficial(`https://other-${host}/`, dd)).toBe(false);
    }
  });

  it("keeps only official domains plus docs.composio.dev, capped, docs URL first", () => {
    const r = resolution({ homepage: "https://www.zoho.com/crm/", developer_docs_url: "https://www.zoho.com/crm/developer/docs/api/v8/oauth-overview.html", official_domains: ["zoho.com"], oauth_hosts: ["accounts.zoho.com", "accounts.zoho.eu"] });
    expect(officialDomains(r).sort()).toEqual(["zoho.com", "zoho.eu"]);
    const hit = (url: string): SearchHit => ({ title: "", url, description: "" });
    const results = [
      [hit("https://www.zoho.com/crm/developer/docs/api/v8/register-client.html"), hit("https://stackoverflow.com/q/1"), hit("https://medium.com/x")],
      [hit("https://www.zoho.com/crm/developer/docs/api/v8/scopes.html"), hit("https://docs.composio.dev/toolkits/zoho")],
      [hit("https://marketplace.zoho.com/app/crm"), hit("https://evilzoho.com/fake")],
      [hit("https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html"), hit("https://help.zoho.com/portal/en/kb/crm/limits")],
    ];
    const { picked, dropped } = pickPages(r, results, 6);
    expect(picked).toHaveLength(6);
    expect(pickPages(r, results).picked).toHaveLength(7); // default cap 8: all 7 official URLs
    expect(picked[0]).toBe(r.developer_docs_url);
    expect(picked).toContain("https://docs.composio.dev/toolkits/zoho");
    expect(picked.every((u) => isOfficial(u, officialDomains(r)))).toBe(true);
    expect(dropped).toEqual(expect.arrayContaining(["https://stackoverflow.com/q/1", "https://medium.com/x", "https://evilzoho.com/fake"]));
  });

  it("registrableDomain handles two-part suffixes", () => {
    expect(registrableDomain("accounts.zoho.com.au")).toBe("zoho.com.au");
    expect(registrableDomain("developers.pipedrive.com")).toBe("pipedrive.com");
  });

  it("extracts verbatim passages around OAuth terms, capped per page", () => {
    const text = ["Welcome", "Pricing table", "To get a client ID, register your app.", "Redirect URIs must use HTTPS.", "Footer", "Careers", ...Array(400).fill("The access token expires after one hour and must be refreshed.")].join("\n");
    const ps = extractPassages({ url: DOCS, finalUrl: DOCS, status: 200, text, fetched_at: "", truncated: false }, 2_000);
    expect(ps[0]!.text.split("\n")).toEqual(expect.arrayContaining(["To get a client ID, register your app.", "Redirect URIs must use HTTPS."]));
    expect(ps[0]!.text).not.toContain("Welcome");
    expect(ps.reduce((a, p) => a + p.text.length, 0)).toBeLessThanOrEqual(2_000);
    for (const p of ps) for (const line of p.text.split("\n")) expect(text.split("\n")).toContain(line); // verbatim lines only
  });

  it("fetches only official pages found by search", async () => {
    const { f, calls } = fakeFetcher(basePages);
    const searcher = async (q: string): Promise<SearchHit[]> => (q.includes("scopes") ? [{ title: "", url: "https://blog.example.org/acme-scopes", description: "" }, { title: "", url: REVIEW, description: "" }] : []);
    await run(fakeLlm().llm, { fetcher: f, searcher });
    expect(calls).toContain(REVIEW);
    expect(calls).not.toContain("https://blog.example.org/acme-scopes");
  });
});

// ---------------------------------------------------------------- verifier and evidence rules

describe("verifier", () => {
  it("verifies selected quotes on re-fetch, and downgrades one that's gone from the page", async () => {
    let n = 0;
    const changing: Fetcher = async (url) => {
      const f = fakeFetcher(basePages).f;
      if (url !== DOCS) return f(url);
      n++;
      // Second fetch of DOCS (the verifier's) no longer has the review sentence.
      return { status: 200, finalUrl: url, hops: [url], contentType: "text/html", body: n === 1 ? DOCS_HTML : DOCS_HTML.replace(REVIEW_QUOTE, "Apps are reviewed."), truncated: false };
    };
    const out = await run(fakeLlm().llm, { fetcher: changing });
    const g = out.guide!;
    expect(g.stages[0]!.steps[0]!.evidence).toMatchObject({ kind: "sourced", verified: true, quote: REG_QUOTE, source_url: DOCS });
    expect(g.review.required_for_production.evidence).toMatchObject({ kind: "uncertain", verified: false, note: QUOTE_NOT_FOUND });
    expect(out.verify!.downgraded).toEqual([{ url: DOCS, quote: REVIEW_QUOTE }, { url: DOCS, quote: REVIEW_QUOTE }]);
    expect(Guide.safeParse(g).success).toBe(true);
  });

  it("all selected quotes are found when the page is unchanged", async () => {
    const out = await run(fakeLlm().llm);
    expect(out.verify!.downgraded).toEqual([]);
    expect(out.verify!.found).toBe(out.verify!.checked);
    expect(out.status).toBe("done");
  });

  it("downgrades every quote when the page fails on re-fetch", async () => {
    const g = (await run(fakeLlm().llm)).guide!;
    const r = await verifyGuide(structuredClone(g), fakeFetcher({ [DOCS]: { status: 500, body: "" } }).f, { deadline: Infinity });
    expect(r.found).toBe(0);
  });

  it("never lets the model produce tested evidence; effort is an estimate", async () => {
    const g = (await run(fakeLlm().llm)).guide!;
    expect(g.stages[0]!.active_hours.evidence).toMatchObject({ kind: "uncertain", estimate: true });
    const tested = JSON.stringify(g).match(/"kind":"tested"/g) ?? [];
    expect(tested.length).toBe(g.agent_checks.length + g.gotchas.filter((x) => x.evidence.kind === "tested").length);
  });
});

// ---------------------------------------------------------------- selected quotes

describe("selected quotes (cite ids, never written)", () => {
  const page = { url: DOCS, finalUrl: DOCS, status: 200, fetched_at: "", truncated: false,
    text: "Intro line.\nOAuth apps need a client ID. Register it in the console! Then set the redirect URI.\nTokens expire after 1 hour. Refresh tokens don't expire." };
  const numbered = numberPassages(extractPassages(page));

  it("numbers sentences; each sentence is exact source text", () => {
    const ids = numbered.flatMap((p) => p.sentences.map((x) => [x.id, x.text]));
    expect(ids).toEqual([
      ["P1.S1", "Intro line."], ["P1.S2", "OAuth apps need a client ID."], ["P1.S3", "Register it in the console!"],
      ["P1.S4", "Then set the redirect URI."], ["P1.S5", "Tokens expire after 1 hour."], ["P1.S6", "Refresh tokens don't expire."],
    ]);
    for (const p of numbered) for (const x of p.sentences) expect(p.text.slice(x.start, x.end)).toBe(x.text);
  });

  it("the quote equals the exact source text of the cited sentences, source_url from the passage's page", () => {
    expect(resolveCites(["P1.S2", "P1.S3"], numbered)).toEqual({ ok: true, url: DOCS, quote: "OAuth apps need a client ID. Register it in the console!", ids: ["P1.S2", "P1.S3"] });
    expect(resolveCites(["P1.S4", "P1.S5"], numbered)).toMatchObject({ ok: true, quote: "Then set the redirect URI.\nTokens expire after 1 hour." });
  });

  it("a made-up id is rejected", () => {
    expect(resolveCites(["P9.S9"], numbered)).toEqual({ ok: false, reason: "unknown cite id P9.S9" });
    expect(resolveCites(["P1.S2", "P1.S99"], numbered)).toMatchObject({ ok: false });
    expect(resolveCites([], numbered)).toMatchObject({ ok: false, reason: "no cite_ids" });
  });

  it("no quote ever contains text the passage doesn't (every combination of ids)", () => {
    const all = numbered.flatMap((p) => p.sentences.map((x) => x.id));
    for (const a of all) for (const b of all) for (const c of [[a], [a, b], [b, a]]) {
      const r = resolveCites(c, numbered);
      expect(r.ok).toBe(true);
      if (r.ok) expect(numbered[0]!.text.includes(r.quote)).toBe(true);
    }
  });

  it("splitSentences keeps offsets into the original text", () => {
    const t = "  A b.  C d?\nE f";
    expect(splitSentences(t).map((x) => t.slice(x.start, x.end))).toEqual(["A b.", "C d?", "E f"]);
  });

  it("in a run: a sourced claim citing a made-up id becomes uncertain (rejected citation)", async () => {
    const gate = { ...sections().review_gate, required_for_production: { value: true, ...cites("P7.S3") } };
    const out = await run(fakeLlm({ sections: { review_gate: [gate] } }).llm);
    expect(out.guide!.review.required_for_production.evidence).toMatchObject({ kind: "uncertain" });
    expect(out.guide!.review.required_for_production.evidence.note).toMatch(/rejected citation \(unknown cite id P7.S3\)/);
    expect(out.guide!.review.required_for_production.evidence.quote).toBeUndefined();
  });
});

// ---------------------------------------------------------------- sourced-only lists

describe("sourced-only lists", () => {
  it("Netflix case: invented scopes and gotchas with no fetched source are dropped; empty lists get one uncertain placeholder", async () => {
    const invented = (note: string) => ({ evidence_kind: "uncertain" as const, cite_ids: [], note });
    const scopes = { scopes: ["user_profile_read", "watch_history_write", "playback_control"].map((name) => ({ name, purpose: "p", tier: "basic" as const, triggers_review: null, ...invented("No source passage provided; scope inferred as typical for Netflix integrations") })) };
    const limits = {
      requirements: [{ value: "Netflix partner account", ...invented("typical") }],
      gotchas: [{ value: "Access tokens expire after a short period (usually 1 hour).", ...invented("not stated") }, { value: "Made-up id", ...cites("P42.S1") }],
      blockers: [{ symptom: "401", cause: "expired token", fix: "refresh", ...invented("typical") }],
    };
    const out = await run(fakeLlm({ sections: { scopes: [scopes], limits: [limits] } }).llm);
    const g = out.guide!;
    expect(g.scopes).toEqual([{ name: "(none sourced)", purpose: NO_SOURCED_INFO, tier: "basic", triggers_review: { value: false, evidence: { kind: "uncertain", note: NO_SOURCED_INFO } } }]);
    expect(g.gotchas.filter((x) => x.evidence.kind !== "tested")).toEqual([{ value: NO_SOURCED_INFO, evidence: { kind: "uncertain", note: NO_SOURCED_INFO } }]);
    expect(g.requirements).toEqual([{ value: NO_SOURCED_INFO, evidence: { kind: "uncertain", note: NO_SOURCED_INFO } }]);
    expect(g.blockers).toEqual([{ symptom: NO_SOURCED_INFO, cause: "", fix: "", evidence: { kind: "uncertain", note: NO_SOURCED_INFO } }]);
    expect(JSON.stringify(g)).not.toMatch(/watch_history_write|playback_control|usually 1 hour/);
    expect(out.trace.steps.some((s) => /dropped 7 list items with no fetched source/.test(s.detail))).toBe(true);
  });

  it("keeps a list item whose cite resolves to a fetched page (sourced or uncertain)", async () => {
    const limits = { requirements: [], blockers: [], gotchas: [{ value: "Apps need review.", ...cites("P1.S3") }, { value: "Consent shows scopes.", ...unc("related", "P1.S4") }] };
    const g = (await run(fakeLlm({ sections: { limits: [limits] } }).llm)).guide!;
    expect(g.gotchas.filter((x) => x.evidence.kind !== "tested").map((x) => [x.value, x.evidence.kind, x.evidence.source_url])).toEqual([
      ["Apps need review.", "sourced", DOCS], ["Consent shows scopes.", "uncertain", DOCS],
    ]);
  });
});

// ---------------------------------------------------------------- JS fallback

describe("JS-rendered fallback", () => {
  it("a page with 0 passages is re-fetched once through the scraper; the verifier re-checks it through the scraper too", async () => {
    const SPA = "https://developers.acme.test/spa";
    const pages = { ...basePages, [DOCS]: { body: "<html><body><div id=root></div></body></html>" } };
    const scraperCalls: string[] = [];
    const scraper: Fetcher = async (url) => {
      scraperCalls.push(url);
      return { status: 200, finalUrl: url, hops: [url], contentType: "text/markdown; via=firecrawl-scrape", body: `# OAuth\n\n${REG_QUOTE}\n\n${REVIEW_QUOTE}\n\nRequested scopes are shown on the consent screen.`, truncated: false };
    };
    const { f, calls } = fakeFetcher(pages);
    const out = await run(fakeLlm().llm, { fetcher: f, scraper });
    expect(scraperCalls.filter((u) => u === DOCS)).toHaveLength(2); // discovery + verify
    expect(calls.filter((u) => u === DOCS)).toHaveLength(1); // plain fetch only once
    expect(out.guide!.stages[0]!.steps[0]!.evidence).toMatchObject({ kind: "sourced", verified: true, quote: REG_QUOTE });
    expect(out.trace.steps.some((s) => /JS-rendered re-fetch: HTTP 200, 1 passages/.test(s.detail))).toBe(true);
    expect(out.trace.tool_calls.some((t) => t.tool === "fetch_page_js" && t.input === DOCS)).toBe(true);
    expect(SPA).toBeTruthy();
  });

  it("without a scraper, says so and carries on", async () => {
    const pages = { ...basePages, [DOCS]: { body: "<html><body><div id=root></div></body></html>" } };
    const out = await run(fakeLlm().llm, { fetcher: fakeFetcher(pages).f });
    expect(out.trace.steps.some((s) => /gave 0 passages; no JS-rendering fetcher configured/.test(s.detail))).toBe(true);
  });
});

// ---------------------------------------------------------------- sectioned extraction

describe("sectioned extraction", () => {
  it("makes five section calls (review split into gate + details) and builds claims from flat fields", async () => {
    const f = fakeLlm();
    const out = await run(f.llm);
    expect(["review_gate", "setup", "review_details", "scopes", "limits"].map(f.count)).toEqual([1, 1, 1, 1, 1]);
    const g = out.guide!;
    expect(g.stages.map((s) => [s.id, s.phase])).toEqual([["register", "first_connection"], ["review", "production"]]);
    expect(g.review.required_for_production).toMatchObject({ value: true, evidence: { kind: "sourced", quote: REVIEW_QUOTE, source_url: DOCS } });
    // null = unknown: a stated default with uncertain evidence, never sourced
    expect(g.review.paid_tier_required).toMatchObject({ value: false, evidence: { kind: "uncertain", note: "unknown: not mentioned" } });
    expect(out.grade).toBeDefined();
    expect(out.not_graded).toBeUndefined();
  });

  it("output_parse_failed: retries that section once with a shorter prompt, then succeeds", async () => {
    const f = fakeLlm({ sections: { scopes: [new ModelOutputError("Groq 400 output_parse_failed"), sections().scopes] } });
    const out = await run(f.llm);
    const scopeCalls = f.calls.filter((c) => c.name === "scopes");
    expect(scopeCalls).toHaveLength(2);
    expect(scopeCalls[1]!.chars).toBeLessThanOrEqual(scopeCalls[0]!.chars);
    expect(out.status).toBe("done");
  });

  it("a section failing twice: other sections kept, its claims uncertain ('extraction failed: <reason>'), status partial, still graded", async () => {
    const f = fakeLlm({ sections: { review_details: [new ModelOutputError("Groq 400 json_validate_failed")] } });
    const out = await run(f.llm);
    expect(f.count("review_details")).toBe(2);
    expect(out.status).toBe("partial");
    const g = out.guide!;
    expect(g.sections_failed).toEqual([{ section: "review_details", reason: expect.stringMatching(/^model output could not be parsed after one retry/) }]);
    expect(g.review.security_assessment.evidence).toMatchObject({ kind: "uncertain", note: expect.stringMatching(/^extraction failed: model output could not be parsed/) });
    expect(g.review.required_for_production.evidence.kind).toBe("sourced"); // kept from review_gate
    expect(g.scopes[0]!.name).toBe("read");
    expect(out.grade).toBeDefined();
  });

  it("rate limit on a section: marked uncertain (\"model rate limit\"), no extra retry by the pipeline", async () => {
    const f = fakeLlm({ sections: { scopes: [new ModelRateLimitError("model rate limit: 429 twice")] } });
    const out = await run(f.llm);
    expect(f.count("scopes")).toBe(1);
    expect(out.guide!.sections_failed![0]).toMatchObject({ section: "scopes", reason: expect.stringMatching(/^model rate limit/) });
    expect(out.status).toBe("partial");
  });

  it("review_gate fails: guide kept as partial, 'Not graded: review requirements unknown', NO grade computed", async () => {
    const store = memoryStore();
    const f = fakeLlm({ sections: { review_gate: [new ModelOutputError("bad"), new ModelOutputError("bad again")] } });
    const out = await run(f.llm, { store });
    expect(f.count("review_gate")).toBe(2);
    expect(out.status).toBe("partial");
    expect(out.grade).toBeUndefined();
    expect(out.not_graded).toBe(NOT_GRADED_REVIEW);
    expect(out.guide!.not_graded).toBe("Not graded: review requirements unknown");
    expect(out.guide!.review.required_for_production.evidence.note).toMatch(/^extraction failed: /);
    expect(out.guide!.review.kind.evidence.note).toMatch(/^extraction failed: /);
    expect(out.guide!.stages.length).toBeGreaterThan(0); // setup kept
    expect(out.trace.steps.some((s) => s.step === "grade" && s.status === "done")).toBe(false);
    // setup is known, so the skip shows the range instead of only "Not graded"
    expect(out.trace.steps.find((s) => s.step === "grade" && s.status === "skip")!.detail).toMatch(/· review requirement unknown/);
    expect(store.guides.size).toBe(1);
  });

  it("review_gate answers unknown (null): not graded, never graded from the placeholder", async () => {
    const gate = { ...sections().review_gate, kind: { value: null, ...unc("passages don't say") } };
    const out = await run(fakeLlm({ sections: { review_gate: [gate] } }).llm);
    expect(out.grade).toBeUndefined();
    expect(out.not_graded).toBe(NOT_GRADED_REVIEW);
    expect(out.status).toBe("partial");
  });

  it("setup fails: not graded (no first-connection steps to grade)", async () => {
    const out = await run(fakeLlm({ sections: { setup: [new ModelOutputError("bad")] } }).llm);
    expect(out.grade).toBeUndefined();
    expect(out.not_graded).toBe(NOT_GRADED_SETUP);
  });

  it("every section fails: status failed, no guide, no grade, run saved with the reason", async () => {
    const store = memoryStore();
    const err = new ModelOutputError("bad");
    const f = fakeLlm({ sections: { setup: [err], scopes: [err], review_gate: [err], review_details: [err], limits: [err] } });
    const out = await run(f.llm, { store });
    expect(out.status).toBe("failed");
    expect(out.message).toBe(FAILED_MESSAGE);
    expect(out.reason).toMatch(/^extraction failed: every section failed/);
    expect(out.guide).toBeUndefined();
    expect(out.grade).toBeUndefined();
    expect(store.guides.size).toBe(0);
    expect(store.runs[0]).toMatchObject({ status: "failed", slug: null });
  });

  it("UI headline: failed -> 'Couldn't build a guide'; not graded -> the not-graded message, never a grade", () => {
    expect(resultHeadline({ failed: true, message: FAILED_MESSAGE, reason: "x" })).toBe("Couldn't build a guide");
    expect(resultHeadline({ slug: "acme", partial: true, not_graded: NOT_GRADED_REVIEW })).toBe("Not graded: review requirements unknown");
    expect(resultHeadline({ slug: "acme", grade: "D" })).toBe("Grade D");
    expect(resultHeadline({ error: "couldn't identify this app", not_found: true })).toBe("Couldn't identify this app");
  });

  it("bug 2: provider org/account ids are redacted from step log, trace, guide and failure reasons", async () => {
    const store = memoryStore();
    const leak = "Rate limit reached in organization `org_0fake0test0id00000000000` (acct_9f8e7d6c5b)";
    const f = fakeLlm({ sections: { review_gate: [new ModelRateLimitError(leak)] } });
    const out = await run(f.llm, { store });
    const all = JSON.stringify({ out: { ...out, trace: undefined }, runs: store.runs, guides: [...store.guides.values()] });
    expect(all).not.toMatch(/org_0fake|acct_9f8e/);
    expect(all).toContain("org_[redacted]");
  });
});

// ---------------------------------------------------------------- cited review gate

describe("review gate must be cited", () => {
  it("Zoho-style uncited gate (uncertain, model knowledge): not graded, with unknowns, page type and the provider email", async () => {
    const gate = {
      required_for_production: { value: true, ...unc("It is common for Zoho Marketplace apps to need approval before they can be used by customers outside the developer's org.") },
      kind: { value: "app_review" as const, ...unc("Zoho Marketplace typically requires an app review before public listing, but the provided sources do not explicitly say.") },
    };
    const out = await run(fakeLlm({ sections: { review_gate: [gate] } }).llm);
    const g = out.guide!;
    expect(out.grade).toBeUndefined();
    expect(out.not_graded).toBe(NOT_GRADED_REVIEW);
    expect(out.status).toBe("partial");
    expect(g.review.required_for_production.evidence.note).toMatch(/^unknown: not cited from a fetched page \(model said true\)/);
    expect(g.unknowns!.map((u) => u.field)).toEqual(["review.required_for_production", "review.kind"]);
    expect(g.unknowns![0]!.confirm_with).toMatch(/app review \/ marketplace publishing policy page/);
    for (const u of g.unknowns!) expect(g.provider_email_draft).toContain(u.question);
    expect(g.provider_email_draft).toMatch(/^Subject: OAuth app requirements for Acme/);
  });

  it("sourced but without cite_ids still counts as unknown", async () => {
    const gate = { ...sections().review_gate, kind: { value: "app_review" as const, evidence_kind: "sourced" as const, cite_ids: [], note: null } };
    const out = await run(fakeLlm({ sections: { review_gate: [gate] } }).llm);
    expect(out.not_graded).toBe(NOT_GRADED_REVIEW);
    expect(out.guide!.unknowns!.map((u) => u.field)).toEqual(["review.kind"]);
  });

  it("a cited gate that the support check rejects is not graded either", async () => {
    const out = await run(fakeLlm({ support: (x) => (x.id === "review.kind" ? { supports: false, reason: "the sentence doesn't name the review type" } : { supports: true, reason: "ok" }) }).llm);
    expect(out.grade).toBeUndefined();
    expect(out.guide!.review.kind.evidence).toMatchObject({ kind: "uncertain", note: expect.stringMatching(/^quote doesn't support the claim: the sentence doesn't name the review type/) });
  });

  it("cited, supported and re-verified gate: graded, no unknowns, no email", async () => {
    const out = await run(fakeLlm().llm);
    expect(out.grade).toBeDefined();
    expect(out.guide!.unknowns).toBeUndefined();
    expect(out.guide!.provider_email_draft).toBeUndefined();
  });
});

// ---------------------------------------------------------------- grade range

describe("grade range when the review gate isn't cited", () => {
  // Pipedrive-like: self-serve registration, no cited gate, a marketplace review stage with no stated wait.
  const pipedriveLike = {
    required_for_production: { value: true, ...unc("App approval process (heading only)") },
    kind: { value: "app_review" as const, ...unc("heading only") },
  };
  // Zoho-like: the model asserts review from knowledge; nothing cited.
  const zohoLike = {
    required_for_production: { value: true, ...unc("It is common for Zoho Marketplace apps to need approval") },
    kind: { value: "app_review" as const, ...unc("Zoho Marketplace typically requires an app review") },
  };

  it("Pipedrive-like: A–C range (min: review not required, self-serve; max: app_review), label replaces 'Not graded'", async () => {
    const out = await run(fakeLlm({ sections: { review_gate: [pipedriveLike] } }).llm);
    expect(out.grade).toBeUndefined();
    expect(out.not_graded).toBe(NOT_GRADED_REVIEW);
    expect(out.grade_range).toEqual({ min: "A", max: "C", max_kind: "app_review", label: "A–C · review requirement unknown" });
    expect(out.guide!.grade_range).toEqual(out.grade_range);
    expect(resultHeadline({ slug: "acme", not_graded: NOT_GRADED_REVIEW, grade_range: out.grade_range!.label })).toBe("A–C · review requirement unknown");
    expect(out.trace.steps.find((s) => s.step === "grade" && s.status === "skip")!.detail).toMatch(/^A–C · review requirement unknown/);
  });

  it("Zoho-like with a cited 'verification' kind but uncited requirement: max uses the cited kind (D)", async () => {
    const gate = { ...zohoLike, kind: { value: "verification" as const, ...cites("P1.S3") } };
    const out = await run(fakeLlm({ sections: { review_gate: [gate] } }).llm);
    expect(out.guide!.unknowns!.map((u) => u.field)).toEqual(["review.required_for_production"]);
    expect(out.grade_range).toMatchObject({ max_kind: "verification" });
    expect(out.grade_range!.max >= out.grade_range!.min).toBe(true);
    expect(out.grade_range!.label).toBe(`${out.grade_range!.min}–${out.grade_range!.max} · review requirement unknown`);
  });

  it("deterministic: same guide, same range; a single grade only when the gate is cited", async () => {
    const a = await run(fakeLlm({ sections: { review_gate: [zohoLike] } }).llm);
    const b = await run(fakeLlm({ sections: { review_gate: [zohoLike] } }).llm);
    expect(a.grade_range).toEqual(b.grade_range);
    expect(gradeRange(a.guide!)).toEqual(a.grade_range);
    const cited = await run(fakeLlm().llm);
    expect(cited.grade).toBeDefined();
    expect(cited.grade_range).toBeUndefined();
  });

  it("setup unknown: no range (nothing to bound)", async () => {
    const out = await run(fakeLlm({ sections: { setup: [new ModelOutputError("bad")], review_gate: [zohoLike] } }).llm);
    expect(out.grade_range).toBeUndefined();
  });
});

// ---------------------------------------------------------------- support check

describe("support check", () => {
  const regions = { requirements: [], blockers: [], gotchas: [
    { value: "Some Zoho Marketplace extensions are not available in certain regions; attempts to install them fail.", ...cites("P1.S5") },
    { value: "Public apps need App Review before other workspaces can install them.", ...cites("P1.S3") },
  ] };
  // The fake stands in for gpt-oss-20b: it rejects the regions/payment pair, as the real check should.
  const judge = (x: SupportIn) => (/regions/.test(x.claim) && /Payment facility/.test(x.quote) ? { supports: false, reason: "the quote is about payments, not extension availability" } : { supports: true, reason: "states it" });

  it("Zoho 'regions' gotcha vs the payment quote -> downgraded; the matching pair stays sourced; counts in the trace", async () => {
    const f = fakeLlm({ sections: { limits: [regions] }, support: judge });
    const out = await run(f.llm);
    const gs = out.guide!.gotchas.filter((x) => x.evidence.kind !== "tested");
    expect(gs[0]!.evidence).toMatchObject({ kind: "uncertain", quote: "Payment facility is not available in your region yet.", note: `${NOT_SUPPORTED}: the quote is about payments, not extension availability` });
    expect(gs[1]!.evidence).toMatchObject({ kind: "sourced", verified: true, quote: REVIEW_QUOTE });
    expect(f.supportSeen).toContainEqual(expect.objectContaining({ claim: regions.gotchas[0]!.value, quote: "Payment facility is not available in your region yet." }));
    expect(out.trace.support_check).toMatchObject({ downgraded: 1, unchecked: 0 });
    expect(out.trace.support_check!.checked).toBe(f.supportSeen.length);
    expect(out.support!.downgraded[0]).toMatchObject({ reason: "the quote is about payments, not extension availability" });
  });

  it("runs before the verifier: a downgraded claim isn't re-verified", async () => {
    const out = await run(fakeLlm({ sections: { limits: [regions] }, support: judge }).llm);
    expect(out.verify!.checked).toBe(out.support!.checked - out.support!.downgraded.length);
  });

  it("batches pairs (8 per call) and a failed batch leaves claims unchecked, never 'supported'", async () => {
    const many = { requirements: [], blockers: [], gotchas: Array.from({ length: 10 }, (_, i) => ({ value: `Fact ${i}`, ...cites("P1.S3") })) };
    const f = fakeLlm({ sections: { limits: [many] } });
    const out = await run(f.llm);
    expect(f.count("support")).toBe(Math.ceil(f.supportSeen.length / 8));
    const failing: Llm = { model: "small", parse: async (p) => { if (p.schema === (SupportSchema as unknown)) throw new ModelRateLimitError("model rate limit: 429 twice"); return f.llm.parse(p); } };
    const out2 = await runAgent("Acme", { models: { resolve: failing, extract: f.llm }, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(out2.trace.support_check).toMatchObject({ checked: 0, downgraded: 0 });
    expect(out2.trace.support_check!.unchecked).toBeGreaterThan(0);
    expect(out.trace.support_check!.unchecked).toBe(0);
  });
});

// ---------------------------------------------------------------- rejected claims never feed the grade

describe("support-check rejections and the grader", () => {
  // Zoho-like: cited app review, production stage with a 14-day wait cited to "around two weeks".
  const zohoDetails = (waitCite: string) => ({
    ...sections().review_details,
    stages: [{ key: "review", title: "Marketplace review", who: "provider", optional: false, hours_lo: 2, hours_hi: 4, wait: { days_lo: 14, days_hi: 14, max_only: false, ...cites(waitCite) } }],
  });

  it("a downgraded wait never reaches the grade reason or the clocks", async () => {
    // P1.S5 is the payment sentence: the model rejects it as support for a 14-day wait.
    const f = fakeLlm({ sections: { review_details: [zohoDetails("P1.S5")] }, support: (x) => (/takes 14 days/.test(x.claim) ? { supports: false, reason: "quote is about payments" } : { supports: true, reason: "ok" }) });
    const out = await run(f.llm);
    const st = out.guide!.stages.find((s) => s.title === "Marketplace review")!;
    expect(st.wait_days.evidence).toMatchObject({ kind: "uncertain", unsupported: true });
    expect(out.grade!.reason).not.toMatch(/2 weeks|14 days/);
    expect(out.grade!.reason).toMatch(/wait not stated|no stated wait/);
    expect(out.grade!.time_to_production.approval_wait_label).not.toMatch(/2 weeks/);
  });

  it("a scope whose review claim was rejected doesn't drive the grade", async () => {
    const g = structuredClone(await run(fakeLlm().llm)).guide!;
    const sc = { name: "admin:all", tier: "restricted" as const, triggers_review: { value: true, evidence: { kind: "uncertain" as const, unsupported: true, note: "x" } } };
    g.scopes = [sc as never];
    expect(computeGrade(g).drivers.some((d) => /admin:all/.test(d.reason))).toBe(false);
    g.scopes[0]!.triggers_review.evidence = { kind: "uncertain", note: "x" };
    expect(computeGrade(g).drivers.some((d) => /admin:all/.test(d.reason))).toBe(true);
  });
});

describe("support check: approximate wording for numbers", () => {
  it("'around two weeks' supports 14 days; 'up to 10 weeks' supports up_to 70 (in code, no model call)", () => {
    expect(quoteDurations("This process usually takes around two weeks.")).toEqual([{ lo: 14, hi: 14, upTo: false }]);
    expect(waitSupported([14, 14], "This process usually takes around two weeks.")).toBe(true);
    expect(waitSupported({ up_to: 70 }, "Review can take up to 10 weeks.")).toBe(true);
    expect(waitSupported([14, 28], "It usually takes 2-4 weeks.")).toBe(true);
    expect(waitSupported([5, 7], "within 5 business days")).toBe(true);
    // mismatches are not settled in code: the model decides
    expect(waitSupported([2, 4], "It usually takes 2-4 weeks.")).toBeNull();
    expect(waitSupported([3, 3], "around two weeks")).toBeNull();
  });

  it("a 14-day wait cited to 'around two weeks' stays sourced and never goes to the model", async () => {
    const f = fakeLlm({
      sections: { review_details: [{ ...sections().review_details, stages: [{ key: "review", title: "Marketplace review", who: "provider", optional: false, hours_lo: 2, hours_hi: 4, wait: { days_lo: 14, days_hi: 14, max_only: false, ...cites("P1.S6") } }] }] },
      support: (x) => (/takes 14 days/.test(x.claim) ? { supports: false, reason: "says two weeks, not 14 days" } : { supports: true, reason: "ok" }),
    });
    const out = await run(f.llm);
    expect(out.guide!.stages.find((s) => s.title === "Marketplace review")!.wait_days.evidence).toMatchObject({ kind: "sourced", verified: true });
    expect(f.supportSeen.some((x) => /takes 14 days/.test(x.claim))).toBe(false);
    expect(out.grade!.reason).toMatch(/2 weeks/);
  });

  it("the model prompt states the approximate-number rule", async () => {
    let system = "";
    const f = fakeLlm({ onCall: (p) => { if (p.schema === (SupportSchema as unknown)) system = p.system; } });
    await run(f.llm);
    expect(system).toMatch(/"around two weeks" supports 14 days; "up to 10 weeks" supports up to 70 days/);
  });
});

describe("review cited for listing only", () => {
  const listingGate = { required_for_production: { value: true, ...cites("P1.S7") }, kind: { value: "app_review" as const, ...cites("P1.S7") } };

  it("Zoho's 'Before listing, … complete review' -> reason says review before Marketplace listing; unknowns ask about unlisted apps", async () => {
    const out = await run(fakeLlm({ sections: { review_gate: [listingGate] } }).llm);
    expect(out.grade).toBeDefined();
    expect(out.guide!.review.applies_to).toBe("listing");
    expect(out.grade!.reason).toMatch(/^Review before Marketplace listing/);
    expect(out.grade!.reason).not.toMatch(/required before production/);
    const u = out.guide!.unknowns!;
    expect(u.map((x) => x.field)).toEqual(["review.applies_to"]);
    expect(u[0]!.question).toMatch(/unlisted or private apps/);
    expect(out.guide!.provider_email_draft).toContain(u[0]!.question);
  });

  it("a gate quote about installs/production is not listing-only", async () => {
    const out = await run(fakeLlm().llm);
    expect(out.guide!.review.applies_to).toBeUndefined();
    expect(out.guide!.unknowns).toBeUndefined();
  });
});

describe("range needs sourced setup (Netflix)", () => {
  it("setup call ok but no tested/sourced setup step -> not graded, no range, stages in unknowns", async () => {
    const base = sections().setup;
    const uncited = { ...base, public_third_party_oauth: { value: true, ...unc("guess") }, stages: [{ ...base.stages[0]!, steps: [{ text: "Create the app", url: DOCS, ...unc("guess") }] }] };
    const gate = { required_for_production: { value: false, ...unc("unknown") }, kind: { value: "none" as const, ...unc("unknown") } };
    const out = await run(fakeLlm({ sections: { setup: [uncited], review_gate: [gate] } }).llm);
    expect(out.grade).toBeUndefined();
    expect(out.grade_range).toBeUndefined();
    expect(out.not_graded).toBe(NOT_GRADED_REVIEW);
    expect(out.guide!.unknowns!.map((x) => x.field)).toContain("stages");
  });
});

// ---------------------------------------------------------------- quota + alternating models

describe("quota-aware runs", () => {
  it("busy before the run: no model call, no guide, no run saved", async () => {
    const f = fakeLlm();
    const store = memoryStore();
    const out = await runAgent("Acme", { models: { resolve: f.llm, extract: f.llm }, store, fetcher: fakeFetcher(basePages).f,
      quota: async () => ({ busy: true, message: "Free-tier quota reached. Try again in ~20 min", retry_in_ms: 1_200_000, reasons: ["openai/gpt-oss-120b returned 429"] }) });
    expect(out).toMatchObject({ status: "busy", slug: null, message: "Free-tier quota reached. Try again in ~20 min", retry_in_ms: 1_200_000 });
    expect(f.calls).toHaveLength(0);
    expect(store.guides.size).toBe(0);
    expect(store.runs).toHaveLength(0);
  });

  it("each re-run saves a new version", async () => {
    const store = memoryStore();
    const f = fakeLlm();
    await runAgent("Acme", { models: { resolve: f.llm, extract: f.llm }, store, fetcher: fakeFetcher(basePages).f, useCache: false });
    await runAgent("Acme", { models: { resolve: f.llm, extract: f.llm }, store, fetcher: fakeFetcher(basePages).f, useCache: false });
    expect((await store.listVersions("acme")).map((v) => v.version)).toEqual([2, 1]);
  });

  it("sections alternate between the two extraction models; the trace records which filled each", async () => {
    const f = fakeLlm();
    const alt: Llm = { model: "qwen/qwen3.8-27b", parse: (p) => f.llm.parse(p) };
    const out = await runAgent("Acme", { models: { resolve: f.llm, extract: f.llm, extractAlt: alt }, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(out.trace.section_models).toEqual({ review_gate: "fake-model", setup: "qwen/qwen3.8-27b", review_details: "fake-model", scopes: "qwen/qwen3.8-27b", limits: "fake-model" });
    expect(out.trace.tokens.by_model["qwen/qwen3.8-27b"]?.calls).toBe(2);
    expect(out.guide!.generated.model).toBe("fake-model + qwen/qwen3.8-27b");
  });
});

// ---------------------------------------------------------------- rate-limit fallback

describe("extraction fallback on rate limits", () => {
  /** The real Groq client against a fetch that always answers 429 with Calendly's daily-limit retry-after. */
  const limitedGroq = (model: string) => {
    let requests = 0;
    const f = (async () => {
      requests++;
      return new Response(JSON.stringify({ error: { message: "Rate limit reached on tokens per day (TPD)" } }), { status: 429, headers: { "retry-after": "1249" } });
    }) as unknown as typeof fetch;
    return { llm: groqLlm(model, ["gsk", "fake", "key"].join("_"), f, { bucket: new TokenBucket(8_000), sleep: async () => {} }), requests: () => requests };
  };
  afterEach(() => resetLiveQuota());

  it("429 with retry-after past the run budget -> the section uses the fallback model, nothing uncertain", async () => {
    const primary = limitedGroq("openai/gpt-oss-120b");
    const f = fakeLlm();
    const fallback: Llm = { model: "openai/gpt-oss-20b", parse: (p) => f.llm.parse(p) };
    const events: string[] = [];
    const out = await runAgent("Acme", { models: { resolve: f.llm, extract: primary.llm, extractFallback: fallback }, store: memoryStore(), fetcher: fakeFetcher(basePages).f, onEvent: (e) => events.push(e.detail) });
    expect(out.guide!.sections_failed).toBeUndefined();
    expect(Object.values(out.trace.section_models!)).toEqual(Array(5).fill("openai/gpt-oss-20b"));
    expect(out.guide!.generated.model).toBe("openai/gpt-oss-20b");
    expect(primary.requests()).toBe(5); // one 429 per section, no waiting 1249 s
    expect(events.some((d) => /setup: openai\/gpt-oss-120b rate limited .*switching to openai\/gpt-oss-20b/.test(d))).toBe(true);
  });

  it("both models rate limited -> only then the section is marked uncertain", async () => {
    const primary = limitedGroq("openai/gpt-oss-120b");
    const f = fakeLlm({ sections: { scopes: [new ModelRateLimitError("model rate limit: retry-after 1249 s is past the run deadline")] } });
    const fallback: Llm = { model: "openai/gpt-oss-20b", parse: (p) => f.llm.parse(p) };
    const out = await runAgent("Acme", { models: { resolve: f.llm, extract: primary.llm, extractFallback: fallback }, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(out.guide!.sections_failed).toEqual([{ section: "scopes", reason: expect.stringMatching(/^model rate limit \(both models rate limited: openai\/gpt-oss-120b: .*; openai\/gpt-oss-20b: /) }]);
  });

  it("no fallback configured: a rate-limited section is uncertain, as before", async () => {
    const f = fakeLlm({ sections: { scopes: [new ModelRateLimitError("model rate limit: 429 twice")] } });
    const out = await run(f.llm);
    expect(out.guide!.sections_failed?.map((x) => x.section)).toEqual(["scopes"]);
  });

  it("output errors don't switch models (only rate limits do)", async () => {
    const f = fakeLlm({ sections: { scopes: [new ModelOutputError("bad json"), new ModelOutputError("bad json")] } });
    let fallbackCalls = 0;
    const fallback: Llm = { model: "fb", parse: (p) => { fallbackCalls++; return f.llm.parse(p); } };
    const out = await runAgent("Acme", { models: { resolve: f.llm, extract: f.llm, extractFallback: fallback }, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(out.guide!.sections_failed?.map((x) => x.section)).toEqual(["scopes"]);
    expect(fallbackCalls).toBe(0);
  });
});

// ---------------------------------------------------------------- clean passages

describe("clean passages", () => {
  it("removes markdown images (incl. X-Amz signed URLs), keeps link text, drops bare query URLs, collapses spaces", () => {
    const md = "Some devices have a Netflix button.   ![](https://s3.amazonaws.com/prod/icon.png?X-Amz-Security-Token=IQoJb3JpZ2luX2VjEXAMPLE&X-Amz-Signature=abc123)\nSee [the help page](https://help.example.com/x?ref=nav) for more.\nDownload: https://cdn.example.com/f.zip?X-Amz-Credential=AKIAEXAMPLE&X-Amz-Expires=300 now";
    const c = cleanText(md);
    expect(c).toBe("Some devices have a Netflix button.\nSee the help page for more.\nDownload: now");
    expect(c).not.toMatch(/X-Amz|amazonaws|https?:/);
  });

  it("no sentence or quote can contain the signed URL", async () => {
    const page = { url: DOCS, finalUrl: DOCS, status: 200, fetched_at: "", truncated: false, text: "OAuth tokens expire after one hour. ![icon](https://s3.amazonaws.com/a.png?X-Amz-Security-Token=SECRETISH)" };
    const numbered = numberPassages(extractPassages(page));
    expect(JSON.stringify(numbered)).not.toMatch(/X-Amz|SECRETISH/);
    expect(numbered[0]!.sentences.map((x) => x.text)).toEqual(["OAuth tokens expire after one hour."]);
  });

  it("the verifier matches quotes cut from cleaned markdown", async () => {
    const { containsQuote } = await import("@/lib/text");
    expect(containsQuote("Use [the OAuth guide](https://x.test/g?a=1) to register.", "Use the OAuth guide to register.")).toBe(true);
  });
});

// ---------------------------------------------------------------- budget

describe("budget", () => {
  it("stops at the time budget: remaining sections are skipped and the guide is partial", async () => {
    let clock = 0;
    const f = fakeLlm({ onCall: () => { clock += 80_000; } });
    const out = await run(f.llm, { now: () => clock, budget: { ms: 240_000 } });
    // resolve ends at 80 s, review_gate at 160 s, setup at 240 s; then <10 s left: the rest are skipped
    expect(f.count("review_details") + f.count("scopes") + f.count("limits")).toBe(0);
    expect(out.status).toBe("partial");
    expect(out.guide!.sections_failed!.map((s) => s.section)).toEqual(["review_details", "scopes", "limits"]);
  });

  it("passes the run deadline to the model client so pacing never waits past it", async () => {
    const deadlines: (number | undefined)[] = [];
    await run(fakeLlm({ onCall: (p) => deadlines.push(p.deadline) }).llm, { now: () => 1_000, budget: { ms: 240_000 } });
    expect(new Set(deadlines)).toEqual(new Set([241_000]));
  });

  it("Budget refuses the 15th page", () => {
    const b = new Budget();
    for (let i = 0; i < 14; i++) b.takePage();
    expect(() => b.takePage()).toThrow(/budget exceeded: pages/);
  });
});

// ---------------------------------------------------------------- probe

describe("probe_oauth", () => {
  it("never sends credentials, only GETs, never follows the dummy redirect_uri", async () => {
    const requests: { url: string; init: TransportRequest }[] = [];
    const transport: Transport = async (url, init) => {
      requests.push({ url, init });
      const u = new URL(url);
      if (u.pathname === "/.well-known/openid-configuration") {
        const body = JSON.stringify({ issuer: "https://auth.acme.test", authorization_endpoint: "https://auth.acme.test/authorize", code_challenge_methods_supported: ["S256"] });
        return { status: 200, headers: new Headers({ "content-type": "application/json" }), body: new Response(body).body };
      }
      if (u.pathname === "/authorize") return { status: 302, headers: new Headers({ location: "https://example.com/cb?error=invalid_client" }), body: null };
      return { status: 404, headers: new Headers(), body: null };
    };
    const fetcher: Fetcher = (url, o) => safeFetch(url, { ...o, transport, resolve: async () => ["93.184.215.14"] });
    const r = await new Toolbox(new Budget(), fetcher).probeOAuth("auth.acme.test");
    expect(r.authorize?.status).toBe(302);
    for (const { url, init } of requests) {
      expect(init.method).toBe("GET");
      const h = Object.keys(init.headers).map((k) => k.toLowerCase());
      expect(h).not.toContain("authorization");
      expect(h).not.toContain("cookie");
      expect(new URL(url).hostname).not.toBe("example.com");
      expect(url).not.toMatch(/client_secret|password|access_token/i);
    }
    const authz = new URL(requests.find((x) => x.url.includes("/authorize"))!.url);
    expect(authz.searchParams.get("client_id")).toBe(PROBE_CLIENT_ID);
  });

  it("probe results become tested evidence", async () => {
    const pages = { ...basePages, "https://auth.acme.test/.well-known/openid-configuration": { type: "application/json", body: JSON.stringify({ authorization_endpoint: "https://auth.acme.test/authorize", code_challenge_methods_supported: ["S256"] }) } };
    const g = (await run(fakeLlm().llm, { fetcher: fakeFetcher(pages).f })).guide!;
    expect(g.agent_checks[0]).toMatchObject({ evidence: { kind: "tested", source_url: "https://auth.acme.test/.well-known/openid-configuration" } });
  });
});

// ---------------------------------------------------------------- saying no

describe("saying no", () => {
  it("returns \"couldn't identify this app\" for a non-app and saves no guide", async () => {
    const store = memoryStore();
    const f = fakeLlm({ resolve: resolution({ is_real_app: false, reason: "no such product", app_name: "Flurbix Cloud" }) });
    const out = await run(f.llm, { store });
    expect(out.status).toBe("not_found");
    expect(out.message).toBe(NOT_FOUND_MESSAGE);
    expect(store.guides.size).toBe(0);
    expect(f.calls.map((c) => c.name)).toEqual(["resolve"]);
  });

  it("grades E when a fetched page backs 'no public third-party OAuth'", async () => {
    const setup = { ...sections().setup, public_third_party_oauth: { value: false, ...unc("page lists no third-party apps", "P1.S1") } };
    const f = fakeLlm({ sections: { setup: [setup] } });
    const out = await run(f.llm);
    expect(f.count("setup")).toBe(1);
    expect(out.grade!.grade).toBe("E");
    expect(out.guide!.review.kind.evidence.source_url).toBe(DOCS);
    expect(out.status).toBe("done");
  });

  it("won't grade E from model knowledge: retries setup once, then saves a partial guide flagged NOT BACKED", async () => {
    const setup = { ...sections().setup, public_third_party_oauth: { value: false, ...unc("I know they have no API") } };
    const f = fakeLlm({ sections: { setup: [setup] } });
    const out = await run(f.llm);
    expect(f.count("setup")).toBe(2);
    expect(out.status).toBe("partial");
    expect(out.guide!.review.kind.evidence.note).toMatch(/NOT BACKED/);
  });
});

// ---------------------------------------------------------------- cache, rate limit, traces

describe("cache, rate limit, traces", () => {
  it("serves a repeated query from the 24 h cache without calling the model", async () => {
    const store = memoryStore();
    let clock = 1_000_000;
    await run(fakeLlm().llm, { store, now: () => clock });
    const second = fakeLlm();
    clock += 23 * 3600_000;
    const out = await runAgent("  acme ", { models: { resolve: second.llm, extract: second.llm }, store, fetcher: fakeFetcher(basePages).f, now: () => clock });
    expect(out.status).toBe("cached");
    expect(second.calls).toHaveLength(0);
    clock += 2 * 3600_000;
    const again = await runAgent("Acme", { models: { resolve: second.llm, extract: second.llm }, store, fetcher: fakeFetcher(basePages).f, now: () => clock });
    expect(again.status).not.toBe("cached");
  });

  it("rate-limits to 5 runs per IP per hour", () => {
    let t = 0;
    const rl = new RateLimiter(5, 3600_000, () => t);
    for (let i = 0; i < 5; i++) expect(rl.take("1.2.3.4").ok).toBe(true);
    expect(rl.take("1.2.3.4").ok).toBe(false);
    expect(rl.take("5.6.7.8").ok).toBe(true);
    t += 3600_001;
    expect(rl.take("1.2.3.4").ok).toBe(true);
  });

  it("traces hold steps, urls, tokens per model and ms, and no secrets", async () => {
    process.env.ANTHROPIC_API_KEY = ["sk", "ant", "fake", "test"].join("-"); // built at runtime so a repo secret scan stays clean
    const store = memoryStore();
    const resolveLlm = { ...fakeLlm().llm, model: "small" };
    const extract = fakeLlm().llm;
    await runAgent("Acme", { models: { resolve: resolveLlm, extract }, store, fetcher: fakeFetcher(basePages).f });
    const t = store.runs[0]!;
    expect(t.steps.map((s) => s.step)).toEqual(expect.arrayContaining(["resolve", "discover", "probe", "extract", "verify", "grade", "save"]));
    expect(t.urls).toContain(DOCS);
    // the small model does resolve + the support check
    expect(t.tokens.by_model).toEqual({ small: { input: 200, output: 100, calls: 2 }, "fake-model": { input: 500, output: 250, calls: 5 } });
    expect(t.support_check).toMatchObject({ checked: expect.any(Number), downgraded: 0, unchecked: 0 });
    expect(JSON.stringify(t)).not.toContain(process.env.ANTHROPIC_API_KEY);
    delete process.env.ANTHROPIC_API_KEY;
  });
});
