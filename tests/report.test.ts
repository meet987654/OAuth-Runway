import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docText, docToMarkdown, parseCsv, pct, toCsv, wilson } from "@/lib/report/doc";
import { BANNED_WHILE_AI_ONLY, COLUMNS, buildVerificationReport, compareField, validateRows, type ReportInput } from "@/lib/report/verification";
import { buildOps } from "@/lib/report/ops";
import type { RunTrace } from "@/lib/agent/store";
import type { Guide } from "@/lib/schema";
import github from "@/data/guides/github.json";
import slack from "@/data/guides/slack.json";

const LIB = [github, slack] as unknown as Guide[];
const WEAK: Record<string, string> = { V01: "Paid tier required: no", V02: "Wait: no wait", V10: "Wait: no wait", V19: "Security assessment: no", V20: "Wait: no wait" };

/** 30 rows shaped like docs/verification-sample.csv after the AI verdicts were loaded. */
function rows(over: Record<string, Partial<Record<(typeof COLUMNS)[number], string>>> = {}) {
  return Array.from({ length: 30 }, (_, i) => {
    const id = `V${String(i + 1).padStart(2, "0")}`;
    const partial = id === "V04" || id === "V30";
    return {
      id, app: i < 24 ? "GitHub" : "Zoho CRM", origin: i < 24 ? "library" : "agent", field: "gotcha", claim: WEAK[id] ?? `claim ${id}`,
      evidence_kind: "sourced", source_url: "https://example.com", quote: `quote ${id}`, ai_verdict_raw: partial ? "partial" : "supported",
      my_verdict: partial ? "corrected" : "correct", my_note: partial ? `note for ${id}, kept verbatim` : "Quote appears verbatim.", checked_by: "ai",
      ...over[id],
    };
  });
}
const input = (r: Record<string, string>[] = rows(), extra: Partial<ReportInput> = {}): ReportInput => ({ rows: r, library: LIB, overlap: [], runs: [], corrections: "## 1. First\n## 2. Second\n", generatedAt: "2026-12-05", ...extra });

describe("numbers", () => {
  it("percentages are truncated, never rounded up", () => {
    expect(pct(28 / 30)).toBe("93.3%");
    expect(pct(0.98169)).toBe("98.1%");
    expect(pct(1)).toBe("100.0%");
    expect(pct(0.07)).toBe("7.0%");
  });
  it("Wilson 95% interval", () => {
    const ci = wilson(28, 30);
    expect(ci.lo).toBeCloseTo(0.7868, 3);
    expect(ci.hi).toBeCloseTo(0.9815, 3);
    expect(wilson(30, 30).hi).toBe(1);
    expect(() => wilson(0, 0)).toThrow();
  });
  it("CSV round trip: quotes, commas, newlines, BOM", () => {
    const head = ["a", "b"];
    const data = [{ a: 'say "hi", ok', b: "line1\nline2" }, { a: "", b: "x" }];
    expect(parseCsv("﻿" + toCsv(head, data))).toEqual(data);
    expect(() => parseCsv('a,b\r\n"open,1\r\n')).toThrow(/unterminated/);
    expect(() => parseCsv("a,b\r\n1\r\n")).toThrow(/row 2 has 1 fields/);
  });
});

describe("sample validation fails loudly", () => {
  it("empty verdicts: every empty row is named", () => {
    expect(() => validateRows(rows({ V03: { my_verdict: "" }, V17: { my_verdict: "" } }))).toThrow(/V03: my_verdict is empty[\s\S]*V17: my_verdict is empty/);
  });
  it("missing columns, unknown AI words, a verdict that doesn't match the AI word, a changed weak row", () => {
    expect(() => validateRows(rows().map(({ checked_by, ...r }) => r))).toThrow(/missing columns: checked_by/);
    expect(() => validateRows(rows({ V05: { ai_verdict_raw: "mostly" } }))).toThrow(/V05: AI verdict "mostly" has no mapping/);
    expect(() => validateRows(rows({ V05: { my_verdict: "corrected" } }))).toThrow(/V05: verdict "corrected" doesn't match the AI verdict "supported"/);
    expect(() => validateRows(rows({ V02: { claim: "Wait: 2 weeks" } }))).toThrow(/V02: expected claim/);
    expect(() => validateRows(rows({ V06: { checked_by: "bot" } }))).toThrow(/checked_by "bot"/);
  });
});

describe("verification report", () => {
  it("never calls AI verdicts human-verified or hand-checked while no row has checked_by = me", () => {
    const doc = buildVerificationReport(input());
    for (const text of [docText(doc), docToMarkdown(doc)]) for (const re of BANNED_WHILE_AI_ONLY) expect(text).not.toMatch(re);
    expect(docText(doc)).toMatch(/AI-assisted check/);
    expect(docText(doc)).toMatch(/not verified by a person/);
  });

  it("the committed report and the real CSV follow the same rule", () => {
    if (!existsSync("docs/VERIFICATION.md")) return;
    const csvRows = parseCsv(readFileSync("docs/verification-sample.csv", "utf8"));
    if (csvRows.some((r) => r.checked_by === "me")) return;
    const md = readFileSync("docs/VERIFICATION.md", "utf8");
    for (const re of BANNED_WHILE_AI_ONLY) expect(md).not.toMatch(re);
    for (const re of BANNED_WHILE_AI_ONLY) expect(docText(buildVerificationReport(input(csvRows)))).not.toMatch(re);
    for (const re of [/human[- ]verified/i, /hand[- ]checked/i]) expect(readFileSync("README.md", "utf8").match(/AI-assisted[^\n]*/g)?.join("\n") ?? "").not.toMatch(re);
  });

  it("counts, the correct rate with its Wilson CI, and the non-correct rows verbatim", () => {
    const t = docText(buildVerificationReport(input()));
    expect(t).toContain("Correct, all rows: 28 of 30 (93.3%); Wilson 95% CI 78.6% to 98.1%.");
    expect(t).toContain("Correct, library rows: 23 of 24");
    expect(t).toContain("Correct, agent rows: 5 of 6");
    expect(t).toContain("note for V04, kept verbatim");
    expect(t).toContain("partial -> corrected");
  });

  it("known weak rows: listed, with the leniency warning", () => {
    const t = docText(buildVerificationReport(input()));
    for (const id of ["V01", "V02", "V10", "V19", "V20"]) expect(t).toContain(id);
    expect(t).toMatch(/may be too lenient\. The project owner has not independently re-checked them/);
  });

  it("a re-check group appears only when rows have checked_by = me, listing where it differs", () => {
    expect(docText(buildVerificationReport(input()))).not.toMatch(/My re-check/);
    const doc = buildVerificationReport(input(rows({ V02: { checked_by: "me", my_verdict: "corrected", my_note: "quote is about redirect URIs" }, V05: { checked_by: "me" } })));
    const t = docText(doc);
    expect(t).toMatch(/My re-check/);
    expect(t).toMatch(/2 row\(s\) re-checked by the project owner; 1 differ/);
    expect(t).toContain("quote is about redirect URIs");
    // the AI-assisted counts still use the AI's own words
    expect(t).toContain("Correct, all rows: 28 of 30");
  });

  it("agent vs library: failed sections make fields agent-unknown, and the cause comes from the recorded reason", () => {
    const agent = structuredClone(slack) as unknown as Guide;
    agent.generated = { by: "agent", model: "openai/gpt-oss-120b", at: "2026-12-05T08:05:17.936Z", run_id: "r1" };
    agent.partial = true;
    agent.sections_failed = [{ section: "review_gate", reason: "model rate limit (model rate limit: openai/gpt-oss-120b 429, retry-after 1021 s is past the run budget) org_0abc0def0" }];
    agent.review.required_for_production = { value: false, evidence: { kind: "uncertain", note: "extraction failed: model rate limit" } };
    const t = docText(buildVerificationReport(input(rows(), { overlap: [{ slug: "slack", library: slack as unknown as Guide, agent: { guide: agent, version: 1 } }] })));
    expect(t).toMatch(/Slack: agent guide version 1, generated 2026-12-05 .* partial; sections failed: review_gate/);
    expect(t).toMatch(/Review required for production .* agent-unknown/);
    expect(t).toContain("review_gate failed: a 429 whose retry-after was longer than the remaining run budget");
    expect(t).not.toContain("org_0abc0def0");
    expect(compareField({ value: "true", evidence: "sourced", known: true }, { value: "true", evidence: "sourced", known: true })).toBe("agree");
    expect(compareField({ value: "true", evidence: "sourced", known: true }, { value: "false", evidence: "sourced", known: true })).toBe("disagree");
    expect(compareField({ value: null, evidence: "not stated", known: false }, { value: "x", evidence: "tested", known: true })).toBe("library: not stated");
  });
});

describe("/ops", () => {
  const run = (o: Partial<RunTrace>): RunTrace => ({
    id: "r", query: "Acme 10.0.0.1 my secret query", query_key: "acme", app_key: "acme", status: "done", slug: "acme", steps: [], urls: [], tool_calls: [],
    tokens: { input: 0, output: 0, cache_read: 0, by_model: {} }, ms: 60_000, model: "m", created_at: Date.UTC(2026, 11, 5), ...o,
  });
  const ops = () => buildOps({
    runs: [
      run({ id: "a", ms: 50_000, tokens: { input: 10, output: 5, cache_read: 0, by_model: { "openai/gpt-oss-120b": { input: 10_000, output: 2_000, calls: 5 } } },
        llm_calls: [{ step: "x", model: "openai/gpt-oss-120b", attempt: 1, status: 429, waiting_ms: 0, request_ms: 300, response_ms: 0 }, { step: "x", model: "openai/gpt-oss-120b", attempt: 2, status: 200, waiting_ms: 7000, request_ms: 1000, response_ms: 500 }] as never,
        steps: [{ step: "extract", status: "info", detail: "scopes: openai/gpt-oss-120b rate limited (model rate limit); switching to openai/gpt-oss-20b", ms: 1 }] as never,
        tool_calls: [{ tool: "search", input: "q", ok: true, note: "", ms: 1 }, { tool: "search", input: "q", ok: false, note: "429", ms: 1 }] }),
      run({ id: "b", status: "failed", slug: null, reason: "extraction failed in organization org_0abc0def0", ms: 70_000 }),
    ],
    libraryCount: 6, versions: [], busy: { count: 3, first_at: Date.UTC(2026, 11, 5), last_at: Date.UTC(2026, 11, 5), by_source: { web: 2, cli: 1 } }, quota: { groq: {} }, now: Date.UTC(2026, 11, 6),
  });

  it("runs by status, per-model attempts / 429s / latency / tokens, fallback use, busy count, searches", () => {
    const t = docText(ops());
    expect(t).toMatch(/2 stored runs/);
    expect(t).toContain("Median run time 60.0 s");
    expect(t).toMatch(/Quota "busy" answers: 3 since .*web 2, cli 1/);
    const models = ops().sections.find((s) => s.title === "Models")!.blocks[0] as { rows: string[][] };
    expect(models.rows[0]).toEqual(["openai/gpt-oss-120b", "2", "1", "0", "0.9 s", "3.5 s", "10000", "2000", "1", "12000"]);
    expect(t).toMatch(/openai\/gpt-oss-120b openai\/gpt-oss-20b 1/);
    expect(t).toMatch(/Failed searches 1 \(50\.0%\)/);
  });

  it("shows no raw queries, IPs or org IDs", () => {
    const t = docText(ops());
    expect(t).not.toMatch(/secret query|10\.0\.0\.1|org_0abc0def0/);
    expect(t).toContain("org_[redacted]");
  });
});
