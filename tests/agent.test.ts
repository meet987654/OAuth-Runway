import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { Guide } from "@/lib/schema";
import { ResolveSchema, SECTIONS, type Resolution, type SectionName, type SectionOut } from "@/lib/agent/draft";
import { extractPassages, isOfficial, officialDomains, pickPages, registrableDomain, searchQueries } from "@/lib/agent/discover";
import { ModelOutputError, ModelRateLimitError, type Llm, type ParseParams } from "@/lib/agent/llm";
import { safeFetch, type Transport, type TransportRequest } from "@/lib/agent/net";
import { FAILED_MESSAGE, NOT_FOUND_MESSAGE, runAgent } from "@/lib/agent/pipeline";
import { NOT_GRADED_REVIEW, NOT_GRADED_SETUP } from "@/lib/agent/draft";
import { RateLimiter } from "@/lib/agent/ratelimit";
import { memoryStore } from "@/lib/agent/store";
import { Budget, PROBE_CLIENT_ID, Toolbox, type Fetcher, type SearchHit } from "@/lib/agent/tools";
import { QUOTE_NOT_FOUND, verifyGuide } from "@/lib/agent/verify";
import { resultHeadline } from "@/lib/ui/result";

// ---------------------------------------------------------------- fakes

const DOCS = "https://developers.acme.test/oauth";
const REVIEW = "https://developers.acme.test/review";
const DOCS_HTML = `<html><body><h1>OAuth</h1><p>Create an app in the Acme developer console to get a client ID.</p><p>Public apps must pass App Review before other workspaces can install them.</p><p>Requested scopes are shown on the consent screen.</p></body></html>`;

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
  developer_console_url: null, official_domains: ["acme.test"], oauth_hosts: ["auth.acme.test"], composio_slug_guesses: ["acme"], ...over,
});

const src = (url: string, quote: string) => ({ evidence_kind: "sourced" as const, source_url: url, quote, note: null });
const unc = (note: string) => ({ evidence_kind: "uncertain" as const, source_url: null, quote: null, note });
const REG_QUOTE = "Create an app in the Acme developer console to get a client ID.";

const sections = (): SectionOut => ({
  setup: {
    public_third_party_oauth: { value: true, ...src(DOCS, REG_QUOTE) },
    stages: [{ key: "register", title: "Register an OAuth app", who: "you", optional: false, hours_lo: 0.25, hours_hi: 0.5,
      wait: { days_lo: null, days_hi: null, max_only: false, ...unc("instant") },
      steps: [{ text: "Create the app", url: DOCS, ...src(DOCS, REG_QUOTE) }] }],
    you_do: [{ step: "Create the app", url: DOCS }],
  },
  scopes: { scopes: [{ name: "read", purpose: "read data", tier: "basic", triggers_review: false, ...unc("n/a") }] },
  review_gate: {
    required_for_production: { value: true, ...src(DOCS, "Public apps must pass App Review before other workspaces can install them.") },
    // A made-up quote: the verifier must downgrade it.
    kind: { value: "app_review", ...src(DOCS, "App Review takes exactly three business days.") },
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
function fakeLlm(opts: { resolve?: Resolution; sections?: Partial<Record<SectionName, Reply[]>>; onCall?: (p: ParseParams<unknown>) => void } = {}) {
  const calls: { name: string; chars: number }[] = [];
  const base = sections();
  const queues = Object.fromEntries((Object.keys(SECTIONS) as SectionName[]).map((k) => [k, [...(opts.sections?.[k] ?? [base[k]])]])) as Record<SectionName, Reply[]>;
  const llm: Llm = {
    model: "fake-model",
    async parse(p) {
      opts.onCall?.(p as ParseParams<unknown>);
      const chars = JSON.stringify(p.messages).length;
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
  return { llm, calls, count: (n: string) => calls.filter((c) => c.name === n).length };
}

const basePages = {
  [DOCS]: { body: DOCS_HTML },
  "https://docs.composio.dev/toolkits/acme": { body: "<h1>Acme</h1><p>API key auth only</p>" },
};
const run = (llm: Llm, extra: Partial<Parameters<typeof runAgent>[1]> = {}) =>
  runAgent("Acme", { models: { resolve: llm, extract: llm }, store: memoryStore(), fetcher: fakeFetcher(basePages).f, ...extra });

// ---------------------------------------------------------------- discovery

describe("deterministic discovery", () => {
  it("uses the four fixed queries", () => {
    expect(searchQueries("Pipedrive")).toEqual([
      "Pipedrive OAuth app register", "Pipedrive OAuth scopes", "Pipedrive app review OR verification OR marketplace", "Pipedrive API rate limits",
    ]);
  });

  it("keeps only official domains plus docs.composio.dev, at most 6 pages, docs URL first", () => {
    const r = resolution({ homepage: "https://www.zoho.com/crm/", developer_docs_url: "https://www.zoho.com/crm/developer/docs/api/v8/oauth-overview.html", official_domains: ["zoho.com"], oauth_hosts: ["accounts.zoho.com", "accounts.zoho.eu"] });
    expect(officialDomains(r).sort()).toEqual(["zoho.com", "zoho.eu"]);
    const hit = (url: string): SearchHit => ({ title: "", url, description: "" });
    const results = [
      [hit("https://www.zoho.com/crm/developer/docs/api/v8/register-client.html"), hit("https://stackoverflow.com/q/1"), hit("https://medium.com/x")],
      [hit("https://www.zoho.com/crm/developer/docs/api/v8/scopes.html"), hit("https://docs.composio.dev/toolkits/zoho")],
      [hit("https://marketplace.zoho.com/app/crm"), hit("https://evilzoho.com/fake")],
      [hit("https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html"), hit("https://help.zoho.com/portal/en/kb/crm/limits")],
    ];
    const { picked, dropped } = pickPages(r, results);
    expect(picked).toHaveLength(6);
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
  it("downgrades a fake quote and verifies a real one", async () => {
    const out = await run(fakeLlm().llm);
    expect(out.status).toBe("done");
    const g = out.guide!;
    expect(g.review.kind.evidence).toMatchObject({ kind: "uncertain", verified: false, note: QUOTE_NOT_FOUND });
    expect(g.review.required_for_production.evidence).toMatchObject({ kind: "sourced", verified: true, source_url: DOCS });
    expect(out.verify!.downgraded).toEqual([{ url: DOCS, quote: "App Review takes exactly three business days." }]);
    expect(Guide.safeParse(g).success).toBe(true);
  });

  it("downgrades every quote when the page fails on re-fetch", async () => {
    const g = (await run(fakeLlm().llm)).guide!;
    const r = await verifyGuide(structuredClone(g), fakeFetcher({ [DOCS]: { status: 500, body: "" } }).f, { deadline: Infinity });
    expect(r.found).toBe(0);
  });

  it("makes a sourced claim uncertain when its URL was never fetched in the run", async () => {
    const limits = { requirements: [], blockers: [], gotchas: [{ value: "Tokens expire after 1 hour.", ...src("https://elsewhere.test/x", "Access tokens expire after one hour.") }] };
    const out = await run(fakeLlm({ sections: { limits: [limits] } }).llm);
    expect(out.guide!.gotchas[0]!.evidence).toMatchObject({ kind: "uncertain" });
    expect(out.guide!.gotchas[0]!.evidence.note).toMatch(/source not fetched in this run/);
  });

  it("never lets the model produce tested evidence; effort is an estimate", async () => {
    const g = (await run(fakeLlm().llm)).guide!;
    expect(g.stages[0]!.active_hours.evidence).toMatchObject({ kind: "uncertain", estimate: true });
    const tested = JSON.stringify(g).match(/"kind":"tested"/g) ?? [];
    expect(tested.length).toBe(g.agent_checks.length + g.gotchas.filter((x) => x.evidence.kind === "tested").length);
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
    expect(g.review.required_for_production).toMatchObject({ value: true, evidence: { kind: "sourced", quote: "Public apps must pass App Review before other workspaces can install them." } });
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
    expect(out.trace.steps.find((s) => s.step === "grade")).toMatchObject({ status: "skip", detail: NOT_GRADED_REVIEW });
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

  it("Budget refuses the 13th page", () => {
    const b = new Budget();
    for (let i = 0; i < 12; i++) b.takePage();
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
    const setup = { ...sections().setup, public_third_party_oauth: { value: false, evidence_kind: "uncertain" as const, source_url: DOCS, quote: null, note: "page lists no third-party apps" } };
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
    expect(t.tokens.by_model).toEqual({ small: { input: 100, output: 50, calls: 1 }, "fake-model": { input: 500, output: 250, calls: 5 } });
    expect(JSON.stringify(t)).not.toContain(process.env.ANTHROPIC_API_KEY);
    delete process.env.ANTHROPIC_API_KEY;
  });
});
