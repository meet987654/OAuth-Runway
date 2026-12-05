/**
 * Writes docs/VERIFICATION.md and docs/verification-report.json (the same report; /report renders the JSON, so a
 * deployed server with its own store shows exactly what was committed) from docs/verification-sample.csv, the
 * library guides and the stored runs.
 *   pnpm report [--csv path] [--out path]   (defaults: docs/verification-sample.csv -> docs/VERIFICATION.md)
 * No network calls. Fails loudly (exit 1, every problem listed) when the sample is incomplete or inconsistent.
 */
import { writeFileSync } from "node:fs";
import { docToMarkdown } from "../lib/report/doc";
import { loadReportInput, SAMPLE_CSV } from "../lib/report/load";
import { buildVerificationReport } from "../lib/report/verification";

const args = process.argv.slice(2);
const opt = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const out = opt("--out") ?? "docs/VERIFICATION.md";
try {
  const doc = buildVerificationReport(await loadReportInput(new Date(), opt("--csv") ?? SAMPLE_CSV));
  writeFileSync(out, docToMarkdown(doc));
  const json = out.replace(/VERIFICATION\.md$/, "verification-report.json");
  if (json !== out) writeFileSync(json, JSON.stringify(doc, null, 2) + "\n");
  console.log(`wrote ${out}${json !== out ? ` and ${json}` : ""}`);
  process.exit(0);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
