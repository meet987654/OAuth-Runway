import { htmlToText } from "../text";
import { noteFirecrawl } from "./quota";
import { redactIds } from "./redact";
import { safeFetch, type SafeFetchOptions, type SafeFetchResult } from "./net";

// ---------------------------------------------------------------- budget

export class BudgetExceeded extends Error {
  constructor(public what: "time" | "pages" | "tokens" | "searches" | "probes") {
    super(`budget exceeded: ${what}`);
    this.name = "BudgetExceeded";
  }
}

export type BudgetLimits = { ms: number; pages: number; tokens: number; searches: number; probes: number };
/** searches: 1 for resolve + 5 discovery queries (Firecrawl free tier). pages: up to 8 docs pages + Composio, console, JS re-fetches. */
export const DEFAULT_BUDGET: BudgetLimits = { ms: 90_000, pages: 14, tokens: 400_000, searches: 6, probes: 8 };

export class Budget {
  readonly start: number;
  pages = 0;
  searches = 0;
  probes = 0;
  inputTokens = 0;
  outputTokens = 0;
  cacheReadTokens = 0;
  exceeded: BudgetExceeded["what"][] = [];
  constructor(public limits: BudgetLimits = DEFAULT_BUDGET, private now: () => number = Date.now) {
    this.start = now();
  }
  elapsed() { return this.now() - this.start; }
  remainingMs() { return this.limits.ms - this.elapsed(); }
  tokens() { return this.inputTokens + this.outputTokens; }
  private over(what: BudgetExceeded["what"]): never {
    if (!this.exceeded.includes(what)) this.exceeded.push(what);
    throw new BudgetExceeded(what);
  }
  checkTime() { if (this.remainingMs() <= 0) this.over("time"); }
  checkTokens() { if (this.tokens() >= this.limits.tokens) this.over("tokens"); }
  takePage() { this.checkTime(); if (this.pages >= this.limits.pages) this.over("pages"); this.pages++; }
  takeSearch() { this.checkTime(); if (this.searches >= this.limits.searches) this.over("searches"); this.searches++; }
  takeProbe() { this.checkTime(); if (this.probes >= this.limits.probes) this.over("probes"); this.probes++; }
  addUsage(u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) {
    this.inputTokens += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    this.outputTokens += u.output_tokens ?? 0;
    this.cacheReadTokens += u.cache_read_input_tokens ?? 0;
  }
}

// ---------------------------------------------------------------- types

export type Page = { url: string; finalUrl: string; status: number; text: string; fetched_at: string; truncated: boolean };
export type SearchHit = { title: string; url: string; description: string };
export type Fetcher = (url: string, opts?: SafeFetchOptions) => Promise<SafeFetchResult>;
export type Searcher = (query: string, limit: number) => Promise<SearchHit[]>;

export type ProbeResult = {
  target: string;
  discovery: { url: string; status: number | null; ok: boolean; error?: string }[];
  metadata?: {
    issuer?: string;
    authorization_endpoint?: string;
    token_endpoint?: string;
    code_challenge_methods_supported?: string[];
    scopes_supported?: string[];
    source_url: string;
  };
  authorize?: { url: string; status: number | null; final_url: string; error_text: string; error?: string };
  fetched_at: string;
};

export type ConsoleCheck = { url: string; loads: boolean; status: number | null; final_url: string; sign_in_required: boolean; business_details: boolean; signals: string[]; error?: string; fetched_at: string };

export const PROBE_CLIENT_ID = "oauth-runway-probe";
export const PROBE_REDIRECT = "https://example.com/cb";
const PAGE_CHARS = 30_000;

// ---------------------------------------------------------------- Firecrawl pacing

/** Firecrawl free plan: 10 requests/min per endpoint (/search, /scrape). One call every 6.5 s keeps under it. */
export const FIRECRAWL_INTERVAL_MS = 6_500;

/** Process-wide spacing per endpoint: each caller gets the next free slot, then waits for it. */
export function slotter(intervalMs: number, now: () => number = Date.now, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  const next = new Map<string, number>();
  return async (endpoint: string): Promise<number> => {
    const t = now();
    const at = Math.max(t, next.get(endpoint) ?? 0);
    next.set(endpoint, at + intervalMs);
    if (at > t) await sleep(at - t);
    return at - t;
  };
}
const firecrawlSlot = slotter(FIRECRAWL_INTERVAL_MS);

const retryAfter = (res: Response) => {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s > 0 ? s * 1000 : undefined;
};

/** Firecrawl v2 search. Returns [] without a key (the PRD's "fallback of none"). A 429 is recorded for the quota check. */
export function firecrawlSearcher(apiKey: string | undefined): Searcher {
  return async (query, limit) => {
    if (!apiKey) return [];
    await firecrawlSlot("search");
    const res = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ query, limit, sources: [{ type: "web" }] }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 429) noteFirecrawl(429, retryAfter(res));
    if (!res.ok) throw new Error(`search failed: HTTP ${res.status}`);
    const json = (await res.json()) as { data?: { web?: { title?: string; url?: string; description?: string }[] } };
    return (json.data?.web ?? []).filter((w) => w.url).map((w) => ({ title: w.title ?? "", url: w.url!, description: w.description ?? "" }));
  };
}

/**
 * Firecrawl v2 scrape as a Fetcher: renders JavaScript and returns the page as markdown. Used only to re-fetch an
 * official page that gave no passages over a plain fetch; the verifier uses the same fetcher for that URL.
 */
export function firecrawlScraper(apiKey: string | undefined): Fetcher | undefined {
  if (!apiKey) return undefined;
  return async (url, opts) => {
    await firecrawlSlot("scrape");
    const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true }),
      signal: AbortSignal.timeout(Math.max(opts?.timeoutMs ?? 30_000, 30_000)),
    });
    if (res.status === 429) noteFirecrawl(429, retryAfter(res));
    if (!res.ok) throw new Error(`scrape failed: HTTP ${res.status}`);
    const j = (await res.json()) as { data?: { markdown?: string; metadata?: { statusCode?: number; url?: string } } };
    return {
      status: j.data?.metadata?.statusCode ?? 200, finalUrl: j.data?.metadata?.url ?? url, hops: [url],
      contentType: "text/markdown; via=firecrawl-scrape", body: j.data?.markdown ?? "", truncated: false,
    };
  };
}

// ---------------------------------------------------------------- toolbox

export class Toolbox {
  readonly pages = new Map<string, Page>();
  readonly log: { tool: string; input: string; ok: boolean; note: string; ms: number }[] = [];
  constructor(
    private budget: Budget,
    private fetcher: Fetcher = safeFetch,
    private searcher: Searcher = async () => [],
    private now: () => Date = () => new Date(),
  ) {}

  private async timed<T>(tool: string, input: string, fn: () => Promise<T>, note: (t: T) => string): Promise<T> {
    const t0 = Date.now();
    try {
      const r = await fn();
      this.log.push({ tool, input, ok: true, note: redactIds(note(r)), ms: Date.now() - t0 });
      return r;
    } catch (e) {
      this.log.push({ tool, input, ok: false, note: redactIds((e as Error).message), ms: Date.now() - t0 });
      throw e;
    }
  }

  async search(query: string, limit = 6): Promise<SearchHit[]> {
    this.budget.takeSearch();
    return this.timed("search", query, () => this.searcher(query, limit), (r) => `${r.length} results`);
  }

  /** Re-fetch a page through a JS-rendering fetcher, replacing the cached plain-fetch copy. Counts as a page. */
  async refetchWith(url: string, fetcher: Fetcher): Promise<Page> {
    this.pages.delete(url);
    return this.fetchPage(url, "fetch_page_js", fetcher);
  }

  /** Fetch a page as text (max 30k chars). Cached per run: a repeat costs nothing. */
  async fetchPage(url: string, tool = "fetch_page", fetcher: Fetcher = this.fetcher): Promise<Page> {
    const hit = this.pages.get(url);
    if (hit) return hit;
    this.budget.takePage();
    return this.timed(tool, url, async () => {
      const r = await fetcher(url);
      // Markdown (JS-rendered via scrape) goes through the same text pass as HTML, as the verifier's matcher does.
      const isHtml = /html|markdown/i.test(r.contentType) || /^\s*</.test(r.body);
      const page: Page = {
        url, finalUrl: r.finalUrl, status: r.status,
        text: (isHtml ? htmlToText(r.body) : r.body).slice(0, PAGE_CHARS),
        fetched_at: this.now().toISOString(), truncated: r.truncated,
      };
      // Keep the raw HTML length out of memory; the verifier re-fetches anyway.
      this.pages.set(url, page);
      if (r.finalUrl !== url) this.pages.set(r.finalUrl, page);
      return page;
    }, (p) => `HTTP ${p.status}, ${p.text.length} chars`);
  }

  /**
   * Probe an OAuth server without an account: discovery documents, then the authorize endpoint with a dummy client.
   * GET only, no credentials, no cookies, never follows the dummy redirect_uri.
   */
  async probeOAuth(target: string, authorizeUrl?: string | null): Promise<ProbeResult> {
    return this.timed("probe_oauth", target, async () => {
      const base = new URL(/^https?:\/\//.test(target) ? target : `https://${target}`);
      const path = base.pathname.replace(/\/$/, "");
      const candidates = [...new Set([
        `${base.origin}${path}/.well-known/openid-configuration`,
        `${base.origin}/.well-known/oauth-authorization-server${path}`,
        `${base.origin}/.well-known/openid-configuration`,
      ])];
      const out: ProbeResult = { target, discovery: [], fetched_at: this.now().toISOString() };
      for (const url of candidates) {
        if (out.metadata) break;
        this.budget.takeProbe();
        try {
          const r = await this.fetcher(url, { accept: "application/json" });
          let json: Record<string, unknown> | null = null;
          try { json = r.status === 200 ? (JSON.parse(r.body) as Record<string, unknown>) : null; } catch { json = null; }
          const ok = !!json && typeof json.authorization_endpoint === "string";
          out.discovery.push({ url, status: r.status, ok });
          if (ok && json) {
            const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 40) : undefined);
            out.metadata = {
              issuer: typeof json.issuer === "string" ? json.issuer : undefined,
              authorization_endpoint: json.authorization_endpoint as string,
              token_endpoint: typeof json.token_endpoint === "string" ? json.token_endpoint : undefined,
              code_challenge_methods_supported: arr(json.code_challenge_methods_supported),
              scopes_supported: arr(json.scopes_supported),
              source_url: url,
            };
          }
        } catch (e) {
          out.discovery.push({ url, status: null, ok: false, error: (e as Error).message });
        }
      }
      const authz = out.metadata?.authorization_endpoint ?? authorizeUrl ?? null;
      if (authz) {
        const u = new URL(authz);
        u.searchParams.set("client_id", PROBE_CLIENT_ID);
        u.searchParams.set("response_type", "code");
        u.searchParams.set("redirect_uri", PROBE_REDIRECT);
        this.budget.takeProbe();
        try {
          const r = await this.fetcher(u.toString(), { stopAtHost: new URL(PROBE_REDIRECT).hostname });
          const text = r.stoppedAt ? `redirected to the dummy redirect_uri: ${r.stoppedAt}` : (/html/i.test(r.contentType) ? htmlToText(r.body) : r.body);
          out.authorize = { url: u.toString(), status: r.status, final_url: r.finalUrl, error_text: text.replace(/\s+/g, " ").trim().slice(0, 300) };
        } catch (e) {
          out.authorize = { url: u.toString(), status: null, final_url: u.toString(), error_text: "", error: (e as Error).message };
        }
      }
      return out;
    }, (r) => `${r.metadata ? "discovery found" : "no discovery doc"}; authorize ${r.authorize?.status ?? "not probed"}`);
  }

  /** Load the developer console URL and note sign-in walls and business-detail requirements. Counts as a page fetch. */
  async checkConsole(url: string): Promise<ConsoleCheck> {
    this.budget.takePage();
    return this.timed("check_console", url, async () => {
      const at = this.now().toISOString();
      try {
        const r = await this.fetcher(url);
        const text = htmlToText(r.body).toLowerCase().slice(0, 50_000);
        const finalHost = new URL(r.finalUrl).hostname + new URL(r.finalUrl).pathname;
        const signals: string[] = [];
        const loginUrl = /(login|signin|sign-in|sign_in|auth|accounts\.)/i.test(finalHost) && r.finalUrl !== url;
        if (loginUrl) signals.push(`redirected to ${r.finalUrl}`);
        if (/type=["']?password/i.test(r.body)) signals.push("password field on page");
        if (/\b(sign in|log in|login)\b/.test(text)) signals.push("'sign in' text on page");
        const biz = ["work email", "business email", "company name", "company size", "business verification", "tax id", "d-u-n-s", "registered business"].filter((k) => text.includes(k));
        signals.push(...biz.map((k) => `mentions "${k}"`));
        return {
          url, loads: r.status < 400, status: r.status, final_url: r.finalUrl,
          sign_in_required: loginUrl || /type=["']?password/i.test(r.body),
          business_details: biz.length > 0, signals, fetched_at: at,
        };
      } catch (e) {
        return { url, loads: false, status: null, final_url: url, sign_in_required: false, business_details: false, signals: [], error: (e as Error).message, fetched_at: at };
      }
    }, (c) => `loads=${c.loads} sign_in=${c.sign_in_required} business=${c.business_details}`);
  }
}
