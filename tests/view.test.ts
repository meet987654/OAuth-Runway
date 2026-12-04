import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Guide } from "@/lib/schema";
import { chipDetail, chipKind, diffGuides, evidenceCounts, guideState, hasScopeTiers, ledger, stateLabel, toChecklist, toMarkdown } from "@/lib/ui/view";

const load = (s: string) => Guide.parse(JSON.parse(readFileSync(join(import.meta.dirname, "..", "data", "guides", `${s}.json`), "utf8")));
const gmail = load("gmail");
const github = load("github");

describe("result states", () => {
  it("single grade: library guides grade, and the scope selection changes it", () => {
    expect(guideState(gmail, ["openid email profile"])).toMatchObject({ kind: "grade", grade: { grade: "B" } });
    expect(stateLabel(guideState(gmail, ["gmail.readonly"]))).toBe("Grade D");
  });
  it("range: a guide with grade_range shows the range label and recomputes per scope selection", () => {
    const g = { ...structuredClone(github), not_graded: "Not graded: review requirements unknown", grade_range: { min: "A" as const, max: "C" as const, max_kind: "app_review" as const, label: "A–C · review requirement unknown" } };
    expect(stateLabel(guideState(g))).toBe("A–C · review requirement unknown");
  });
  it("not graded and partial", () => {
    const g = { ...structuredClone(github), not_graded: "Not graded: review requirements unknown", partial: true, sections_failed: [{ section: "scopes", reason: "429" }] };
    expect(guideState(g)).toEqual({ kind: "not_graded", message: "Not graded: review requirements unknown", partial: true });
  });
  it("scope picker only when scopes have tiers or trigger review", () => {
    expect(hasScopeTiers(gmail)).toBe(true);
  });
});

describe("evidence", () => {
  it("chip kinds: estimate wins over uncertain; detail carries quote and source", () => {
    expect(chipKind({ kind: "uncertain", estimate: true, note: "ours" })).toBe("estimate");
    expect(chipDetail({ kind: "sourced", source_url: "https://x.test/a", quote: "Q", verified: true, fetched_at: "2026-12-04T10:00:00Z" })).toEqual({ quote: "Q", source: "https://x.test/a", verified: true, fetched: "2026-12-04" });
  });
  it("ledger lists every claim, and counts add up", () => {
    const rows = ledger(gmail);
    const c = evidenceCounts(gmail);
    expect(rows.length).toBe(c.total);
    expect(c.tested + c.sourced + c.uncertain + c.estimate).toBe(c.total);
    expect(rows.some((r) => r.section === "Scopes" && r.claim.startsWith("gmail.readonly"))).toBe(true);
  });
});

describe("exports", () => {
  it("Markdown keeps the page's section order and every sourced quote", () => {
    const md = toMarkdown(gmail, "https://example.test/guides/gmail");
    const order = ["## At a glance", "## The path", "## Scopes", "## Requirements & gotchas", "## Blockers", "## Agent checked", "## You do", "## Using it in Composio"].map((h) => md.indexOf(h));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // quotes behind steps, requirements and gotchas travel with the Markdown
    const cited = [...gmail.stages.flatMap((st) => st.steps.map((x) => x.evidence)), ...gmail.requirements.map((x) => x.evidence), ...gmail.gotchas.map((x) => x.evidence)];
    for (const e of cited.filter((x) => x.kind === "sourced")) expect(md).toContain(e.quote!);
  });
  it("checklist is all unchecked boxes", () => {
    const c = toChecklist(github);
    expect(c).toMatch(/- \[ \] /);
    expect(c).not.toMatch(/- \[x\]/);
  });
});

describe("re-check diff", () => {
  it("reports changed, added and removed claims; none for identical guides", () => {
    expect(diffGuides(gmail, structuredClone(gmail))).toEqual([]);
    const b = structuredClone(gmail);
    b.review.test_mode_user_cap = { value: 50, evidence: { kind: "uncertain", note: "changed" } };
    b.gotchas = b.gotchas.slice(1);
    b.requirements.push({ value: "New requirement", evidence: { kind: "uncertain", note: "n" } });
    const d = diffGuides(gmail, b);
    expect(d.find((x) => x.change === "changed" && x.claim === "Test-mode user cap")).toBeDefined();
    expect(d.filter((x) => x.change === "removed" && x.section === "Gotchas")).toHaveLength(1);
    expect(d.find((x) => x.change === "added")?.claim).toBe("New requirement");
  });
});
