/**
 * Verification sample for the report (verdicts: AI-assisted check) (P4 step 1). Reads the library guides and the stored agent guides,
 * picks claims with a fixed seed, and writes docs/verification-sample.csv (verdict columns empty) and a readable
 * docs/verification-sample.md. Makes no network calls.
 *   pnpm tsx scripts/sample.ts [--seed 20261205]
 * Picks: 4 per library guide, then the agent plan below (4 sourced claims from Zoho CRM, one tested probe each from
 * Calendly and Pipedrive). Only tested or sourced claims (not ones the support check rejected, not our estimates).
 * Library picks are drawn first, so changing the agent plan leaves them unchanged for the same seed. Fields are spread: each pick takes the field used least so far in the
 * whole sample, ties broken by the seeded order.
 */
import { writeFileSync } from "node:fs";
import { getStore } from "../lib/agent/store";
import { libraryGuides } from "../lib/guides";
import type { Guide } from "../lib/schema";
import { ledger, type LedgerRow } from "../lib/ui/view";

const args = process.argv.slice(2);
const SEED = args.includes("--seed") ? Number(args[args.indexOf("--seed") + 1]) : 20261205;
/** Output folder (default docs/). Never overwrite a filled-in CSV: use --dir to write elsewhere. */
const DIR = args.includes("--dir") ? args[args.indexOf("--dir") + 1]! : "docs";
const PER_LIBRARY = 4;
/** Agent guides from the local store, pinned to the versions the committed sample was drawn from (later runs add versions). Zoho CRM is the only one with sourced claims; Calendly and Pipedrive have only probes. */
const AGENT_PLAN = [
  { slug: "zoho-crm", version: 1, n: 4, kind: "sourced", field: null },
  { slug: "calendly", version: 1, n: 1, kind: "tested", field: "probe" },
  { slug: "pipedrive", version: 1, n: 1, kind: "tested", field: "probe" },
] as const;

/** mulberry32: small, deterministic. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(SEED);
const shuffle = <T>(xs: T[]) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/** The field a ledger row belongs to. */
export function fieldOf(r: LedgerRow): string {
  if (r.section === "Composio") return "managed_oauth";
  if (r.section === "Review") return /^Review (required|kind)/.test(r.claim) ? "review_gate" : "review_details";
  if (r.section.startsWith("Path:")) {
    if (r.claim.startsWith("Wait:")) return "wait";
    if (r.claim.startsWith("Effort:")) return "effort";
    if (r.claim.startsWith("Replaces:")) return "stage_rule";
    return "setup_step";
  }
  return ({ Requirements: "requirement", Gotchas: "gotcha", Scopes: "scope", Blockers: "blocker", "Agent checked": "probe" } as Record<string, string>)[r.section] ?? r.section;
}

const eligible = (g: Guide) => ledger(g).filter((r) => r.evidence.kind !== "uncertain" && !r.evidence.unsupported && !r.evidence.estimate);

const used = new Map<string, number>();
const fieldOrder = new Map(shuffle(["review_gate", "wait", "scope", "requirement", "managed_oauth", "probe", "review_details", "setup_step", "gotcha", "blocker", "stage_rule"]).map((f, i) => [f, i]));

function pick(rows: LedgerRow[], n: number): LedgerRow[] {
  const pool = new Map<string, LedgerRow[]>();
  for (const r of shuffle(rows)) pool.set(fieldOf(r), [...(pool.get(fieldOf(r)) ?? []), r]);
  const out: LedgerRow[] = [];
  while (out.length < n && [...pool.values()].some((l) => l.length)) {
    const f = [...pool.keys()].filter((k) => pool.get(k)!.length)
      .sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0) || (fieldOrder.get(a) ?? 99) - (fieldOrder.get(b) ?? 99))[0]!;
    out.push(pool.get(f)!.shift()!);
    used.set(f, (used.get(f) ?? 0) + 1);
  }
  return out;
}

type Row = { id: string; app: string; origin: "library" | "agent"; field: string; claim: string; evidence_kind: string; source_url: string; quote: string; observed: string; guide_note: string };
const rows: Row[] = [];
const toRow = (app: string, origin: Row["origin"], r: LedgerRow): Row => ({
  id: "", app, origin, field: fieldOf(r), claim: r.claim, evidence_kind: r.evidence.kind,
  source_url: r.evidence.source_url ?? "", quote: r.evidence.quote ?? "",
  observed: r.evidence.kind === "tested" ? (r.evidence.note ?? "") : "", guide_note: r.evidence.kind === "tested" ? "" : (r.evidence.note ?? ""),
});

for (const g of await libraryGuides()) for (const r of pick(eligible(g), PER_LIBRARY)) rows.push(toRow(g.app_name, "library", r));

const store = await getStore();
const agentInfo: string[] = [];
for (const plan of AGENT_PLAN) {
  const s = await store.getGuide(plan.slug, plan.version);
  if (!s || s.guide.generated.by !== "agent") throw new Error(`agent guide ${plan.slug} not in the store`);
  const pool = eligible(s.guide).filter((r) => r.evidence.kind === plan.kind && (!plan.field || fieldOf(r) === plan.field));
  if (pool.length < plan.n) throw new Error(`${plan.slug}: only ${pool.length} ${plan.kind} claims, need ${plan.n}`);
  agentInfo.push(`${s.guide.app_name} (\`${s.slug}\`, version ${s.version ?? 1}, run ${s.guide.generated.run_id ?? "?"}, ${s.guide.generated.at.slice(0, 10)}): ${plan.n} ${plan.kind}${plan.field ? ` ${plan.field}` : ""}`);
  for (const r of pick(pool, plan.n)) rows.push(toRow(s.guide.app_name, "agent", r));
}
rows.forEach((r, i) => (r.id = `V${String(i + 1).padStart(2, "0")}`));

// ---------------------------------------------------------------- CSV
const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const COLS = ["id", "app", "origin", "field", "claim", "evidence_kind", "source_url", "quote", "my_verdict", "my_note"] as const;
const csv = [COLS.join(","), ...rows.map((r) => [r.id, r.app, r.origin, r.field, r.claim, r.evidence_kind, r.source_url, r.evidence_kind === "tested" && !r.quote ? `(tested) ${r.observed}` : r.quote, "", ""].map((v) => csvCell(String(v))).join(","))].join("\r\n") + "\r\n";
writeFileSync(`${DIR}/verification-sample.csv`, csv);

// ---------------------------------------------------------------- Markdown checklist
const count = (k: (r: Row) => string) => [...rows.reduce((m, r) => m.set(k(r), (m.get(k(r)) ?? 0) + 1), new Map<string, number>())].map(([f, n]) => `${f} ${n}`).join(", ");
const md: string[] = [
  "# Verification sample: AI-assisted check",
  "",
  `${rows.length} claims, seed \`${SEED}\` (\`pnpm tsx scripts/sample.ts --seed ${SEED}\` regenerates the same sample from the same guides).`,
  `${PER_LIBRARY} per library guide (${rows.filter((r) => r.origin === "library").length}) and ${rows.filter((r) => r.origin === "agent").length} from agent guides: 4 sourced from Zoho CRM (the only agent guide with sourced claims) and one tested probe each from Calendly and Pipedrive. Only tested or sourced claims.`,
  "",
  `- Fields: ${count((r) => r.field)}`,
  `- Evidence: ${count((r) => r.evidence_kind)}`,
  `- Agent guides (from the local store; live runs before this commit): ${agentInfo.join("; ")}.`,
  "",
  "**How to check.** Open the link and find the quote (Ctrl+F a few words). Then put one verdict in `docs/verification-sample.csv`, column `my_verdict`:",
  "",
  "- `correct`: the page says it and the claim follows from it.",
  "- `corrected`: wrong or overstated. Write what's right in `my_note`.",
  "- `unverifiable`: the page is gone, or you can't confirm or refute it (for tested claims: you can't re-run the check).",
  "",
  "Tested claims have no quote: the agent observed them itself (OAuth discovery document, authorize endpoint with a dummy client, console GET). To check one, open the URL; the observation is shown.",
  "",
];
let app = "";
for (const r of rows) {
  if (r.app !== app) { app = r.app; md.push("", `## ${app} (${r.origin})`, ""); }
  md.push(`### ${r.id} · ${r.field} · ${r.evidence_kind}`, "", `- [ ] **Claim:** ${r.claim}`);
  if (r.source_url) md.push(`- **Source:** <${r.source_url}>`);
  if (r.quote) md.push(`- **Quote:** “${r.quote.replace(/\s+/g, " ")}”`);
  if (r.observed) md.push(`- **Observed by the agent:** ${r.observed}`);
  if (r.guide_note) md.push(`- **Guide note:** ${r.guide_note}`);
  md.push("- Verdict: correct / corrected / unverifiable", "");
}
writeFileSync(`${DIR}/verification-sample.md`, md.join("\n").replace(/\n{3,}/g, "\n\n") + "\n");
console.log(`wrote ${rows.length} rows (seed ${SEED})`);
console.log(`fields: ${count((r) => r.field)}`);
console.log(`agent: ${AGENT_PLAN.map((p) => `${p.slug} ${p.n} ${p.kind}`).join(", ")}`);
process.exit(0);
