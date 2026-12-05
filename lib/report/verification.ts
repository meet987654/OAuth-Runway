/**
 * The verification report (docs/VERIFICATION.md and /report). Pure: the caller loads the CSV, guides and runs.
 * Throws on missing or inconsistent data instead of guessing. The sample verdicts came from an AI tool, so the
 * text calls them an "AI-assisted check"; a separate re-check group appears only for rows with checked_by = me.
 */
import { redactIds } from "../agent/redact";
import type { RunTrace } from "../agent/store";
import type { Evidence, Guide } from "../schema";
import { evidenceCounts } from "../ui/view";
import { type Block, type Doc, type Section, pct, wilson } from "./doc";

export const VERDICTS = ["correct", "corrected", "unverifiable"] as const;
export type Verdict = (typeof VERDICTS)[number];
/** The CSV's own definitions (docs/verification-sample.md, written by scripts/sample.ts). */
export const VERDICT_DEFINITIONS: Record<Verdict, string> = {
  correct: "the page says it and the claim follows from it",
  corrected: "wrong or overstated (the note says what's right)",
  unverifiable: "the page is gone, or the claim can't be confirmed or refuted",
};
/** The AI tool's words -> the CSV's verdicts. Unknown words fail loudly. */
export const RAW_TO_VERDICT: Record<string, Verdict> = { supported: "correct", partial: "corrected" };
export const COLUMNS = ["id", "app", "origin", "field", "claim", "evidence_kind", "source_url", "quote", "ai_verdict_raw", "my_verdict", "my_note", "checked_by"] as const;
/** Wording the report must not use while no row has checked_by = me. */
export const BANNED_WHILE_AI_ONLY = [/human[- ]verified/i, /hand[- ]checked/i, /\bmy verdict/i];

/** Rows the report flags as weak, with the claim each must have (so a changed sample fails loudly). */
export const WEAK_ROWS: { id: string; claim: RegExp; why: string }[] = [
  { id: "V02", claim: /^Wait: no wait$/, why: "claims \"no wait\", but its quote is a redirect-URI sentence" },
  { id: "V20", claim: /^Wait: no wait$/, why: "claims \"no wait\", but its quote is a redirect-URI sentence" },
  { id: "V01", claim: /^Paid tier required: no$/, why: "absence claim (no paid tier): a quote can't prove that something isn't required" },
  { id: "V10", claim: /^Wait: no wait$/, why: "absence claim (no wait): a quote can't prove that there is no wait" },
  { id: "V19", claim: /^Security assessment: no$/, why: "absence claim (no assessment): a quote can't prove that no assessment is required" },
];

export type SampleRow = Record<(typeof COLUMNS)[number], string>;
export type Overlap = { slug: string; library: Guide; agent: { guide: Guide; version: number } | null };
export type ReportInput = { rows: Record<string, string>[]; library: Guide[]; overlap: Overlap[]; runs: RunTrace[]; corrections: string; generatedAt: string };

/** Validates every row; throws with the full list of problems. */
export function validateRows(raw: Record<string, string>[]): SampleRow[] {
  const problems: string[] = [];
  if (!raw.length) throw new Error("verification sample: no rows");
  const missingCols = COLUMNS.filter((c) => !(c in raw[0]!));
  if (missingCols.length) throw new Error(`verification sample: missing columns: ${missingCols.join(", ")}`);
  const seen = new Set<string>();
  for (const r of raw) {
    const id = r.id?.trim();
    if (!id) { problems.push("a row has no id"); continue; }
    if (seen.has(id)) problems.push(`${id}: duplicate id`);
    seen.add(id);
    for (const c of ["app", "origin", "field", "claim", "evidence_kind", "my_verdict", "checked_by", "ai_verdict_raw"] as const) if (!r[c]?.trim()) problems.push(`${id}: ${c} is empty`);
    if (r.my_verdict && !VERDICTS.includes(r.my_verdict as Verdict)) problems.push(`${id}: verdict "${r.my_verdict}" is not one of ${VERDICTS.join(" / ")}`);
    if (r.checked_by && !["ai", "me"].includes(r.checked_by)) problems.push(`${id}: checked_by "${r.checked_by}" is not ai or me`);
    if (r.ai_verdict_raw && !(r.ai_verdict_raw in RAW_TO_VERDICT)) problems.push(`${id}: AI verdict "${r.ai_verdict_raw}" has no mapping`);
    const rawV = r.ai_verdict_raw ? RAW_TO_VERDICT[r.ai_verdict_raw] : undefined;
    if (r.checked_by === "ai" && rawV && r.my_verdict !== rawV) problems.push(`${id}: verdict "${r.my_verdict}" doesn't match the AI verdict "${r.ai_verdict_raw}" (expected ${rawV})`);
    if (r.origin && !["library", "agent"].includes(r.origin)) problems.push(`${id}: origin "${r.origin}" is not library or agent`);
  }
  for (const w of WEAK_ROWS) {
    const r = raw.find((x) => x.id === w.id);
    if (!r) problems.push(`${w.id}: expected (known weak row) but missing`);
    else if (!w.claim.test(r.claim ?? "")) problems.push(`${w.id}: expected claim ${w.claim}, found "${r.claim}"`);
  }
  if (problems.length) throw new Error(`verification sample has ${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  return raw as SampleRow[];
}

const aiVerdict = (r: SampleRow) => RAW_TO_VERDICT[r.ai_verdict_raw]!;
const count = (rows: SampleRow[], v: Verdict) => rows.filter((r) => aiVerdict(r) === v).length;
const rate = (k: number, n: number) => {
  const ci = wilson(k, n);
  return `${k} of ${n} (${pct(k / n)}); Wilson 95% CI ${pct(ci.lo)} to ${pct(ci.hi)}`;
};
const ev = (e: Evidence) => e.kind + (e.kind === "sourced" && e.verified ? ", quote re-found" : "");

// ---------------------------------------------------------------- agent vs library

type FieldVal = { value: string | null; evidence: string; known: boolean };
const claimVal = (v: unknown, e: Evidence): FieldVal => ({ value: v === null || v === undefined ? null : String(v), evidence: ev(e), known: e.kind !== "uncertain" && !e.unsupported });
function pkceOf(g: Guide): FieldVal {
  const items: { text: string; e: Evidence }[] = [
    ...g.agent_checks.map((c) => ({ text: `${c.check}: ${c.result}`, e: c.evidence })),
    ...g.gotchas.map((x) => ({ text: x.value, e: x.evidence })),
    ...g.requirements.map((x) => ({ text: x.value, e: x.evidence })),
  ].filter((x) => /pkce/i.test(x.text));
  const x = items[0];
  if (!x) return { value: null, evidence: "not stated", known: false };
  const value = /no PKCE/i.test(x.text) ? "not advertised in the discovery document" : /support/i.test(x.text) ? "supported" : x.text;
  return { value, evidence: ev(x.e), known: x.e.kind !== "uncertain" };
}
const FIELDS: { name: string; get: (g: Guide) => FieldVal }[] = [
  { name: "Review required for production", get: (g) => claimVal(g.review.required_for_production.value, g.review.required_for_production.evidence) },
  { name: "Review kind", get: (g) => claimVal(g.review.kind.value, g.review.kind.evidence) },
  { name: "Composio-managed OAuth", get: (g) => claimVal(g.composio.managed_oauth.value, g.composio.managed_oauth.evidence) },
  { name: "PKCE", get: pkceOf },
  { name: "Test-mode user cap", get: (g) => claimVal(g.review.test_mode_user_cap.value, g.review.test_mode_user_cap.evidence) },
];
const show = (f: FieldVal) => (f.value === null ? `not stated (${f.evidence})` : `${f.value} (${f.evidence})`);
export function compareField(lib: FieldVal, agent: FieldVal): "agree" | "disagree" | "agent-unknown" | "library: not stated" {
  if (!agent.known || agent.value === null) return "agent-unknown";
  if (lib.value === null) return "library: not stated";
  return lib.value === agent.value ? "agree" : "disagree";
}
/** Why a section failed, read from its recorded reason (no guessing beyond the text). */
export function failureCause(reason: string): string {
  if (/output tokens per minute|OTPM/i.test(reason)) return "the model's output-tokens-per-minute limit (request larger than the limit)";
  if (/retry-after \d+ s is past the run (budget|deadline)/i.test(reason)) return "a 429 whose retry-after was longer than the remaining run budget";
  if (/429/.test(reason)) return "rate limit (429)";
  if (/could not be parsed/i.test(reason)) return "unparseable model output";
  return "see the recorded reason";
}

// ---------------------------------------------------------------- automated checks over stored runs

export function runChecks(runs: RunTrace[]) {
  const t = { runs: runs.length, withSupport: 0, supportChecked: 0, supportDowngraded: 0, supportUnchecked: 0, verifyRuns: 0, verifyChecked: 0, verifyFound: 0, verifyDowngraded: 0, verifySkipped: 0, dropped: 0 };
  for (const r of runs) {
    if (r.support_check) { t.withSupport++; t.supportChecked += r.support_check.checked; t.supportDowngraded += r.support_check.downgraded; t.supportUnchecked += r.support_check.unchecked; }
    for (const s of r.steps ?? []) {
      const v = s.step === "verify" && s.status === "done" && s.detail.match(/^(\d+) sourced claims on \d+ URLs: (\d+) found, (\d+) downgraded(?:, (\d+) not re-fetched)?/);
      if (v) { t.verifyRuns++; t.verifyChecked += +v[1]!; t.verifyFound += +v[2]!; t.verifyDowngraded += +v[3]!; t.verifySkipped += +(v[4] ?? 0); }
      const d = s.step === "extract" && s.detail.match(/^dropped (\d+) list items with no fetched source/);
      if (d) t.dropped += +d[1]!;
    }
  }
  return t;
}

// ---------------------------------------------------------------- the report

export function buildVerificationReport(input: ReportInput): Doc {
  const rows = validateRows(input.rows);
  const me = rows.filter((r) => r.checked_by === "me");
  const lib = rows.filter((r) => r.origin === "library");
  const agent = rows.filter((r) => r.origin === "agent");
  const n = rows.length;
  const sections: Section[] = [];

  const intro: Block[] = [
    { kind: "note", text: `The verdicts below are an AI-assisted check: an AI tool compared each sampled claim with its source. They are not verified by a person. No one has independently re-checked them${me.length ? `, except the ${me.length} row(s) in "My re-check"` : ""}.` },
    { kind: "p", text: `Generated ${input.generatedAt} from docs/verification-sample.csv (${n} rows), the ${input.library.length} library guides in data/guides and ${input.runs.length} stored run traces. Percentages are truncated to one decimal, never rounded up.` },
    { kind: "p", text: "Verdict mapping. The AI tool answered with its own words; they are kept unchanged in the column ai_verdict_raw and mapped to the CSV's verdicts:" },
    { kind: "table", head: ["AI tool's word", "CSV verdict", "CSV definition"], rows: Object.entries(RAW_TO_VERDICT).map(([raw, v]) => [raw, v, VERDICT_DEFINITIONS[v]]) },
    { kind: "p", text: `"partial" maps to "corrected" because each partial row says the claim goes beyond what its source shows (overstated). The tool's notes are kept unchanged: they say what the source doesn't support rather than giving a corrected claim. No row was mapped to "unverifiable".` },
  ];

  // 1. AI-assisted check
  const vRows = (rs: SampleRow[]) => VERDICTS.map((v) => String(count(rs, v)));
  sections.push({
    title: "AI-assisted check (not verified by a person)",
    blocks: [
      { kind: "table", head: ["", "Rows", ...VERDICTS], rows: [["Library", String(lib.length), ...vRows(lib)], ["Agent", String(agent.length), ...vRows(agent)], ["All", String(n), ...vRows(rows)]] },
      { kind: "list", items: [
        `Correct, all rows: ${rate(count(rows, "correct"), n)}.`,
        ...(lib.length ? [`Correct, library rows: ${rate(count(lib, "correct"), lib.length)}.`] : []),
        ...(agent.length ? [`Correct, agent rows: ${rate(count(agent, "correct"), agent.length)}.`] : []),
      ] },
      { kind: "note", text: `These rates measure agreement between the claims and an AI tool's reading of the sources, not a person's. With ${n} rows the interval is wide.` },
    ],
  });

  // 2. Rows that are not "correct"
  const notCorrect = rows.filter((r) => aiVerdict(r) !== "correct");
  sections.push({
    title: "Rows the AI-assisted check did not mark correct",
    blocks: notCorrect.length
      ? [{ kind: "table", head: ["ID", "App", "Field", "Claim", "AI verdict", "Note (verbatim)"], rows: notCorrect.map((r) => [r.id, r.app, r.field, r.claim, `${r.ai_verdict_raw} -> ${aiVerdict(r)}`, r.my_note]) }]
      : [{ kind: "p", text: "None." }],
  });

  // 3. Re-check by the user (only when such rows exist)
  if (me.length) {
    const differ = me.filter((r) => r.my_verdict !== aiVerdict(r));
    sections.push({
      title: "My re-check",
      blocks: [
        { kind: "p", text: `${me.length} row(s) re-checked by the project owner; ${differ.length} differ from the AI-assisted verdict.` },
        ...(differ.length ? [{ kind: "table" as const, head: ["ID", "Claim", "AI verdict", "Re-check verdict", "Note"], rows: differ.map((r) => [r.id, r.claim, aiVerdict(r), r.my_verdict, r.my_note]) }] : []),
      ],
    });
  }

  // 4. Known weak rows
  sections.push({
    title: "Known weak rows",
    blocks: [
      { kind: "table", head: ["ID", "App", "Claim", "Quote", "AI verdict", "Why it is weak"], rows: WEAK_ROWS.map((w) => { const r = rows.find((x) => x.id === w.id)!; return [r.id, r.app, r.claim, r.quote, r.ai_verdict_raw, w.why]; }) },
      { kind: "note", text: "The AI verdicts for these rows may be too lenient. The project owner has not independently re-checked them." },
    ],
  });

  // 5. Automated checks
  const libCounts = input.library.map((g) => ({ g, c: evidenceCounts(g) }));
  const sum = (k: keyof ReturnType<typeof evidenceCounts>) => libCounts.reduce((a, x) => a + x.c[k], 0);
  const rc = runChecks(input.runs);
  sections.push({
    title: "Automated checks (code, separate from the AI-assisted check)",
    blocks: [
      { kind: "p", text: "Library guides: every claim by evidence kind. \"Quote re-found\" means the quote was found again on a fresh fetch of its page (pnpm check-quotes)." },
      { kind: "table", head: ["Guide", "Claims", "Tested", "Sourced", "Sourced, quote re-found", "Uncertain", "Our estimates"], rows: [
        ...libCounts.map(({ g, c }) => [g.app_name, String(c.total), String(c.tested), String(c.sourced), String(c.verified), String(c.uncertain), String(c.estimate)]),
        ["All library guides", String(sum("total")), String(sum("tested")), String(sum("sourced")), String(sum("verified")), String(sum("uncertain")), String(sum("estimate"))],
      ] },
      { kind: "p", text: `Agent runs: ${rc.runs} stored run traces (including the unplanned runs of 2026-12-05, see CORRECTIONS 17).` },
      { kind: "table", head: ["Check", "Result"], rows: [
        ["Support check (does the quote back the claim?)", `${rc.withSupport} runs: ${rc.supportChecked} claims checked, ${rc.supportDowngraded} downgraded to uncertain, ${rc.supportUnchecked} left unchecked (a batch failed)`],
        ["Verifier (quote re-found on a fresh fetch)", `${rc.verifyRuns} runs: ${rc.verifyChecked} sourced claims, ${rc.verifyFound} found, ${rc.verifyDowngraded} downgraded, ${rc.verifySkipped} not re-fetched in time`],
        ["List items dropped as unsourced", String(rc.dropped)],
      ] },
    ],
  });

  // 6. Agent vs library
  const ovBlocks: Block[] = [];
  const withAgent = input.overlap.filter((o) => o.agent);
  if (!withAgent.length) ovBlocks.push({ kind: "p", text: "No app has both a library guide and a stored agent guide." });
  for (const o of withAgent) {
    const a = o.agent!.guide;
    const failed = a.sections_failed ?? [];
    ovBlocks.push(
      { kind: "p", text: `${o.library.app_name}: agent guide version ${o.agent!.version}, generated ${a.generated.at.slice(0, 10)} by ${a.generated.model ?? "?"}; ${a.partial ? "partial" : "complete"}; ${failed.length ? `sections failed: ${failed.map((f) => f.section).join(", ")}` : "no failed sections"}.` },
      { kind: "table", head: ["Field", "Library", "Agent", "Result"], rows: FIELDS.map((f) => { const l = f.get(o.library), g = f.get(a); return [f.name, show(l), show(g), compareField(l, g)]; }) },
    );
    if (failed.length) ovBlocks.push({ kind: "list", items: failed.map((f) => `${f.section} failed: ${failureCause(f.reason)}. Recorded reason: ${redactIds(f.reason).slice(0, 240)}${f.reason.length > 240 ? "…" : ""}`) });
  }
  if (withAgent.length) ovBlocks.push({ kind: "note", text: "The agent guides are shown as stored, not re-run. Fields in a failed section are uncertain, so they count as agent-unknown, not as disagreements. These runs predate the extraction fallback (CORRECTIONS 17)." });
  sections.push({ title: "Agent vs library", blocks: ovBlocks });

  // 7. Method
  const apps = [...new Set(rows.map((r) => r.app))];
  sections.push({
    title: "Method",
    blocks: [{ kind: "list", items: [
      `Sample: ${n} claims drawn by scripts/sample.ts with seed 20261205 from ${apps.length} apps: ${lib.length} from the library guides and ${agent.length} from agent guides. Only tested or sourced claims; fields spread across the sample.`,
      "Agent rows are pinned to version 1 of each agent guide, so later runs don't change the sample.",
      "Each row lists the claim, its source URL and the quote. Verdicts come from an AI tool reading the sources; its word is kept in ai_verdict_raw and its note unchanged in the note column. checked_by is \"ai\" on every such row.",
      "No independent check by a person yet. Rows re-checked later by the project owner get checked_by = me and appear in their own group.",
      `Small sample (${n} rows): treat the rates as rough.`,
    ] }],
  });

  // 8. Limitations
  sections.push({
    title: "Limitations",
    blocks: [{ kind: "list", items: [
      "Free-tier quota: live runs were limited by Groq and Firecrawl free tiers; several stored agent guides are partial because sections hit rate limits.",
      "qwen/qwen3.8-27b was removed from the default rotation: its output-tokens-per-minute limit (1,000) is below what the scopes section requests (about 1,200), and it returned malformed JSON.",
      "Absence claims (no paid tier, no wait, no assessment) can't be proven by a quote; a quote can only show what a page says, not what it leaves out.",
      "Approval wait times are only what providers state; no real approval was timed.",
      "Where the docs describe review only for a marketplace listing, review for private or unlisted apps stays unconfirmed (review.applies_to = listing).",
      "The verdicts are from an AI tool and may be lenient (see Known weak rows).",
    ] }],
  });

  // 9. Corrections
  const heads = [...input.corrections.matchAll(/^## (\d+)\. (.+)$/gm)].map((m) => `${m[1]}. ${m[2]}`);
  sections.push({
    title: "Corrections",
    blocks: [
      { kind: "link", text: `docs/CORRECTIONS.md (${heads.length} entries)`, href: "https://github.com/meet987654/OAuth-Runway/blob/main/docs/CORRECTIONS.md" },
      { kind: "list", items: heads },
    ],
  });

  return { title: "Verification report", intro, sections };
}
