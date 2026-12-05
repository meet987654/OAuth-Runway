/** The committed report snapshot (written by scripts/report.ts with docs/VERIFICATION.md). */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Doc } from "./doc";

export const REPORT_JSON = join(process.cwd(), "docs", "verification-report.json");

export async function loadReportSnapshot(): Promise<Doc> {
  const doc = JSON.parse(await readFile(REPORT_JSON, "utf8")) as Doc;
  if (!doc?.title || !Array.isArray(doc.sections)) throw new Error("docs/verification-report.json is not a report; run pnpm report");
  return doc;
}
