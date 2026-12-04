/**
 * Pure view helpers shared by the server-rendered guide page, the client scope picker and the export routes.
 * Nothing here fetches or writes; the grade always comes from lib/grade.ts.
 */
import { computeGrade, formatDays, formatHours, gradeRange, type GradeRange, type GradeResult } from "../grade";
import type { Evidence, Guide, Wait } from "../schema";

// ---------------------------------------------------------------- result state

/** The five result states. A guide page shows 1–4; 5 only exists on the live run screen. */
export type ResultState =
  | { kind: "grade"; grade: GradeResult; partial: boolean }
  | { kind: "range"; range: GradeRange; partial: boolean }
  | { kind: "not_graded"; message: string; partial: boolean }
  | { kind: "not_found" };

/** Grade, range or not graded for this guide and scope selection. Never a grade from an uncited gate. */
export function guideState(g: Guide, selected?: string[]): Exclude<ResultState, { kind: "not_found" }> {
  const partial = !!g.partial || !!g.sections_failed?.length;
  if (g.grade_range) return { kind: "range", range: gradeRange(g, selected), partial };
  if (g.not_graded) return { kind: "not_graded", message: g.not_graded, partial };
  return { kind: "grade", grade: computeGrade(g, selected), partial };
}

export const stateLabel = (s: ResultState): string =>
  s.kind === "grade" ? `Grade ${s.grade.grade}` : s.kind === "range" ? s.range.label : s.kind === "not_graded" ? s.message : "Couldn't identify this app";

/** Scope picker is shown when picking scopes can change something: 2+ tiers, or a scope that triggers review. */
export function hasScopeTiers(g: Guide): boolean {
  return new Set(g.scopes.map((s) => s.tier)).size > 1 || g.scopes.some((s) => s.triggers_review.value);
}

// ---------------------------------------------------------------- evidence chips

export type ChipKind = "tested" | "sourced" | "uncertain" | "estimate";
export function chipKind(e: Evidence): ChipKind {
  return e.estimate ? "estimate" : e.kind;
}
export const CHIP_LABEL: Record<ChipKind, string> = { tested: "Tested", sourced: "Sourced", uncertain: "Uncertain", estimate: "Our estimate" };

/** Hover text for a chip: the quote and where it came from, or why it's uncertain. */
export function chipDetail(e: Evidence): { quote?: string; source?: string; note?: string; verified?: boolean; fetched?: string } {
  return {
    ...(e.quote ? { quote: e.quote } : {}),
    ...(e.source_url ? { source: e.source_url } : {}),
    ...(e.note ? { note: e.note } : {}),
    ...(e.verified !== undefined ? { verified: e.verified } : {}),
    ...(e.fetched_at ? { fetched: e.fetched_at.slice(0, 10) } : {}),
  };
}

// ---------------------------------------------------------------- formatting

export const fmtWait = (w: Wait | null): string =>
  w === null ? "not stated" : Array.isArray(w) ? formatDays(w) : w.up_to === 0 ? "no wait" : `up to ${formatDays([w.up_to, w.up_to])}`;
export const fmtHours = (h: [number, number] | null): string => (h === null ? "not stated" : formatHours(h));
export const WHO: Record<"agent" | "you" | "provider", string> = { agent: "Agent", you: "You", provider: "Provider" };

// ---------------------------------------------------------------- evidence ledger

export type LedgerRow = { section: string; claim: string; evidence: Evidence };

const yn = (b: boolean | null) => (b === null ? "unknown" : b ? "yes" : "no");

/** Every claim in the guide, in page order, with a readable claim sentence. */
export function ledger(g: Guide): LedgerRow[] {
  const rows: LedgerRow[] = [];
  const add = (section: string, claim: string, evidence: Evidence) => rows.push({ section, claim, evidence });
  add("Composio", `Composio-managed OAuth available: ${yn(g.composio.managed_oauth.value)}`, g.composio.managed_oauth.evidence);
  const r = g.review;
  add("Review", `Review required for production: ${yn(r.required_for_production.value)}`, r.required_for_production.evidence);
  add("Review", `Review kind: ${r.kind.value.replace(/_/g, " ")}`, r.kind.evidence);
  add("Review", `Security assessment: ${yn(r.security_assessment.value)}`, r.security_assessment.evidence);
  add("Review", `Paid tier required: ${yn(r.paid_tier_required.value)}`, r.paid_tier_required.evidence);
  add("Review", `Test-mode user cap: ${r.test_mode_user_cap.value ?? "not stated"}`, r.test_mode_user_cap.evidence);
  for (const s of g.stages) {
    for (const st of s.steps) add(`Path: ${s.title}`, st.text, st.evidence);
    add(`Path: ${s.title}`, `Effort: ${fmtHours(s.active_hours.value)}`, s.active_hours.evidence);
    add(`Path: ${s.title}`, `Wait: ${fmtWait(s.wait_days.value)}`, s.wait_days.evidence);
    if (s.supersedes) add(`Path: ${s.title}`, `Replaces: ${s.supersedes.stages.join(", ")}`, s.supersedes.evidence);
  }
  for (const x of g.requirements) add("Requirements", x.value, x.evidence);
  for (const x of g.gotchas) add("Gotchas", x.value, x.evidence);
  for (const s of g.scopes) add("Scopes", `${s.name} (${s.tier}) triggers review: ${yn(s.triggers_review.value)}`, s.triggers_review.evidence);
  for (const b of g.blockers) add("Blockers", `${b.symptom}: ${b.cause}`, b.evidence);
  for (const c of g.agent_checks) add("Agent checked", `${c.check}: ${c.result}`, c.evidence);
  return rows;
}

export function evidenceCounts(g: Guide) {
  const rows = ledger(g);
  const n = (k: ChipKind) => rows.filter((r) => chipKind(r.evidence) === k).length;
  return { total: rows.length, tested: n("tested"), sourced: n("sourced"), uncertain: n("uncertain"), estimate: n("estimate"), verified: rows.filter((r) => r.evidence.kind === "sourced" && r.evidence.verified).length };
}

// ---------------------------------------------------------------- exports

const tag = (e: Evidence) => `[${CHIP_LABEL[chipKind(e)]}${e.kind === "sourced" && e.verified ? ", verified" : ""}]`;
const cite = (e: Evidence) => (e.quote && e.source_url ? `\n  > "${e.quote}" (${e.source_url})` : e.note ? `\n  > ${e.note}` : "");

/** The whole guide as Markdown: same section order as the page. */
export function toMarkdown(g: Guide, url: string): string {
  const s = guideState(g);
  const L: string[] = [];
  L.push(`# ${g.app_name}: OAuth runway`, "", `Source: ${url}`, `Generated by ${g.generated.by}${g.generated.model ? ` (${g.generated.model})` : ""} on ${g.generated.at.slice(0, 10)}`, "");
  if (g.composio.managed_oauth.value) L.push("> **Composio-managed OAuth available.** You may not need your own app. You still might, for your own branding on the consent screen, custom scopes or your own rate limits.", "");
  else L.push("> **Bring your own app.** Composio has no managed OAuth app for this toolkit.", "");
  L.push("## At a glance", "");
  if (s.kind === "grade") {
    L.push(`- **Grade ${s.grade.grade}**: ${s.grade.reason}`, `- Time to first connection: ${s.grade.time_to_first_connection.label}`, `- Time to production: ${s.grade.time_to_production.label}`, `- Approval wait: ${s.grade.time_to_production.approval_wait_label}`, `- Active effort: ${formatHours(s.grade.active_hours)}`, `- Confidence: ${s.grade.confidence.label} (${s.grade.confidence.note})`);
  } else if (s.kind === "range") L.push(`- **${s.range.label}** (high end assumes ${s.range.max_kind.replace(/_/g, " ")})`);
  else L.push(`- **${s.message}**`);
  if (s.partial) L.push(`- Partial guide${g.sections_failed?.length ? `: sections failed: ${g.sections_failed.map((f) => `${f.section} (${f.reason})`).join("; ")}` : ""}`);
  if (g.unknowns?.length) {
    L.push("", "### Unknown", "");
    for (const u of g.unknowns) L.push(`- ${u.question} _(would be confirmed by ${u.confirm_with})_`);
  }
  L.push("", "## The path", "");
  for (const st of g.stages) {
    L.push(`### ${st.title}${st.optional ? " (optional)" : ""}`, `Who: ${WHO[st.who]} · Effort: ${fmtHours(st.active_hours.value)} ${tag(st.active_hours.evidence)} · Wait: ${fmtWait(st.wait_days.value)} ${tag(st.wait_days.evidence)}${st.only_for_tiers?.length ? ` · Only for ${st.only_for_tiers.join("/")} scopes` : ""}`, "");
    for (const x of st.steps) L.push(`1. ${x.text}${x.url ? ` (${x.url})` : ""} ${tag(x.evidence)}${cite(x.evidence)}`);
    L.push("");
  }
  if (g.scopes.length) {
    L.push("## Scopes", "", "| Scope | Purpose | Tier | Triggers review |", "|---|---|---|---|");
    for (const sc of g.scopes) L.push(`| ${sc.name} | ${sc.purpose} | ${sc.tier} | ${yn(sc.triggers_review.value)} ${tag(sc.triggers_review.evidence)} |`);
    L.push("");
  }
  L.push("## Requirements & gotchas", "");
  for (const x of [...g.requirements, ...g.gotchas]) L.push(`- [ ] ${x.value} ${tag(x.evidence)}${cite(x.evidence)}`);
  L.push("", "## Blockers", "");
  for (const b of g.blockers) L.push(`- **${b.symptom}**: ${b.cause}. Fix: ${b.fix} ${tag(b.evidence)}`);
  if (g.provider_email_draft) L.push("", "### Email to the provider", "", "```", g.provider_email_draft, "```");
  L.push("", "## Agent checked", "");
  for (const c of g.agent_checks) L.push(`- ${c.check}: ${c.result} ${tag(c.evidence)}`);
  L.push("", "## You do", "");
  for (const y of g.you_do) L.push(`- [ ] ${y.step}${y.url ? ` (${y.url})` : ""}`);
  L.push("", "## Using it in Composio", "", ...composioSteps(g).map((x) => `1. ${x.text}${x.url ? ` (${x.url})` : ""}`), "");
  return L.join("\n");
}

/** A plain checklist: your steps, then requirements and gotchas, then the path's steps. */
export function toChecklist(g: Guide): string {
  const L = [`# ${g.app_name}: checklist`, ""];
  L.push("## You do", ...g.you_do.map((y) => `- [ ] ${y.step}${y.url ? ` (${y.url})` : ""}`), "");
  L.push("## Requirements & gotchas", ...[...g.requirements, ...g.gotchas].map((x) => `- [ ] ${x.value}`), "");
  for (const st of g.stages) L.push(`## ${st.title}`, ...st.steps.map((x) => `- [ ] ${x.text}`), "");
  return L.join("\n");
}

/** Custom auth config in Composio (bring your own OAuth app). */
export function composioSteps(g: Guide): { text: string; url?: string }[] {
  const slug = g.composio.toolkit_slug;
  return [
    { text: `Open the ${g.app_name} toolkit in Composio${slug ? ` (${slug})` : ""}`, url: slug ? `https://docs.composio.dev/toolkits/${encodeURIComponent(slug)}` : "https://docs.composio.dev/toolkits" },
    { text: "Create an auth config, choose OAuth2 and turn on \"use your own developer app\"", url: "https://docs.composio.dev/docs/custom-auth-configs" },
    { text: `Paste the client ID and secret from your ${g.app_name} app, with the scopes you picked above` },
    { text: "Add Composio's callback URL as a redirect URI in your app: https://backend.composio.dev/api/v3/toolkits/auth/callback" },
    { text: "Connect a test account through a connected-account link, then check the consent screen shows your app", url: "https://docs.composio.dev/docs/authenticating-tools" },
  ];
}

// ---------------------------------------------------------------- re-check diff

export type DiffRow = { section: string; claim: string; change: "added" | "removed" | "changed"; before?: string; after?: string };

const key = (r: LedgerRow) => `${r.section}::${r.claim.split(":")[0]}`;
const show = (r: LedgerRow) => `${r.claim} ${tag(r.evidence)}`;

/** Claims that changed between two versions of a guide (by section and claim label). */
export function diffGuides(before: Guide, after: Guide): DiffRow[] {
  const a = new Map(ledger(before).map((r) => [key(r), r]));
  const b = new Map(ledger(after).map((r) => [key(r), r]));
  const out: DiffRow[] = [];
  for (const [k, r] of a) {
    const n = b.get(k);
    if (!n) out.push({ section: r.section, claim: r.claim, change: "removed", before: show(r) });
    else if (show(n) !== show(r)) out.push({ section: r.section, claim: r.claim.split(":")[0]!, change: "changed", before: show(r), after: show(n) });
  }
  for (const [k, r] of b) if (!a.has(k)) out.push({ section: r.section, claim: r.claim, change: "added", after: show(r) });
  return out;
}
