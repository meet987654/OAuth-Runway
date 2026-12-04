/**
 * Deterministic discovery (free-tier design): no LLM tool loop.
 * Fixed searches -> keep the provider's official domains (+ docs.composio.dev) -> fetch at most 6 pages ->
 * keep verbatim passages around OAuth terms, at most ~1,500 tokens per page.
 */
import type { Resolution } from "./draft";
import type { Page, SearchHit } from "./tools";

export const MAX_DOC_PAGES = 6;
/** ~1,500 tokens at ~4 chars per token. */
export const PAGE_PASSAGE_CHARS = 6_000;
export const COMPOSIO_DOCS = "docs.composio.dev";

export const searchQueries = (app: string) => [
  `${app} OAuth app register`,
  `${app} OAuth scopes`,
  `${app} app review OR verification OR marketplace`,
  `${app} API rate limits`,
];

/**
 * The user's term list, plus a few that the four sections need to find their facts
 * (tokens and expiry for gotchas, data centres and regions for Zoho-style multi-region apps,
 * partner / third-party wording for "no public OAuth").
 */
export const OAUTH_TERMS = [
  "oauth", "scope", "review", "verify", "verification", "redirect", "consent", "client id", "client_id", "approval",
  "marketplace", "publish", "rate limit",
  "access token", "refresh token", "expire", "data center", "data centre", "datacenter", "region", "third-party", "third party", "partner", "developer program",
];

/** Registrable domain, naive eTLD+1 (handles two-part suffixes like co.uk, com.au). */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const sld = parts[parts.length - 2]!;
  const twoPart = parts[parts.length - 1]!.length === 2 && ["co", "com", "net", "org", "gov", "ac", "edu"].includes(sld);
  return parts.slice(twoPart ? -3 : -2).join(".");
}

const hostOf = (u: string | null | undefined): string | null => {
  if (!u) return null;
  try {
    return new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).hostname;
  } catch {
    return null;
  }
};

/** The provider's own domains from resolve (homepage, docs, console, OAuth hosts, declared domains). */
export function officialDomains(r: Resolution): string[] {
  const hosts = [r.homepage, r.developer_docs_url, r.developer_console_url, ...r.oauth_hosts, ...r.official_domains].map(hostOf).filter((h): h is string => !!h);
  return [...new Set(hosts.map(registrableDomain))];
}

export function isOfficial(url: string, domains: string[]): boolean {
  const h = hostOf(url);
  if (!h) return false;
  if (h === COMPOSIO_DOCS) return true;
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

const canon = (u: string) => {
  try {
    const x = new URL(u);
    x.hash = "";
    return x.toString();
  } catch {
    return u;
  }
};

/** Pick up to MAX_DOC_PAGES official URLs: the resolved docs URL first, then search hits in query order. */
export function pickPages(r: Resolution, hitsPerQuery: SearchHit[][], max = MAX_DOC_PAGES): { picked: string[]; dropped: string[] } {
  const domains = officialDomains(r);
  const picked: string[] = [];
  const dropped: string[] = [];
  const add = (u: string | null | undefined) => {
    if (!u) return;
    const c = canon(u);
    if (picked.includes(c) || dropped.includes(c)) return;
    if (!isOfficial(c, domains)) dropped.push(c);
    else if (picked.length < max) picked.push(c);
  };
  add(r.developer_docs_url);
  // Round-robin across queries so each topic (register, scopes, review, limits) gets a page before any gets two.
  const longest = Math.max(0, ...hitsPerQuery.map((h) => h.length));
  for (let i = 0; i < longest; i++) for (const hits of hitsPerQuery) add(hits[i]?.url);
  return { picked, dropped };
}

export type Passage = { url: string; text: string; terms: string[] };

/**
 * Verbatim passages around OAuth terms: each matching line plus one line either side, merged, in page order.
 * Text is copied as-is from the page text so quotes taken from it survive the verifier.
 */
export function extractPassages(page: Page, maxChars = PAGE_PASSAGE_CHARS, terms = OAUTH_TERMS): Passage[] {
  const lines = page.text.split("\n").map((l) => l.trim()).filter(Boolean);
  const hit = lines.map((l) => {
    const low = l.toLowerCase();
    return terms.filter((t) => low.includes(t));
  });
  const keep = new Set<number>();
  hit.forEach((h, i) => {
    if (h.length) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < lines.length) keep.add(j);
  });
  const out: Passage[] = [];
  let cur: { idx: number[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = cur.idx.map((i) => lines[i]).join("\n");
    const t = [...new Set(cur.idx.flatMap((i) => hit[i]!))];
    out.push({ url: page.url, text, terms: t });
    cur = null;
  };
  [...keep].sort((a, b) => a - b).forEach((i) => {
    if (cur && i === cur.idx[cur.idx.length - 1]! + 1) cur.idx.push(i);
    else {
      flush();
      cur = { idx: [i] };
    }
  });
  flush();
  // Cap per page: keep passages in page order until the budget is used; cut a long last passage at a line break.
  const capped: Passage[] = [];
  let used = 0;
  for (const p of out) {
    if (used >= maxChars) break;
    const room = maxChars - used;
    const text = p.text.length <= room ? p.text : p.text.slice(0, p.text.lastIndexOf("\n", room) > 0 ? p.text.lastIndexOf("\n", room) : room);
    if (text) capped.push({ ...p, text });
    used += text.length + 1;
  }
  return capped;
}

/** Terms that pull passages into each extraction section. */
const REVIEW_TERMS = ["review", "verify", "verification", "approval", "marketplace", "publish", "partner", "days", "weeks"];
export const SECTION_TERMS: Record<"setup" | "scopes" | "review_gate" | "review_details" | "limits", string[]> = {
  setup: ["oauth", "redirect", "client id", "client_id", "consent", "register", "third-party", "third party", "partner", "developer program", "access token"],
  scopes: ["scope", "permission", "consent"],
  review_gate: REVIEW_TERMS,
  review_details: [...REVIEW_TERMS, "security", "assessment", "paid", "plan", "test", "users"],
  limits: ["rate limit", "expire", "refresh token", "access token", "data center", "data centre", "datacenter", "region", "limit"],
};

/** Passages for one section, labelled by source URL, within a char budget (~4 chars per token). */
export function sectionSources(passages: Passage[], section: keyof typeof SECTION_TERMS, maxChars: number): string {
  const terms = SECTION_TERMS[section];
  const rel = passages.filter((p) => terms.some((t) => p.text.toLowerCase().includes(t)));
  const byUrl = new Map<string, string[]>();
  let used = 0;
  for (const p of rel) {
    if (used + p.text.length > maxChars) continue;
    used += p.text.length;
    byUrl.set(p.url, [...(byUrl.get(p.url) ?? []), p.text]);
  }
  return [...byUrl].map(([url, texts]) => `<source url="${url}">\n${texts.join("\n...\n")}\n</source>`).join("\n\n");
}
