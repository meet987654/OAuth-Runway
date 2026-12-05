/**
 * A tiny document model shared by docs/VERIFICATION.md (Markdown) and the /report and /ops pages (React), so the
 * file and the pages always say the same thing. Text is plain: no Markdown inside strings.
 */
export type Block =
  | { kind: "p"; text: string }
  | { kind: "note"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "link"; text: string; href: string };
export type Section = { title: string; blocks: Block[] };
export type Doc = { title: string; intro: Block[]; sections: Section[] };

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

function blockMd(b: Block): string {
  switch (b.kind) {
    case "p": return b.text;
    case "note": return `> ${b.text}`;
    case "list": return b.items.map((i) => `- ${i}`).join("\n");
    case "link": return `[${b.text}](${b.href})`;
    case "table":
      return [`| ${b.head.map(cell).join(" | ")} |`, `|${b.head.map(() => "---").join("|")}|`, ...b.rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
  }
}

export function docToMarkdown(d: Doc): string {
  const out = [`# ${d.title}`, "", ...d.intro.flatMap((b) => [blockMd(b), ""])];
  for (const s of d.sections) out.push(`## ${s.title}`, "", ...s.blocks.flatMap((b) => [blockMd(b), ""]));
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** All visible text (for wording tests). */
export function docText(d: Doc): string {
  const t = (b: Block) => (b.kind === "table" ? [...b.head, ...b.rows.flat()].join(" ") : b.kind === "list" ? b.items.join(" ") : b.text);
  return [d.title, ...d.intro.map(t), ...d.sections.flatMap((s) => [s.title, ...s.blocks.map(t)])].join("\n");
}

/** Never rounds up: truncates to one decimal. 0.93333 -> "93.3%". */
export const pct = (x: number) => `${(Math.floor(x * 1000 + 1e-9) / 10).toFixed(1)}%`;

/** Wilson score interval, 95% (z = 1.959964). */
export function wilson(k: number, n: number, z = 1.959964): { lo: number; hi: number } {
  if (n <= 0) throw new Error("wilson: n must be > 0");
  const p = k / n, z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { lo: Math.max(0, center - half), hi: Math.min(1, center + half) };
}

/** RFC 4180 CSV (quoted fields, doubled quotes, CRLF or LF, optional BOM) -> records keyed by header. */
export function parseCsv(text: string): Record<string, string>[] {
  const s = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (q) throw new Error("CSV: unterminated quoted field");
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => !(r.length === 1 && r[0] === ""));
  if (!head) throw new Error("CSV: empty file");
  return body.map((r, i) => {
    if (r.length !== head.length) throw new Error(`CSV: row ${i + 2} has ${r.length} fields, header has ${head.length}`);
    return Object.fromEntries(head.map((h, j) => [h, r[j]!]));
  });
}

export const toCsv = (head: string[], rows: Record<string, string>[]) => {
  const c = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return [head.join(","), ...rows.map((r) => head.map((h) => c(r[h] ?? "")).join(","))].join("\r\n") + "\r\n";
};
