/**
 * Free-tier quota awareness. Before a run starts we decide whether it can finish; if not, the run never starts
 * and the user sees "Free-tier quota reached. Try again in ~N min" (no guide, no failed run saved).
 *
 * Inputs, all stored (kv table) so the web server and the CLI share them:
 * - Groq: the last x-ratelimit-* headers per model (TPM and requests-per-day only; Groq sends no daily-token header),
 *   and "blocked until" after a 429 whose retry-after is longer than a minute (a daily limit, not TPM pacing).
 * - Groq daily tokens: estimated from our own run traces against the documented TPD, as a bucket that refills
 *   continuously at TPD per 24 h. (Observed: with ~200K of 200K used, Groq's retry-after was 1249 s for one call,
 *   which fits a continuous refill, not a fixed 24 h window.)
 * - Firecrawl: "blocked until" after a 429, and remaining credits from GET /v2/team/credit-usage.
 * Limits from https://console.groq.com/docs/rate-limits and https://docs.firecrawl.dev/rate-limits (free plans).
 */
import type { Store } from "./store";

/** Groq free tier, tokens per day (TPD), per model. */
export const GROQ_TPD: Record<string, number> = { "openai/gpt-oss-120b": 200_000, "openai/gpt-oss-20b": 200_000, "qwen/qwen3.8-27b": 200_000 };
/** Tokens one run typically spends per model (refined from past runs when there are any). */
export const DEFAULT_RUN_TOKENS = 15_000;
/** Firecrawl credits one run needs at most: 6 searches (2 credits per 10 results) + up to 4 JS scrapes. */
export const FIRECRAWL_RUN_CREDITS = 16;
const LONG_BLOCK_MS = 60_000;
const DAY = 24 * 60 * 60 * 1000;
const KEY = "quota";

export type GroqSnap = { at: number; tpm_remaining?: number; rpd_remaining?: number; rpd_reset_at?: number; blocked_until?: number; why?: string };
export type FirecrawlSnap = { at: number; blocked_until?: number; why?: string };
export type QuotaState = { groq: Record<string, GroqSnap>; firecrawl?: FirecrawlSnap };

// In-process state; persisted at the end of each run and merged with what's stored.
const live: QuotaState = { groq: {} };
export const resetLiveQuota = () => { live.groq = {}; delete live.firecrawl; };

/** "2m59.56s", "7.66s", "1h2m" -> ms. */
const dur = (s: string | null): number | undefined => {
  if (!s) return undefined;
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/);
  if (!m) return undefined;
  return ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000;
};

/** Called by the Groq client after every response. */
export function noteGroq(model: string, h: Headers, status: number, retryAfterMs: number | undefined, now = Date.now()) {
  const prev = live.groq[model];
  const snap: GroqSnap = { at: now };
  const tpm = h.get("x-ratelimit-remaining-tokens");
  const rpd = h.get("x-ratelimit-remaining-requests");
  if (tpm !== null) snap.tpm_remaining = Number(tpm);
  if (rpd !== null) {
    snap.rpd_remaining = Number(rpd);
    const reset = dur(h.get("x-ratelimit-reset-requests"));
    if (reset !== undefined) snap.rpd_reset_at = now + reset;
  }
  if (status === 429 && retryAfterMs !== undefined && retryAfterMs > LONG_BLOCK_MS) {
    snap.blocked_until = now + retryAfterMs;
    snap.why = `${model} returned 429 with retry-after ${Math.round(retryAfterMs / 1000)} s (daily limit)`;
  } else if (prev?.blocked_until && prev.blocked_until > now && status === 429) {
    snap.blocked_until = prev.blocked_until; snap.why = prev.why;
  }
  live.groq[model] = snap;
}

/** Called by the Firecrawl client on a 429. */
export function noteFirecrawl(status: number, retryAfterMs: number | undefined, now = Date.now()) {
  if (status !== 429) return;
  live.firecrawl = { at: now, blocked_until: now + (retryAfterMs ?? 60_000), why: `Firecrawl returned 429${retryAfterMs ? ` (retry-after ${Math.round(retryAfterMs / 1000)} s)` : ""}` };
}

const newer = <T extends { at: number }>(a: T | undefined, b: T | undefined) => (!a ? b : !b ? a : a.at >= b.at ? a : b);

export async function loadQuota(store: Store): Promise<QuotaState> {
  const saved = (await store.getKv<QuotaState>(KEY).catch(() => null)) ?? { groq: {} };
  const groq: Record<string, GroqSnap> = { ...saved.groq };
  for (const [m, s] of Object.entries(live.groq)) groq[m] = newer(groq[m], s)!;
  const fc = newer(saved.firecrawl, live.firecrawl);
  return { groq, ...(fc ? { firecrawl: fc } : {}) };
}

export async function persistQuota(store: Store) {
  await store.setKv(KEY, await loadQuota(store));
}

/** Bucket of size tpd, full 24 h ago, refilling at tpd per 24 h; our runs' tokens taken out as they happened. */
export function dailyTokensLeft(usage: { at: number; t: number }[], tpd: number, now: number): number {
  const rate = tpd / DAY;
  let level = tpd, t = now - DAY;
  for (const u of usage) {
    level = Math.min(tpd, level + (u.at - t) * rate) - u.t;
    t = u.at;
  }
  return Math.min(tpd, level + (now - t) * rate);
}

/** Busy answers, counted for /ops (busy runs save no trace). Counting starts when this was added. */
export type BusyLog = { count: number; first_at: number; last_at: number; by_source: Record<string, number> };
export async function noteBusy(store: Store, source: "web" | "cli", now = Date.now()) {
  const b = (await store.getKv<BusyLog>("busy_log").catch(() => null)) ?? { count: 0, first_at: now, last_at: now, by_source: {} };
  b.count++; b.last_at = now; b.by_source[source] = (b.by_source[source] ?? 0) + 1;
  await store.setKv("busy_log", b).catch(() => undefined);
}

export type Busy = { busy: true; message: string; retry_in_ms: number | null; reasons: string[] };

export const busyMessage = (ms: number | null) =>
  `Free-tier quota reached. Try again ${ms === null ? "later" : `in ~${Math.max(1, Math.ceil(ms / 60_000))} min`}`;

/** Groq models a run needs: resolve, and for extraction the primary OR its fallback (a group), plus an opt-in alt. */
export function runModels(m: { resolve: { model: string }; extract: { model: string }; extractAlt?: { model: string }; extractFallback?: { model: string } }): (string | string[])[] {
  return [m.resolve.model, m.extractFallback ? [m.extract.model, m.extractFallback.model] : m.extract.model, ...(m.extractAlt ? [m.extractAlt.model] : [])];
}

/**
 * Can a run start now? `models`: every Groq model the run will call; a group (array) is busy only when all its
 * members are (a fallback can stand in). `credits`: Firecrawl's remaining credits
 * (null = unknown, e.g. the check failed: not a reason to refuse). Returns null when the run can go ahead.
 */
export async function checkQuota(store: Store, opts: { models: (string | string[])[]; now?: number; firecrawl?: boolean; credits?: () => Promise<number | null> }): Promise<Busy | null> {
  const now = opts.now ?? Date.now();
  const q = await loadQuota(store);
  const reasons: string[] = [];
  const waits: (number | null)[] = [];
  const runs = (await store.runTokensSince(now - DAY).catch(() => [])).sort((a, b) => a.created_at - b.created_at);

  /** Why one Groq model can't take a run now, and for how long (the longest of its reasons). */
  const groqBusy = (m: string): { reasons: string[]; wait: number } | null => {
    const rs: string[] = [];
    const ws: number[] = [];
    const s = q.groq[m];
    // A daily-limit 429, or requests-per-day nearly used up.
    if (s?.blocked_until && s.blocked_until > now) { rs.push(s.why ?? `${m} blocked`); ws.push(s.blocked_until - now); }
    else if (s?.rpd_remaining !== undefined && s.rpd_remaining < 10 && (s.rpd_reset_at ?? 0) > now) {
      rs.push(`${m}: ${s.rpd_remaining} requests left today`); ws.push(s.rpd_reset_at! - now);
    }
    // Daily tokens, estimated from our own runs in the last 24 h.
    const tpd = GROQ_TPD[m];
    if (tpd) {
      const per = runs.map((r) => ({ at: r.created_at, t: (r.by_model[m]?.input ?? 0) + (r.by_model[m]?.output ?? 0) })).filter((x) => x.t > 0);
      const expected = per.length ? Math.ceil((per.reduce((a, x) => a + x.t, 0) / per.length) * 1.2) : DEFAULT_RUN_TOKENS;
      const left = dailyTokensLeft(per, tpd, now);
      if (left < expected) {
        const used = per.reduce((a, x) => a + x.t, 0);
        rs.push(`${m}: ~${Math.round(left / 1000)}K of ${tpd / 1000}K daily tokens left, a run needs ~${Math.round(expected / 1000)}K (estimate from our runs: ${Math.round(used / 1000)}K used in 24 h)`);
        ws.push(Math.ceil(((expected - left) / tpd) * DAY));
      }
    }
    return rs.length ? { reasons: rs, wait: Math.max(...ws) } : null;
  };

  for (const entry of opts.models) {
    const group = Array.isArray(entry) ? entry : [entry];
    const busy = group.map(groqBusy);
    if (busy.some((b) => b === null)) continue; // at least one model in the group can take the run
    for (const b of busy) reasons.push(...b!.reasons);
    waits.push(Math.min(...busy.map((b) => b!.wait))); // free when the first of them is
  }

  // Firecrawl.
  if (opts.firecrawl !== false) {
    const f = q.firecrawl;
    if (f?.blocked_until && f.blocked_until > now) { reasons.push(f.why ?? "Firecrawl rate limit"); waits.push(f.blocked_until - now); }
    const credits = opts.credits ? await opts.credits().catch(() => null) : null;
    if (credits !== null && credits < FIRECRAWL_RUN_CREDITS) { reasons.push(`Firecrawl: ${credits} credits left`); waits.push(null); }
  }

  if (!reasons.length) return null;
  const known = waits.filter((w): w is number => w !== null);
  const retry = waits.some((w) => w === null) ? null : Math.max(...known);
  return { busy: true, message: busyMessage(retry), retry_in_ms: retry, reasons };
}

/** The check for a run with these models (resolve, extract, extract-alt), plus Firecrawl when it has a key. */
export function quotaFor(store: Store, models: (string | string[])[], firecrawlKey: string | undefined, groq = true): () => Promise<Busy | null> {
  return () => checkQuota(store, { models: groq ? models : [], firecrawl: !!firecrawlKey, credits: firecrawlCredits(firecrawlKey) });
}

/** Firecrawl's remaining credits (GET /v2/team/credit-usage). Null when unknown. */
export function firecrawlCredits(apiKey: string | undefined): () => Promise<number | null> {
  return async () => {
    if (!apiKey) return null;
    const res = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", { headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const j = (await res.json()) as { data?: { remainingCredits?: number } };
    return typeof j.data?.remainingCredits === "number" ? j.data.remainingCredits : null;
  };
}
