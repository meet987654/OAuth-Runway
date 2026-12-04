/**
 * Generate guides for a list of apps, one at a time, with pauses: run it when the free-tier quota is fresh.
 *   pnpm tsx scripts/pregenerate.ts [App ...] [--pause 90] [--max-wait 20] [--out dir]
 * Defaults to: Calendly, HubSpot, Asana, Pipedrive, Zoho CRM, Netflix.
 * Before each app the quota is checked. If it's busy for up to --max-wait minutes, it waits; longer, it stops (and
 * tells you when to resume with the remaining apps). Each run saves a new version; nothing is retried silently.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collectEvidence } from "../lib/grade";
import { getModels } from "../lib/agent/llm";
import { runAgent } from "../lib/agent/pipeline";
import { quotaFor } from "../lib/agent/quota";
import { getStore } from "../lib/agent/store";
import { firecrawlScraper, firecrawlSearcher } from "../lib/agent/tools";

export const DEFAULT_APPS = ["Calendly", "HubSpot", "Asana", "Pipedrive", "Zoho CRM", "Netflix"];

if (existsSync(".env")) process.loadEnvFile(".env");
const args = process.argv.slice(2);
const flag = (name: string, dflt: number) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : dflt);
const flagValues = new Set(["--pause", "--max-wait", "--out"].flatMap((f) => (args.includes(f) ? [args.indexOf(f) + 1] : [])));
const apps = args.filter((a, i) => !a.startsWith("--") && !flagValues.has(i));
const list = apps.length ? apps : DEFAULT_APPS;
const pauseMs = flag("--pause", 90) * 1000;
const maxWaitMs = flag("--max-wait", 20) * 60_000;
const outDir = args.includes("--out") ? args[args.indexOf("--out") + 1]! : null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const store = await getStore();
const models = await getModels();
const names = [models.resolve.model, models.extract.model, ...(models.extractAlt ? [models.extractAlt.model] : [])];
const quota = quotaFor(store, names, process.env.FIRECRAWL_API_KEY, models.provider === "groq");
console.log(`pregenerate: ${list.join(", ")} | models: ${names.join(", ")} | pause ${pauseMs / 1000} s | max wait ${maxWaitMs / 60_000} min\n`);

const summary: string[] = [];
for (const [i, app] of list.entries()) {
  // Quota first: wait if it frees up soon, otherwise stop and say what's left.
  for (;;) {
    const busy = await quota();
    if (!busy) break;
    console.log(`[${app}] ${busy.message}: ${busy.reasons.join("; ")}`);
    if (busy.retry_in_ms === null || busy.retry_in_ms > maxWaitMs) {
      const left = list.slice(i);
      console.log(`\nstopping. Resume later with: pnpm tsx scripts/pregenerate.ts ${left.map((a) => JSON.stringify(a)).join(" ")}`);
      summary.push(...left.map((a) => `${a.padEnd(12)} not run (quota)`));
      printSummary();
      process.exit(0);
    }
    console.log(`[${app}] waiting ${Math.ceil(busy.retry_in_ms / 60_000)} min`);
    await sleep(busy.retry_in_ms + 5_000);
  }

  const t0 = Date.now();
  console.log(`[${app}] run ${i + 1}/${list.length}`);
  const out = await runAgent(app, {
    models, store, budget: { ms: models.budgetMs }, useCache: false,
    searcher: firecrawlSearcher(process.env.FIRECRAWL_API_KEY),
    scraper: firecrawlScraper(process.env.FIRECRAWL_API_KEY),
    onEvent: (e) => { if (e.status === "error" || e.step === "grade") console.log(`[${app}] ${e.step} ${e.status}: ${e.detail}`); },
  });
  const ev = out.guide ? collectEvidence(out.guide) : [];
  const result = out.grade ? `grade ${out.grade.grade}` : out.grade_range ? out.grade_range.label : out.not_graded ?? out.message ?? out.status;
  const line = `${app.padEnd(12)} ${out.status.padEnd(8)} ${result} | sourced ${ev.filter((e) => e.kind === "sourced").length}, uncertain ${ev.filter((e) => e.kind === "uncertain").length} | ${((Date.now() - t0) / 1000).toFixed(0)} s${out.trace.section_models ? ` | ${Object.values(out.trace.section_models).join(" / ")}` : ""}`;
  console.log(`[${app}] ${line}\n`);
  summary.push(line);
  if (outDir && out.guide) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, `${out.guide.slug}.json`), JSON.stringify(out.guide, null, 2));
  }
  if (i < list.length - 1) await sleep(pauseMs);
}
printSummary();
process.exit(0);

function printSummary() {
  console.log("\nsummary");
  for (const s of summary) console.log(`  ${s}`);
}
