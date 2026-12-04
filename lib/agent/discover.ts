/**
 * Deterministic discovery (free-tier design): no LLM tool loop.
 * Fixed searches -> keep the provider's official domains (+ docs.composio.dev) -> fetch at most 6 pages ->
 * keep verbatim passages around OAuth terms, at most ~1,500 tokens per page -> number every sentence [P{n}.S{m}].
 * The model cites sentence ids; code builds quotes from them. Quotes are selected, never written.
 */
import { cleanText } from "../text";
import type { Resolution } from "./draft";
import type { Page, SearchHit } from "./tools";

/** 8 (was 6): the three review-policy queries need room without crowding out scopes and limits pages. */
export const MAX_DOC_PAGES = 8;
/** ~1,500 tokens at ~4 chars per token. */
export const PAGE_PASSAGE_CHARS = 6_000;
export const COMPOSIO_DOCS = "docs.composio.dev";

/** Order matters: pages are picked round-robin across queries, so the review-gate queries come early. */
export const searchQueries = (app: string) => [
  `${app} OAuth app register`,
  `${app} app review OR verification OR marketplace`,
  `${app} OAuth scopes`,
  `${app} publish app marketplace requirements`,
  `${app} API rate limits`,
  `${app} app approval process public app`,
  `${app} partner program app listing review`,
  `${app} marketplace publish app review OR approval OR listing`,
  `${app} developer API`,
  `${app} public API discontinued OR deprecated`,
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
  "public api", "developer api", "discontinued", "deprecated", "no longer",
];

/**
 * Shared hosting platforms: many companies live under one registrable domain, so only the exact hostname from
 * resolve is official there (pipedrive.readme.io), never the whole domain (readme.io).
 */
export const SHARED_HOSTING = ["readme.io", "gitbook.io", "notion.site", "github.io", "zendesk.com", "intercom.help", "helpscoutdocs.com", "webflow.io", "vercel.app"];
const isShared = (host: string) => SHARED_HOSTING.includes(registrableDomain(host));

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

/**
 * The provider's own domains from resolve (homepage, docs, console, OAuth hosts, declared domains): registrable
 * domains, except on shared hosting, where only the exact hostname counts (a bare "readme.io" is dropped).
 */
export function officialDomains(r: Resolution): string[] {
  const hosts = [r.homepage, r.developer_docs_url, r.developer_console_url, ...r.oauth_hosts, ...r.official_domains, ...r.docs_hosts, ...r.review_hosts].map(hostOf).filter((h): h is string => !!h);
  const out = hosts.map((h) => {
    if (!isShared(h)) return registrableDomain(h);
    return SHARED_HOSTING.includes(h) ? null : h;
  });
  return [...new Set(out.filter((d): d is string => !!d))];
}

export function isOfficial(url: string, domains: string[]): boolean {
  const h = hostOf(url);
  if (!h) return false;
  if (h === COMPOSIO_DOCS) return true;
  return domains.some((d) => (isShared(d) ? h === d : h === d || h.endsWith(`.${d}`)));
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
  const lines = cleanText(page.text).split("\n").map((l) => l.trim()).filter(Boolean);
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
const REVIEW_TERMS = ["review", "verify", "verification", "approval", "approved", "marketplace", "publish", "listing", "submit", "partner", "days", "weeks"];
export const SECTION_TERMS: Record<"setup" | "scopes" | "review_gate" | "review_details" | "limits", string[]> = {
  setup: ["oauth", "redirect", "client id", "client_id", "consent", "register", "third-party", "third party", "partner", "developer program", "access token", "public api", "developer api", "discontinued", "deprecated", "no longer"],
  scopes: ["scope", "permission", "consent"],
  review_gate: REVIEW_TERMS,
  review_details: [...REVIEW_TERMS, "security", "assessment", "paid", "plan", "test", "users"],
  limits: ["rate limit", "expire", "refresh token", "access token", "data center", "data centre", "datacenter", "region", "limit"],
};

// ---------------------------------------------------------------- numbered sentences (selected quotes)

export type Sentence = { id: string; text: string; start: number; end: number };
export type NumberedPassage = Passage & { id: string; sentences: Sentence[] };

/**
 * Sentence spans of a passage: split after . ! ? followed by whitespace, and at line breaks. Each sentence is an
 * exact substring of the passage (offsets kept), trimmed of surrounding whitespace only.
 */
export function splitSentences(text: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  const re = /[.!?]+(?=\s)|\n/g;
  let from = 0;
  const push = (a: number, b: number) => {
    while (a < b && /\s/.test(text[a]!)) a++;
    while (b > a && /\s/.test(text[b - 1]!)) b--;
    if (b > a) spans.push({ start: a, end: b });
  };
  for (const m of text.matchAll(re)) {
    const end = m[0] === "\n" ? m.index! : m.index! + m[0].length;
    push(from, end);
    from = m.index! + m[0].length;
  }
  push(from, text.length);
  return spans;
}

/** Number passages P1..Pn (in order) and their sentences P{n}.S1..S{m}. */
export function numberPassages(passages: Passage[]): NumberedPassage[] {
  return passages.map((p, i) => {
    const id = `P${i + 1}`;
    return { ...p, id, sentences: splitSentences(p.text).map((sp, j) => ({ id: `${id}.S${j + 1}`, text: p.text.slice(sp.start, sp.end), ...sp })) };
  });
}

export type CiteResult = { ok: true; url: string; quote: string; ids: string[] } | { ok: false; reason: string };

/**
 * Build a quote from cited sentence ids. All ids must exist. The quote is the exact passage text from the first
 * cited sentence through the contiguous run that follows it in the same passage; cited ids outside that run are
 * left out (a quote is one contiguous piece of the page). The model never writes quote text.
 */
export function resolveCites(ids: string[], numbered: NumberedPassage[]): CiteResult {
  if (!ids.length) return { ok: false, reason: "no cite_ids" };
  const byId = new Map<string, { p: NumberedPassage; idx: number }>();
  for (const p of numbered) p.sentences.forEach((s, idx) => byId.set(s.id, { p, idx }));
  const unknown = ids.filter((id) => !byId.has(id.trim()));
  if (unknown.length) return { ok: false, reason: `unknown cite id ${unknown.join(", ")}` };
  const hits = ids.map((id) => byId.get(id.trim())!);
  const p = hits[0]!.p;
  const idxs = [...new Set(hits.filter((h) => h.p === p).map((h) => h.idx))].sort((a, b) => a - b);
  let last = idxs[0]!;
  for (const i of idxs.slice(1)) if (i === last + 1) last = i; else break;
  const first = p.sentences[idxs[0]!]!;
  const end = p.sentences[last]!;
  const used = p.sentences.slice(idxs[0]!, last + 1).map((s) => s.id);
  return { ok: true, url: p.url, quote: p.text.slice(first.start, end.end), ids: used };
}

/** Numbered passages for one section, grouped by source URL, within a char budget (~4 chars per token). */
export function sectionSources(numbered: NumberedPassage[], section: keyof typeof SECTION_TERMS, maxChars: number): string {
  const terms = SECTION_TERMS[section];
  const rel = numbered.filter((p) => terms.some((t) => p.text.toLowerCase().includes(t)));
  const byUrl = new Map<string, string[]>();
  let used = 0;
  for (const p of rel) {
    const block = p.sentences.map((s) => `[${s.id}] ${s.text}`).join("\n");
    if (used + block.length > maxChars) continue;
    used += block.length;
    byUrl.set(p.url, [...(byUrl.get(p.url) ?? []), block]);
  }
  return [...byUrl].map(([url, blocks]) => `<source url="${url}">\n${blocks.join("\n")}\n</source>`).join("\n\n");
}
