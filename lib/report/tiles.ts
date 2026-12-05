/**
 * Stat tiles for the top of /report and /ops. Presentation only: /report's tiles are read back out of the committed
 * report document (so they can never disagree with docs/VERIFICATION.md), /ops's from the same input buildOps uses.
 * Nothing is invented: a figure that isn't found is left out.
 */
import { docText, pct, type Doc } from "./doc";
import type { OpsInput } from "./ops";

export type Tile = { label: string; value: string; sub?: string };

export function reportTiles(doc: Doc): Tile[] {
  const tables = [...doc.intro, ...doc.sections.flatMap((s) => s.blocks)].filter((b) => b.kind === "table");
  const t = tables.find((b) => b.head.map((h) => h.toLowerCase()).includes("correct") && b.rows.some((r) => r[0] === "All"));
  if (!t) return [];
  const col = t.head.findIndex((h) => h.toLowerCase() === "correct");
  const rowsCol = t.head.findIndex((h) => h.toLowerCase() === "rows");
  const tile = (name: string, label: string, sub?: string): Tile | null => {
    const r = t.rows.find((x) => x[0] === name);
    const k = Number(r?.[col]), n = Number(r?.[rowsCol]);
    if (!r || !Number.isInteger(k) || !Number.isInteger(n) || n <= 0) return null;
    return { label, value: `${k} / ${n}`, sub: `${pct(k / n)} correct${sub ? ` · ${sub}` : ""}` };
  };
  const ci = docText(doc).match(/Wilson 95% CI ([\d.]+%) to ([\d.]+%)/);
  return [
    tile("All", "AI-assisted check", "not verified by a person"),
    ci ? { label: "Wilson 95% CI", value: `${ci[1]}–${ci[2]}`, sub: "all rows" } : null,
    tile("Library", "Library rows"),
    tile("Agent", "Agent rows"),
  ].filter((x): x is Tile => x !== null);
}

export function opsTiles(input: OpsInput): Tile[] {
  const slugs = new Set(input.versions.map((v) => v.slug)).size;
  const failed = input.versions.flatMap((v) => v.guide.sections_failed ?? []).length;
  const withFailures = input.versions.filter((v) => v.guide.sections_failed?.length).length;
  return [
    { label: "Stored runs", value: String(input.runs.length) },
    { label: "Agent guides", value: String(slugs), sub: `${input.versions.length} versions · ${input.libraryCount} in the library` },
    { label: "Failed sections", value: String(failed), sub: `in ${withFailures} of ${input.versions.length} versions` },
    { label: "Busy answers", value: String(input.busy?.count ?? 0), sub: "quota reached, nothing run" },
  ];
}
