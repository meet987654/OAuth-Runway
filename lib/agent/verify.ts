import { containsQuote } from "../text";
import type { Evidence, Guide } from "../schema";
import { collectEvidence } from "../grade";
import type { Fetcher } from "./tools";

export const QUOTE_NOT_FOUND = "quote not found on re-fetch";

export type VerifyReport = { checked: number; found: number; downgraded: { url: string; quote: string }[]; skipped: number; urls: string[] };

/**
 * Re-fetch every sourced URL and look for its quote (lib/text.ts normaliser).
 * Found -> verified: true. Not found (or the page failed) -> kind "uncertain", note "quote not found on re-fetch".
 * Mutates the guide in place. Claims whose page wasn't re-fetched before the deadline stay unverified and are counted as skipped.
 */
export async function verifyGuide(guide: Guide, fetcher: Fetcher, opts: { deadline: number; now?: () => number; concurrency?: number } = { deadline: Infinity }): Promise<VerifyReport> {
  const now = opts.now ?? Date.now;
  const sourced = collectEvidence(guide).filter((e) => e.kind === "sourced");
  const urls = [...new Set(sourced.map((e) => e.source_url!))];
  const pages = new Map<string, string | null>();
  const queue = [...urls];
  await Promise.all(
    Array.from({ length: Math.min(opts.concurrency ?? 6, queue.length) }, async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        const left = opts.deadline - now();
        if (left <= 500) continue; // out of time: leave unverified
        try {
          const r = await fetcher(u, { timeoutMs: Math.min(10_000, left) });
          pages.set(u, r.status < 400 ? r.body : null);
        } catch {
          pages.set(u, null);
        }
      }
    }),
  );
  const report: VerifyReport = { checked: 0, found: 0, downgraded: [], skipped: 0, urls };
  for (const e of sourced) {
    if (!pages.has(e.source_url!)) {
      report.skipped++;
      continue;
    }
    report.checked++;
    const html = pages.get(e.source_url!);
    if (html && e.quote && containsQuote(html, e.quote)) {
      e.verified = true;
      report.found++;
    } else {
      report.downgraded.push({ url: e.source_url!, quote: e.quote ?? "" });
      const ev = e as Evidence;
      ev.kind = "uncertain";
      ev.verified = false;
      ev.note = e.note ? `${QUOTE_NOT_FOUND}; ${e.note}` : QUOTE_NOT_FOUND;
    }
  }
  return report;
}
