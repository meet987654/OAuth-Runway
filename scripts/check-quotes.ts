// Fetch every source_url in every library guide and check its quote is on the page.
// Usage: tsx scripts/check-quotes.ts [--write] [--json]
//   --write  record the result in each evidence's `verified` field (quotes are never edited)
//   --json   also print the not-found list as JSON
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Guide, type Evidence } from "../lib/schema";
import { containsQuote, fetchPage } from "../lib/text";

const DIR = join(import.meta.dirname, "..", "data", "guides");
const WRITE = process.argv.includes("--write");
const JSON_OUT = process.argv.includes("--json");

type Hit = { app: string; path: string; ev: Evidence };

/** Walk a guide and return every evidence object with its JSON path. */
function walk(node: unknown, path: string, app: string, out: Hit[]): Hit[] {
  if (Array.isArray(node)) node.forEach((n, i) => walk(n, `${path}[${i}]`, app, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      const p = path ? `${path}.${k}` : k;
      if (k === "evidence" && v && typeof v === "object" && "kind" in v) out.push({ app, path, ev: v as Evidence });
      else walk(v, p, app, out);
    }
  }
  return out;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]!);
      }
    }),
  );
  return out;
}

const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
const raw = new Map<string, unknown>();
const hits: Hit[] = [];
let invalid = 0;

for (const f of files) {
  const data = JSON.parse(readFileSync(join(DIR, f), "utf8"));
  const parsed = Guide.safeParse(data);
  if (!parsed.success) {
    invalid++;
    console.error(`SCHEMA ✗ ${f}`);
    for (const iss of parsed.error.issues.slice(0, 10)) console.error(`   ${iss.path.join(".")}: ${iss.message}`);
    continue;
  }
  raw.set(f, data);
  walk(data, "", parsed.data.slug, hits);
}

const urls = [...new Set(hits.filter((h) => h.ev.kind === "sourced").map((h) => h.ev.source_url!))];
const pages = new Map<string, { status: number; html: string } | { error: string }>();
await pool(urls, 6, async (u) => {
  try {
    const { status, html } = await fetchPage(u);
    pages.set(u, { status, html });
  } catch (e) {
    pages.set(u, { error: (e as Error).message });
  }
});

type Row = { app: string; claims: number; sourced: number; found: number; notFound: number };
const rows = new Map<string, Row>();
const misses: { app: string; path: string; url: string; why: string; quote: string }[] = [];

for (const h of hits) {
  const r = rows.get(h.app) ?? { app: h.app, claims: 0, sourced: 0, found: 0, notFound: 0 };
  rows.set(h.app, r);
  r.claims++;
  if (h.ev.kind !== "sourced") continue;
  r.sourced++;
  const page = pages.get(h.ev.source_url!)!;
  let ok = false;
  let why = "quote not on page";
  if ("error" in page) why = `fetch failed: ${page.error}`;
  else if (page.status >= 400) why = `HTTP ${page.status}`;
  else ok = containsQuote(page.html, h.ev.quote!);
  if (ok) r.found++;
  else {
    r.notFound++;
    misses.push({ app: h.app, path: h.path, url: h.ev.source_url!, why, quote: h.ev.quote! });
  }
  if (WRITE) h.ev.verified = ok;
}

const table = [...rows.values()];
const total = table.reduce((a, r) => ({ app: "TOTAL", claims: a.claims + r.claims, sourced: a.sourced + r.sourced, found: a.found + r.found, notFound: a.notFound + r.notFound }),
  { app: "TOTAL", claims: 0, sourced: 0, found: 0, notFound: 0 });
const line = (c: string[]) => `| ${c.join(" | ")} |`;
console.log(`\nChecked ${urls.length} unique URLs across ${files.length} guides (${invalid} failed schema validation).\n`);
console.log(line(["app".padEnd(18), "claims", "sourced", "quote found", "not found"]));
console.log(line(["-".repeat(18), "------", "-------", "-----------", "---------"]));
for (const r of [...table, total])
  console.log(line([r.app.padEnd(18), String(r.claims).padStart(6), String(r.sourced).padStart(7), String(r.found).padStart(11), String(r.notFound).padStart(9)]));

if (misses.length) {
  console.log(`\nNot found (${misses.length}) — listed for review, not edited:`);
  for (const m of misses) console.log(`- ${m.app} | ${m.path} | ${m.why}\n    ${m.url}\n    "${m.quote.slice(0, 160)}${m.quote.length > 160 ? "…" : ""}"`);
  if (JSON_OUT) console.log(JSON.stringify(misses, null, 2));
}

if (WRITE) {
  for (const [f, data] of raw) writeFileSync(join(DIR, f), JSON.stringify(data, null, 2) + "\n");
  console.log(`\nWrote verified=true/false into ${raw.size} guide files.`);
}
process.exitCode = invalid > 0 ? 1 : 0;
