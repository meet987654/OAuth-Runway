/**
 * Warm the store: generate guides for a list of apps, one at a time, with pauses. Run it when the free-tier
 * quota is fresh. (Not named "pregenerate": pnpm would run that as a pre-hook of "generate".)
 *   pnpm warm [App ...] [--only "Calendly,HubSpot"] [--force] [--pause 90] [--max-wait 20] [--out dir]
 * Defaults to: Calendly, HubSpot, Asana, Pipedrive, Zoho CRM, Netflix. Apps that already have a done guide
 * (library, or stored and not partial) are skipped unless --force. Before each app the quota is checked: busy for
 * up to --max-wait minutes, it waits; longer, it stops and prints how to resume. Nothing is retried silently.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collectEvidence } from "../lib/grade";
import { libraryGuides } from "../lib/guides";
import { getModels } from "../lib/agent/llm";
import { runAgent } from "../lib/agent/pipeline";
import { quotaFor, runModels } from "../lib/agent/quota";
import { getStore } from "../lib/agent/store";
import { firecrawlScraper, firecrawlSearcher } from "../lib/agent/tools";
import { isDone, parseWarmArgs, warmSlug } from "../lib/agent/warm";

if (existsSync(".env")) process.loadEnvFile(".env");
const args = parseWarmArgs(process.argv.slice(2));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const store = await getStore();
const library = new Set((await libraryGuides()).map((g) => g.slug));
const summary: string[] = [];
const list: string[] = [];
for (const app of args.apps) {
  const slug = warmSlug(app);
  const done = library.has(slug) ? "library guide" : isDone((await store.getGuide(slug).catch(() => null))?.guide) ? "done guide in the store" : null;
  if (done && !args.force) summary.push(`${app.padEnd(12)} skipped (${done}; --force to re-run)`);
  else list.push(app);
}
if (!list.length) {
  printSummary();
  process.exit(0);
}

const models = await getModels();
const quota = quotaFor(store, runModels(models), process.env.FIRECRAWL_API_KEY, models.provider === "groq");
console.log(`warm: ${list.join(", ")} | extract ${models.extract.model}${models.extractFallback ? ` (fallback ${models.extractFallback.model})` : ""}${models.extractAlt ? ` + ${models.extractAlt.model}` : ""} | pause ${args.pauseMs / 1000} s | max wait ${args.maxWaitMs / 60_000} min\n`);

for (const [i, app] of list.entries()) {
  // Quota first: wait if it frees up soon, otherwise stop and say what's left.
  for (;;) {
    const busy = await quota();
    if (!busy) break;
    console.log(`[${app}] ${busy.message}: ${busy.reasons.join("; ")}`);
    if (busy.retry_in_ms === null || busy.retry_in_ms > args.maxWaitMs) {
      const left = list.slice(i);
      console.log(`\nstopping. Resume later with: pnpm warm --only ${JSON.stringify(left.join(","))}`);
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
  if (args.outDir && out.guide) {
    mkdirSync(args.outDir, { recursive: true });
    writeFileSync(join(args.outDir, `${out.guide.slug}.json`), JSON.stringify(out.guide, null, 2));
  }
  if (i < list.length - 1) await sleep(args.pauseMs);
}
printSummary();
process.exit(0);

function printSummary() {
  console.log("\nsummary");
  for (const s of summary) console.log(`  ${s}`);
}
