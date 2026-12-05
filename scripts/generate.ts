/**
 * Live run from the terminal: pnpm generate "Pipedrive" [--no-cache] [--out dir]
 * Prints the step log, grade, uncertain count, time and tokens. Loads .env if present. Never prints keys.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collectEvidence } from "../lib/grade";
import { getModels } from "../lib/agent/llm";
import { runAgent } from "../lib/agent/pipeline";
import { quotaFor, runModels } from "../lib/agent/quota";
import { getStore } from "../lib/agent/store";
import { firecrawlScraper, firecrawlSearcher } from "../lib/agent/tools";

if (existsSync(".env")) process.loadEnvFile(".env");
const args = process.argv.slice(2);
const query = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--out").join(" ");
const outDir = args.includes("--out") ? args[args.indexOf("--out") + 1]! : null;
if (!query) throw new Error('usage: pnpm generate "App name" [--no-cache] [--out dir]');

const store = await getStore();
const models = await getModels();
console.log(`provider: ${models.provider} | resolve: ${models.resolve.model} | extract: ${models.extract.model}${models.extractAlt ? ` + ${models.extractAlt.model} (alternating)` : ""}${models.extractFallback ? ` (fallback ${models.extractFallback.model})` : ""} | budget: ${models.budgetMs / 1000} s | search: ${process.env.FIRECRAWL_API_KEY ? "firecrawl" : "none"} | db: ${process.env.DATABASE_URL?.startsWith("postgres") ? "postgres" : "sqlite"}`);
console.log(`query: ${JSON.stringify(query)}\n`);
const out = await runAgent(query, {
  models, store, budget: { ms: models.budgetMs },
  searcher: firecrawlSearcher(process.env.FIRECRAWL_API_KEY),
  scraper: firecrawlScraper(process.env.FIRECRAWL_API_KEY),
  useCache: !args.includes("--no-cache"),
  quota: quotaFor(store, runModels(models), process.env.FIRECRAWL_API_KEY, models.provider === "groq"),
  onEvent: (e) => console.log(`[${(e.ms ?? 0).toString().padStart(6)} ms] ${e.step.padEnd(8)} ${e.status.padEnd(5)} ${e.detail}`),
});

const ev = out.guide ? collectEvidence(out.guide) : [];
console.log(`\nstatus: ${out.status}${out.message ? ` (${out.message})` : ""}`);
if (out.reason) console.log(`reason: ${out.reason}`);
if (out.status === "busy") console.log(`quota: ${out.busy_reasons?.join("; ")}`);
if (out.guide) {
  if (out.grade) {
    console.log(`grade: ${out.grade.grade}: ${out.grade.reason}`);
    console.log(`first connection: ${out.grade.time_to_first_connection.label} | production: ${out.grade.time_to_production.label}`);
  } else {
    console.log(`grade: ${out.grade_range ? `${out.grade_range.label} (max assumes ${out.grade_range.max_kind})` : out.not_graded ?? "not graded"}`);
    for (const u of out.guide.unknowns ?? []) console.log(`  unknown ${u.field}: "${u.question}" (confirm with ${u.confirm_with})`);
  }
  if (out.guide.sections_failed?.length) console.log(`sections failed: ${out.guide.sections_failed.map((f) => `${f.section} (${f.reason})`).join("; ")}`);
  console.log(`evidence: ${ev.length} claims | tested ${ev.filter((e) => e.kind === "tested").length} | sourced ${ev.filter((e) => e.kind === "sourced").length} (verified ${ev.filter((e) => e.kind === "sourced" && e.verified).length}) | uncertain ${ev.filter((e) => e.kind === "uncertain").length} (of which ${ev.filter((e) => e.estimate).length} effort estimates)`);
  if (out.support) console.log(`support check: ${out.support.checked} checked, ${out.support.downgraded.length} downgraded${out.support.unchecked ? `, ${out.support.unchecked} unchecked` : ""}`);
  for (const d of out.support?.downgraded ?? []) console.log(`  not supported: "${d.claim}" vs "${d.quote}" (${d.reason})`);
  console.log(`verify: ${out.verify ? `${out.verify.found}/${out.verify.checked} quotes found, ${out.verify.downgraded.length} downgraded` : "n/a (cached)"}`);
  if (out.verify?.downgraded.length) for (const d of out.verify.downgraded) console.log(`  downgraded: ${d.url} :: "${d.quote}"`);
  if (out.grade) console.log(`confidence: ${out.grade.confidence.label} (${out.grade.confidence.note})`);
}
const t = out.trace;
console.log(`time: ${(t.ms / 1000).toFixed(1)} s | tokens: ${t.tokens.input} in + ${t.tokens.output} out | tool calls: ${t.tool_calls.length} | urls: ${t.urls.length}`);
for (const [m, u] of Object.entries(t.tokens.by_model)) console.log(`  ${m}: ${u.calls} calls, ${u.input} in + ${u.output} out`);
if (t.section_models) console.log(`sections: ${Object.entries(t.section_models).map(([s, m]) => `${s}=${m}`).join(", ")}`);
for (const c of t.llm_calls ?? []) console.log(`  call ${c.step.padEnd(14)} #${c.attempt} ${String(c.status).padEnd(5)} waiting ${c.waiting_ms} ms | request ${c.request_ms} ms | response ${c.response_ms} ms | groq queued ${c.queued_ms ?? "?"} ms, total ${c.server_ms ?? "?"} ms${c.error ? ` | ${c.error}` : ""}`);
if (outDir && out.guide) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${out.guide.slug}.json`), JSON.stringify(out.guide, null, 2));
  writeFileSync(join(outDir, `${out.guide.slug}.trace.json`), JSON.stringify({ ...t, verify: out.verify, downgrades: out.downgrades }, null, 2));
  console.log(`wrote ${join(outDir, out.guide.slug)}.json`);
}
process.exit(0);
