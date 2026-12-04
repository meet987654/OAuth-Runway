import { containsQuote } from "../text";
import type { Guide } from "../schema";
import type { Fetcher } from "./tools";

export const COMPOSIO_BADGE = "Composio-managed OAuth available";
export const composioToolkitUrl = (slug: string) => `https://docs.composio.dev/toolkits/${encodeURIComponent(slug)}`;

/**
 * Deterministic check of Composio's toolkit page (the managed-auth list itself is rendered client-side).
 * The badge present -> managed OAuth, sourced with the badge as the quote. Page exists without the badge -> bring your own app.
 * No toolkit page -> unknown (uncertain).
 */
export async function checkComposio(slugs: string[], fetcher: Fetcher, now: () => Date, take: () => void): Promise<{ composio: Guide["composio"]; tried: string[] }> {
  const tried: string[] = [];
  for (const raw of [...new Set(slugs.map((s) => s.toLowerCase().replace(/[^a-z0-9_]/g, "")).filter(Boolean))].slice(0, 2)) {
    const url = composioToolkitUrl(raw);
    tried.push(url);
    take();
    try {
      const r = await fetcher(url);
      if (r.status >= 400) continue;
      const at = now().toISOString();
      if (containsQuote(r.body, COMPOSIO_BADGE)) {
        return { composio: { toolkit_slug: raw, managed_oauth: { value: true, evidence: { kind: "sourced", source_url: url, quote: COMPOSIO_BADGE, fetched_at: at } } }, tried };
      }
      return {
        composio: { toolkit_slug: raw, managed_oauth: { value: false, evidence: { kind: "uncertain", source_url: url, note: `Composio toolkit page has no "${COMPOSIO_BADGE}" badge: bring your own OAuth app` } } },
        tried,
      };
    } catch {
      /* try the next slug */
    }
  }
  return { composio: { managed_oauth: { value: false, evidence: { kind: "uncertain", note: `no Composio toolkit page found (tried ${tried.join(", ") || "nothing"})` } } }, tried };
}
