import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { docText, type Doc } from "@/lib/report/doc";
import type { OpsInput } from "@/lib/report/ops";
import { opsTiles, reportTiles } from "@/lib/report/tiles";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(tsx?|css)$/.test(f) ? [join(dir, f)] : []));
const appFiles = files("app");

describe("report tiles", () => {
  const doc = JSON.parse(readFileSync("docs/verification-report.json", "utf8")) as Doc;
  it("are read from the committed report and keep the AI-assisted labelling", () => {
    const t = reportTiles(doc);
    expect(t.map((x) => [x.label, x.value])).toEqual([
      ["AI-assisted check", "28 / 30"],
      ["Wilson 95% CI", "78.6%–98.1%"],
      ["Library rows", "23 / 24"],
      ["Agent rows", "5 / 6"],
    ]);
    expect(t[0]!.sub).toBe("93.3% correct · not verified by a person");
    // every figure on a tile is also in the report text
    for (const x of t) for (const n of x.value.match(/[\d.]+%?/g)!) expect(docText(doc)).toContain(n);
    expect(JSON.stringify(t)).not.toMatch(/human[- ]verified|hand[- ]checked|my verdict/i);
  });
  it("invent nothing when the results table is missing", () => {
    expect(reportTiles({ title: "x", intro: [], sections: [] })).toEqual([]);
  });
});

describe("ops tiles", () => {
  it("count runs, guides, failed sections and busy answers from the ops input", () => {
    const guide = (failed: number) => ({ sections_failed: Array.from({ length: failed }, (_, i) => ({ section: `s${i}`, reason: "429" })) });
    const input = {
      runs: [{}, {}, {}],
      libraryCount: 6,
      versions: [{ slug: "a", version: 1, guide: guide(2) }, { slug: "a", version: 2, guide: guide(0) }, { slug: "b", version: 1, guide: guide(1) }],
      busy: { count: 4, first_at: 0, by_source: { web: 4 } },
      quota: { groq: {} },
      now: 0,
    } as unknown as OpsInput;
    expect(opsTiles(input)).toEqual([
      { label: "Stored runs", value: "3" },
      { label: "Agent guides", value: "2", sub: "3 versions · 6 in the library" },
      { label: "Failed sections", value: "3", sub: "in 2 of 3 versions" },
      { label: "Busy answers", value: "4", sub: "quota reached, nothing run" },
    ]);
  });
});

describe("design system guards", () => {
  it("app/ uses only the design tokens (no raw Tailwind palette colours)", () => {
    const bad = appFiles.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\b(?:bg|text|border|ring|divide|from|to|fill|stroke|outline|decoration)-(?:zinc|gray|slate|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g)].map((m) => `${f}: ${m[0]}`));
    expect(bad).toEqual([]);
  });
  it("no emoji in the UI and no bold (700) weight", () => {
    const emoji = /\p{Extended_Pictographic}/u;
    for (const f of appFiles) {
      const s = readFileSync(f, "utf8");
      expect(emoji.test(s), f).toBe(false);
      expect(/\bfont-(bold|extrabold|black)\b/.test(s), f).toBe(false);
    }
  });
  it("icons come from lucide-react only", () => {
    const deps = Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies);
    expect(deps.filter((d) => /icon|radix|heroicons|fontawesome/i.test(d) && d !== "lucide-react")).toEqual([]);
  });
});
