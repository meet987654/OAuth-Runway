/** Sliding-window limiter, in memory (per server instance). 5 runs per IP per hour by default. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private max = 5, private windowMs = 60 * 60 * 1000, private now: () => number = Date.now) {}

  /** Records a hit if allowed. Returns retry-after seconds when refused. */
  take(key: string): { ok: true; remaining: number } | { ok: false; retryAfter: number } {
    const t = this.now();
    const list = (this.hits.get(key) ?? []).filter((x) => x > t - this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return { ok: false, retryAfter: Math.ceil((list[0]! + this.windowMs - t) / 1000) };
    }
    list.push(t);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (!v.some((x) => x > t - this.windowMs)) this.hits.delete(k);
    return { ok: true, remaining: this.max - list.length };
  }
}

/**
 * The client IP for the per-IP limit, from X-Forwarded-For. Each proxy appends the address it saw, so the
 * left-most entries are whatever the client sent (spoofable) and the trustworthy one is the entry added by the
 * outermost proxy we trust: `hops` from the right. Railway's edge appends the client address (1 hop; `next start`
 * only fills the header in when it's missing). TRUSTED_PROXY_HOPS overrides it for other setups.
 */
export function clientIp(headers: Headers, hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1)): string {
  const parts = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return "unknown";
  const h = Number.isInteger(hops) && hops >= 1 ? hops : 1;
  return parts[Math.max(0, parts.length - h)]!;
}
