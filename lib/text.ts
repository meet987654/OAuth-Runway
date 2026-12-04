/** Shared by check-quotes and the agent's verifier: same normalisation everywhere. */

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'",
  rdquo: '"', ldquo: '"', mdash: "-", ndash: "-", hellip: "...", copy: "(c)", reg: "(r)", trade: "(tm)",
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

/** HTML -> readable text. Drops scripts, styles and tags; keeps the words. */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article|td|th)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(body).replace(/[ \t\f\v ]+/g, " ").replace(/\n\s*/g, "\n").trim();
}

/**
 * Clean page text before passages are cut and sentences numbered (and, identically, before the verifier matches):
 * markdown images removed entirely, markdown links replaced by their text, bare URLs carrying a query string dropped
 * (signed URLs, tracking links), runs of spaces collapsed. Line breaks are kept: passages are built from lines.
 */
export function cleanText(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/[^\s)\]]*\?[^\s)\]]*/g, "")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lowercase, unify quotes/dashes, strip markdown emphasis and collapse whitespace. */
export function normalize(s: string): string {
  return decodeEntities(s)
    .normalize("NFKC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[​-‍﻿]/g, "")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    // Tag stripping leaves "word ." / "( word"; browsers show "word." / "(word". Make both forms match.
    .replace(/ ([.,;:!?)\]])/g, "$1")
    .replace(/([([]) /g, "$1")
    .toLowerCase()
    .trim();
}

/** Does `quote` appear in `page` (HTML or text)? Checks both the visible text and the raw source. */
export function containsQuote(page: string, quote: string): boolean {
  const q = normalize(quote);
  if (q.length === 0) return false;
  if (normalize(htmlToText(page)).includes(q)) return true;
  // Quotes are cut from cleaned text (lib/text.ts cleanText): match against the same cleaning.
  if (normalize(cleanText(htmlToText(page))).includes(q)) return true;
  // Some docs ship content inside JSON (Next.js RSC payloads); unescape and try the raw source too.
  const raw = page.replace(/\\"/g, '"').replace(/\n/g, " ").replace(/\u0026/g, "&").replace(/\u003c/g, "<").replace(/\u003e/g, ">");
  return normalize(htmlToText(raw)).includes(q);
}

export const USER_AGENT = "Mozilla/5.0 (compatible; oauth-runway-checker/0.1; +https://github.com/)";

export async function fetchPage(url: string, timeoutMs = 20000): Promise<{ status: number; finalUrl: string; html: string }> {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" },
  });
  return { status: res.status, finalUrl: res.url, html: await res.text() };
}
