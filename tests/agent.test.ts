import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { Guide } from "@/lib/schema";
import type { Draft, Resolution } from "@/lib/agent/draft";
import { DraftSchema, ResolveSchema } from "@/lib/agent/draft";
import type { Llm } from "@/lib/agent/llm";
import { safeFetch, type Transport, type TransportRequest } from "@/lib/agent/net";
import { FAILED_MESSAGE, NOT_FOUND_MESSAGE, runAgent } from "@/lib/agent/pipeline";
import { resultHeadline } from "@/lib/ui/result";
import { RateLimiter } from "@/lib/agent/ratelimit";
import { memoryStore } from "@/lib/agent/store";
import { Budget, PROBE_CLIENT_ID, Toolbox, type Fetcher } from "@/lib/agent/tools";
import { QUOTE_NOT_FOUND, verifyGuide } from "@/lib/agent/verify";

// ---------------------------------------------------------------- fakes

const DOCS = "https://developers.acme.test/oauth";
const REVIEW = "https://developers.acme.test/review";
const DOCS_HTML = `<html><body><h1>OAuth</h1><p>Create an app in the Acme developer console to get a client ID.</p><p>Public apps must pass App Review before other workspaces can install them.</p></body></html>`;

/** Fetcher that serves fixed pages and records every call. No network. */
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
  oauth_hosts: ["auth.acme.test"], composio_slug_guesses: ["acme"], ...over,
});

const src = (url: string, quote: string) => ({ kind: "sourced" as const, source_url: url, quote, note: null });
const unc = (note: string) => ({ kind: "uncertain" as const, source_url: null, quote: null, note });

const draft = (over: Partial<Draft> = {}): Draft => ({
  public_third_party_oauth: { value: true, evidence: src(DOCS, "Create an app in the Acme developer console to get a client ID.") },
  stages: [
    { key: "register", title: "Register an OAuth app", short_name: null, who: "you", phase: "first_connection", optional: false, only_for_tiers: [], supersedes: [],
      active_hours: { value: { lo: 0.25, hi: 0.5 }, evidence: unc("estimate") },
      wait_days: { value: null, evidence: unc("instant") },
      steps: [{ text: "Create the app", url: DOCS, evidence: src(DOCS, "Create an app in the Acme developer console to get a client ID.") }] },
    { key: "review", title: "App Review", short_name: "review", who: "provider", phase: "production", optional: false, only_for_tiers: [], supersedes: [],
      active_hours: { value: { lo: 2, hi: 4 }, evidence: unc("estimate") },
      wait_days: { value: null, evidence: unc("wait not stated") },
      steps: [] },
  ],
  requirements: [],
  gotchas: [],
  scopes: [{ name: "read", purpose: "read data", tier: "basic", triggers_review: { value: false, evidence: unc("n/a") } }],
  review: {
    required_for_production: { value: true, evidence: src(DOCS, "Public apps must pass App Review before other workspaces can install them.") },
    // A made-up quote: the verifier must downgrade it.
    kind: { value: "app_review", evidence: src(DOCS, "App Review takes exactly three business days.") },
    security_assessment: { value: false, evidence: unc("not mentioned") },
    paid_tier_required: { value: false, evidence: unc("not mentioned") },
    test_mode_user_cap: { value: null, evidence: unc("not mentioned") },
  },
  blockers: [],
  you_do: [{ step: "Create the app", url: DOCS }],
  provider_email_draft: null,
  ...over,
});

const msg = (content: unknown[], stop: Anthropic.Beta.BetaMessage["stop_reason"]): Anthropic.Beta.BetaMessage =>
  ({ id: "msg", type: "message", role: "assistant", model: "fake", content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) as unknown as Anthropic.Beta.BetaMessage;
const toolUse = (name: string, input: object, id = `tu_${Math.random().toString(36).slice(2)}`) => ({ type: "tool_use", id, name, input });

/** Scripted LLM. `turns` are returned in order (then end_turn). */
function fakeLlm(opts: { resolve?: Resolution; drafts?: (Draft | null)[]; turns?: ((i: number) => Anthropic.Beta.BetaMessage)[]; loopForever?: (i: number) => Anthropic.Beta.BetaMessage; onCall?: () => void }) {
  let t = 0;
  const drafts = [...(opts.drafts ?? [draft()])];
  const calls = { turn: 0, resolve: 0, extract: 0 };
  const llm: Llm = {
    model: "fake-model",
    async turn() {
      calls.turn++;
      opts.onCall?.();
      const i = t++;
      if (opts.loopForever) return opts.loopForever(i);
      return opts.turns?.[i]?.(i) ?? msg([{ type: "text", text: "done" }], "end_turn");
    },
    async parse(p) {
      opts.onCall?.();
      if (p.schema === (ResolveSchema as unknown)) {
        calls.resolve++;
        return { parsed: (opts.resolve ?? resolution()) as never, message: msg([], "end_turn") };
      }
      if (p.schema === (DraftSchema as unknown)) {
        calls.extract++;
        const d = drafts.length > 1 ? drafts.shift()! : drafts[0]!;
        return { parsed: d as never, message: msg([], "end_turn") };
      }
      throw new Error("unexpected schema");
    },
  };
  return { llm, calls };
}

const basePages = {
  [DOCS]: { body: DOCS_HTML },
  "https://docs.composio.dev/toolkits/acme": { body: "<h1>Acme</h1><p>API key auth only</p>" },
};

// ---------------------------------------------------------------- tests

describe("verifier", () => {
  it("downgrades a fake quote and verifies a real one", async () => {
    const { llm } = fakeLlm({ turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const { f } = fakeFetcher(basePages);
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: f });
    expect(out.status).toBe("done");
    const g = out.guide!;
    expect(g.review.kind.evidence).toMatchObject({ kind: "uncertain", verified: false, note: QUOTE_NOT_FOUND });
    expect(g.review.kind.evidence.quote).toBe("App Review takes exactly three business days.");
    expect(g.review.required_for_production.evidence).toMatchObject({ kind: "sourced", verified: true, source_url: DOCS });
    expect(out.verify!.downgraded).toEqual([{ url: DOCS, quote: "App Review takes exactly three business days." }]);
    expect(Guide.safeParse(g).success).toBe(true);
  });

  it("downgrades every quote when the page fails on re-fetch", async () => {
    const g = (await runAgent("Acme", { llm: fakeLlm({ turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] }).llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f })).guide!;
    const { f } = fakeFetcher({ [DOCS]: { status: 500, body: "" } });
    const r = await verifyGuide(structuredClone(g), f, { deadline: Infinity });
    expect(r.found).toBe(0);
  });

  it("makes a sourced claim uncertain when its URL was never fetched in the run", async () => {
    const d = draft();
    d.gotchas = [{ value: "Tokens expire after 1 hour.", evidence: src(REVIEW, "Access tokens expire after one hour.") }];
    const { llm } = fakeLlm({ drafts: [d], turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(out.guide!.gotchas[0]!.evidence.kind).toBe("uncertain");
    expect(out.guide!.gotchas[0]!.evidence.note).toMatch(/source not fetched in this run/);
    expect(out.downgrades!.some((x) => x.reason === "source not fetched in this run")).toBe(true);
  });

  it("never lets the model produce tested evidence; effort is marked as an estimate", async () => {
    const { llm } = fakeLlm({ turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const g = (await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f })).guide!;
    expect(g.stages[0]!.active_hours.evidence).toMatchObject({ kind: "uncertain", estimate: true });
    const tested = JSON.stringify(g).match(/"kind":"tested"/g) ?? [];
    expect(tested.length).toBe(g.agent_checks.length + g.gotchas.filter((x) => x.evidence.kind === "tested").length);
  });
});

describe("budget", () => {
  it("stops after 12 page fetches and saves a partial guide", async () => {
    const { llm, calls } = fakeLlm({ loopForever: (i) => msg([toolUse("fetch_page", { url: `https://developers.acme.test/p${i}a` }), toolUse("fetch_page", { url: `https://developers.acme.test/p${i}b` })], "tool_use") });
    const { f, calls: fetched } = fakeFetcher(basePages);
    const store = memoryStore();
    const out = await runAgent("Acme", { llm, store, fetcher: f });
    expect(out.status).toBe("partial");
    expect(out.guide!.partial).toBe(true);
    // 1 Composio page + 11 docs pages = 12; the 13th request is refused without fetching.
    expect(fetched.filter((u) => u.includes("/p")).length).toBe(11);
    expect(out.trace.tool_calls.filter((c) => c.tool === "fetch_page").length).toBe(11);
    expect(calls.turn).toBe(6);
    expect(store.guides.get("acme")?.guide.partial).toBe(true);
    expect(out.trace.steps.some((s) => s.step === "discover" && /budget exceeded: pages/.test(s.detail))).toBe(true);
  });

  it("stops at the 90 s time budget and saves a partial guide", async () => {
    let clock = 0;
    const { llm, calls } = fakeLlm({
      loopForever: (i) => msg([toolUse("search", { query: `q${i}` })], "tool_use"),
      onCall: () => { clock += 20_000; },
    });
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f, now: () => clock });
    expect(out.status).toBe("partial");
    expect(out.guide!.partial).toBe(true);
    expect(calls.turn).toBeLessThan(5);
    expect(out.trace.ms).toBeGreaterThanOrEqual(0);
  });

  it("Budget refuses the 13th page", () => {
    const b = new Budget();
    for (let i = 0; i < 12; i++) b.takePage();
    expect(() => b.takePage()).toThrow(/budget exceeded: pages/);
  });
});

describe("probe_oauth", () => {
  it("never sends credentials, only GETs, never follows the dummy redirect_uri", async () => {
    const requests: { url: string; init: TransportRequest }[] = [];
    const transport: Transport = async (url, init) => {
      requests.push({ url, init });
      const u = new URL(url);
      if (u.pathname === "/.well-known/openid-configuration") {
        const body = JSON.stringify({ issuer: "https://auth.acme.test", authorization_endpoint: "https://auth.acme.test/authorize", token_endpoint: "https://auth.acme.test/token", code_challenge_methods_supported: ["S256"] });
        return { status: 200, headers: new Headers({ "content-type": "application/json" }), body: new Response(body).body };
      }
      if (u.pathname === "/authorize") return { status: 302, headers: new Headers({ location: "https://example.com/cb?error=invalid_client" }), body: null };
      return { status: 404, headers: new Headers(), body: null };
    };
    const fetcher: Fetcher = (url, o) => safeFetch(url, { ...o, transport, resolve: async () => ["93.184.215.14"] });
    const tb = new Toolbox(new Budget(), fetcher);
    const r = await tb.probeOAuth("auth.acme.test");

    expect(r.metadata?.authorization_endpoint).toBe("https://auth.acme.test/authorize");
    expect(r.authorize?.status).toBe(302);
    expect(r.authorize?.error_text).toContain("example.com/cb?error=invalid_client");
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
    expect(authz.searchParams.get("response_type")).toBe("code");
    expect(authz.searchParams.get("redirect_uri")).toBe("https://example.com/cb");
  });

  it("probe results become tested evidence; the pipeline probes even if the model didn't", async () => {
    const pages = {
      ...basePages,
      "https://auth.acme.test/.well-known/openid-configuration": { type: "application/json", body: JSON.stringify({ authorization_endpoint: "https://auth.acme.test/authorize", code_challenge_methods_supported: ["S256"] }) },
    };
    const { llm } = fakeLlm({ turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const g = (await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(pages).f })).guide!;
    expect(g.agent_checks[0]).toMatchObject({ evidence: { kind: "tested", source_url: "https://auth.acme.test/.well-known/openid-configuration" } });
    expect(g.agent_checks[1]!.check).toMatch(/dummy client_id/);
  });
});

describe("saying no", () => {
  it("returns \"couldn't identify this app\" for a non-app and saves no guide", async () => {
    const store = memoryStore();
    const { llm, calls } = fakeLlm({ resolve: resolution({ is_real_app: false, reason: "no such product", app_name: "Flurbix Cloud" }) });
    const out = await runAgent("Flurbix Cloud", { llm, store, fetcher: fakeFetcher({}).f });
    expect(out.status).toBe("not_found");
    expect(out.message).toBe(NOT_FOUND_MESSAGE);
    expect(out.slug).toBeNull();
    expect(store.guides.size).toBe(0);
    expect(calls.turn + calls.extract).toBe(0);
    expect(store.runs[0]!.status).toBe("not_found");
  });

  it("grades E when there's no public third-party OAuth", async () => {
    const d = draft({ public_third_party_oauth: { value: false, evidence: src(DOCS, "Public apps must pass App Review before other workspaces can install them.") } });
    const { llm } = fakeLlm({ drafts: [d], turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(out.guide!.review.kind.value).toBe("closed");
    expect(out.grade!.grade).toBe("E");
    expect(out.status).toBe("done");
    expect(out.guide!.review.kind.evidence.source_url).toBe(DOCS);
  });

  it("won't grade E from model knowledge: retries once, then saves a partial guide flagged NOT BACKED", async () => {
    const d = draft({ public_third_party_oauth: { value: false, evidence: unc("I know they have no API") } });
    const { llm, calls } = fakeLlm({ drafts: [d], turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(calls.extract).toBe(2);
    expect(out.status).toBe("partial");
    expect(out.guide!.review.kind.evidence.note).toMatch(/NOT BACKED/);
    expect(out.trace.steps.some((s) => /not backed by any fetched page/.test(s.detail))).toBe(true);
  });

  it("accepts an uncertain no-OAuth claim when it points at a fetched page", async () => {
    const d = draft({ public_third_party_oauth: { value: false, evidence: { kind: "uncertain", source_url: DOCS, quote: null, note: "page lists no developer program" } } });
    const { llm, calls } = fakeLlm({ drafts: [d], turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(calls.extract).toBe(1);
    expect(out.status).toBe("done");
    expect(out.grade!.grade).toBe("E");
  });
});

describe("extract, cache, rate limit", () => {
  it("retries extraction once after a validation failure", async () => {
    const { llm, calls } = fakeLlm({ drafts: [null, draft()], turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    const out = await runAgent("Acme", { llm, store: memoryStore(), fetcher: fakeFetcher(basePages).f });
    expect(calls.extract).toBe(2);
    expect(out.status).toBe("done");
  });

  it("bug 1: failed extraction -> status failed, NO guide and NO grade, run saved with the reason", async () => {
    const store = memoryStore();
    const { llm, calls } = fakeLlm({ drafts: [null, null, null] });
    const out = await runAgent("Acme", { llm, store, fetcher: fakeFetcher(basePages).f });
    expect(calls.extract).toBe(2);
    expect(out.status).toBe("failed");
    expect(out.message).toBe(FAILED_MESSAGE);
    expect(out.reason).toMatch(/^extraction failed: /);
    expect(out.guide).toBeUndefined();
    expect(out.grade).toBeUndefined();
    expect(out.slug).toBeNull();
    expect(store.guides.size).toBe(0); // nothing for a cache or page to grade later
    expect(store.runs[0]).toMatchObject({ status: "failed", reason: out.reason, slug: null });
    expect(out.trace.steps.find((x) => x.step === "grade")).toMatchObject({ status: "skip" });
    expect(out.trace.steps.some((x) => x.step === "grade" && x.status === "done")).toBe(false);
  });

  it("bug 1: the UI headline for a failed run is 'Couldn't build a guide', never a grade", () => {
    expect(resultHeadline({ failed: true, message: FAILED_MESSAGE, reason: "x" })).toBe("Couldn't build a guide");
    expect(resultHeadline({ slug: "acme", grade: "D" })).toBe("Grade D");
    expect(resultHeadline({ error: "couldn't identify this app", not_found: true })).toBe("Couldn't identify this app");
  });

  it("bug 2: provider org/account ids are redacted from step log, trace and failure reason", async () => {
    const store = memoryStore();
    const leak = "Rate limit reached for model in organization `org_0fake0test0id00000000000` (acct_9f8e7d6c5b)";
    const llm: Llm = { model: "fake", turn: async () => { throw new Error(leak); }, parse: async (p) => { if (p.schema === (ResolveSchema as unknown)) return { parsed: resolution() as never, message: msg([], "end_turn") }; throw new Error(leak); } };
    const out = await runAgent("Acme", { llm, store, fetcher: fakeFetcher(basePages).f });
    const all = JSON.stringify({ out: { ...out, trace: undefined }, trace: store.runs });
    expect(all).not.toMatch(/org_0fake|acct_9f8e/);
    expect(all).toContain("org_[redacted]");
    expect(out.status).toBe("failed");
  });

  it("serves a repeated query from the 24 h cache without calling the model", async () => {
    const store = memoryStore();
    let clock = 1_000_000;
    const first = fakeLlm({ turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    await runAgent("Acme", { llm: first.llm, store, fetcher: fakeFetcher(basePages).f, now: () => clock });
    const second = fakeLlm({});
    clock += 23 * 3600_000;
    const out = await runAgent("  acme ", { llm: second.llm, store, fetcher: fakeFetcher(basePages).f, now: () => clock });
    expect(out.status).toBe("cached");
    expect(second.calls.resolve + second.calls.turn + second.calls.extract).toBe(0);
    clock += 2 * 3600_000; // 25 h later: stale
    const third = fakeLlm({});
    const again = await runAgent("Acme", { llm: third.llm, store, fetcher: fakeFetcher(basePages).f, now: () => clock });
    expect(again.status).not.toBe("cached");
  });

  it("rate-limits to 5 runs per IP per hour", () => {
    let t = 0;
    const rl = new RateLimiter(5, 3600_000, () => t);
    for (let i = 0; i < 5; i++) expect(rl.take("1.2.3.4").ok).toBe(true);
    const r = rl.take("1.2.3.4");
    expect(r.ok).toBe(false);
    expect(rl.take("5.6.7.8").ok).toBe(true);
    t += 3600_001;
    expect(rl.take("1.2.3.4").ok).toBe(true);
  });

  it("traces hold steps, urls, tokens and ms, and no secrets", async () => {
    process.env.ANTHROPIC_API_KEY = ["sk", "ant", "fake", "test"].join("-"); // built at runtime so a repo secret scan stays clean
    const store = memoryStore();
    const { llm } = fakeLlm({ turns: [() => msg([toolUse("fetch_page", { url: DOCS })], "tool_use")] });
    await runAgent("Acme", { llm, store, fetcher: fakeFetcher(basePages).f });
    const t = store.runs[0]!;
    expect(t.steps.map((s) => s.step)).toEqual(expect.arrayContaining(["resolve", "discover", "probe", "extract", "verify", "grade", "save"]));
    expect(t.urls).toContain(DOCS);
    expect(t.tokens.input).toBeGreaterThan(0);
    expect(JSON.stringify(t)).not.toContain("sk-ant");
    delete process.env.ANTHROPIC_API_KEY;
  });
});
