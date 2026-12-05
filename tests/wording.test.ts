import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/report/doc";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(tsx?|css|json|md)$/.test(f) ? [join(dir, f)] : []));

describe("no person-verified wording while every check is AI-only", () => {
  const rows = parseCsv(readFileSync("docs/verification-sample.csv", "utf8"));
  const personChecked = rows.some((r) => r.checked_by?.trim() === "me");

  it("the sample has a checked_by column", () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => "checked_by" in r)).toBe(true);
  });

  it('app/ and lib/ never say "hand-checked" or "human-verified" unless a CSV row has checked_by = me', () => {
    if (personChecked) return; // a person checked at least one row: the words may be earned
    const hits = ["app", "lib"].flatMap(files).flatMap((f) =>
      readFileSync(f, "utf8").split("\n").flatMap((line, i) => (/hand[- ]?checked|human[- ]?verified/i.test(line) ? [`${f}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
