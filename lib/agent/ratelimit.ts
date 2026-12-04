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

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}
