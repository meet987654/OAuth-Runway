/** Loads the report's inputs from disk and the store (used by scripts/report.ts and the /report page). */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getStore } from "../agent/store";
import { libraryGuides } from "../guides";
import { parseCsv } from "./doc";
import type { Overlap, ReportInput } from "./verification";

export const SAMPLE_CSV = join(process.cwd(), "docs", "verification-sample.csv");

export async function loadReportInput(now = new Date(), csvPath = SAMPLE_CSV): Promise<ReportInput> {
  const [csv, corrections, library, store] = await Promise.all([
    readFile(csvPath, "utf8"),
    readFile(join(process.cwd(), "docs", "CORRECTIONS.md"), "utf8"),
    libraryGuides(),
    getStore(),
  ]);
  const overlap: Overlap[] = [];
  for (const g of library) {
    const saved = await store.getGuide(g.slug).catch(() => null);
    if (saved && saved.guide.generated.by === "agent") overlap.push({ slug: g.slug, library: g, agent: { guide: saved.guide, version: saved.version ?? 1 } });
  }
  return { rows: parseCsv(csv), library, overlap, runs: await store.listRuns(100_000), corrections, generatedAt: now.toISOString().slice(0, 10) };
}
