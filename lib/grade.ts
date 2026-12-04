import type { Evidence, Guide, Range, ReviewKind, Scope, ScopeTier, Stage } from "./schema";

export type Grade = "A" | "B" | "C" | "D" | "E";
const GRADES: Grade[] = ["A", "B", "C", "D", "E"];

/** One reason that pushes the grade up. The highest level wins. */
export type Driver = { level: number; reason: string; uncertain: boolean };

export type Clock = {
  active_hours: Range;
  wait_days: Range;
  /** True when at least one counted stage has an unknown (null) estimate: the range is a floor. */
  unknown: boolean;
  label: string;
};

export type GradeResult = {
  grade: Grade;
  reason: string;
  drivers: Driver[];
  time_to_first_connection: Clock;
  time_to_production: Clock & { approval_wait_days: Range; approval_wait_unknown: boolean };
  active_hours: Range;
  confidence: { score: number; label: "high" | "medium" | "low"; proven: number; total: number };
  selected_scopes: string[];
};

const isUncertain = (e: Evidence) => e.kind === "uncertain";

/** Grade from the app-level review kind. When review isn't required for production, it caps at B (optional). */
function kindDriver(kind: ReviewKind, required: boolean): Omit<Driver, "uncertain"> | null {
  if (kind === "closed") return { level: 4, reason: "Closed: invite-only or no public OAuth for third-party apps." };
  if (kind === "none") return null;
  if (!required) {
    return { level: 1, reason: `Self-serve; ${label(kind)} is optional and not needed for production.` };
  }
  switch (kind) {
    case "optional_listing":
    case "light_review":
      return { level: 1, reason: `Self-serve with ${label(kind)} before production.` };
    case "app_review":
      return { level: 2, reason: "App review is required before production (a wait of days)." };
    case "verification":
      return { level: 3, reason: "Verification is required before production (a wait of weeks)." };
    case "partner_program":
      return { level: 3, reason: "You must be accepted into a partner programme before production." };
  }
}

function label(kind: ReviewKind): string {
  return kind.replace(/_/g, " ");
}

function scopeDriver(s: Scope): Omit<Driver, "uncertain"> | null {
  const reviews = s.triggers_review.value;
  if (s.tier === "partner") return { level: 3, reason: `Scope ${s.name} is only available through a partner programme.` };
  if (!reviews) {
    return s.tier === "admin" ? { level: 1, reason: `Scope ${s.name} needs an admin of each customer org to consent.` } : null;
  }
  switch (s.tier) {
    case "restricted":
      return { level: 3, reason: `Restricted scope ${s.name} needs verification and a security assessment.` };
    case "sensitive":
      return { level: 2, reason: `Sensitive scope ${s.name} needs provider review before production.` };
    case "admin":
    case "basic":
      return { level: 2, reason: `Scope ${s.name} triggers provider review before production.` };
  }
}

function selectScopes(guide: Guide, selected?: string[]): Scope[] {
  if (selected === undefined) return guide.scopes;
  const want = new Set(selected);
  return guide.scopes.filter((s) => want.has(s.name));
}

export function applicableStages(guide: Guide, scopes: Scope[]): Stage[] {
  const tiers = new Set<ScopeTier>(scopes.filter((s) => s.triggers_review.value || s.tier === "partner").map((s) => s.tier));
  return guide.stages.filter((st) => {
    if (st.optional) return false;
    if (st.only_for_tiers && st.only_for_tiers.length > 0) return st.only_for_tiers.some((t) => tiers.has(t));
    return true;
  });
}

function sum(ranges: (Range | null)[]): { range: Range; unknown: boolean } {
  let lo = 0;
  let hi = 0;
  let unknown = false;
  for (const r of ranges) {
    if (r === null) unknown = true;
    else {
      lo += r[0];
      hi += r[1];
    }
  }
  return { range: [round(lo), round(hi)], unknown };
}

const round = (n: number) => Math.round(n * 100) / 100;

export function formatHours([lo, hi]: Range): string {
  if (hi < 1) return lo === hi ? `${Math.round(hi * 60)} min` : `${Math.round(lo * 60)}–${Math.round(hi * 60)} min`;
  return lo === hi ? `${hi} h` : `${lo}–${hi} h`;
}

export function formatDays([lo, hi]: Range): string {
  if (hi === 0) return "no wait";
  if (hi < 14) return lo === hi ? `${hi} days` : `${lo}–${hi} days`;
  const wlo = Math.max(1, Math.round(lo / 7));
  const whi = Math.round(hi / 7);
  return wlo === whi ? `${whi} weeks` : `${wlo}–${whi} weeks`;
}

function clockLabel(hours: Range, wait: Range, unknown: boolean): string {
  const base = wait[1] === 0 ? formatHours(hours) : `${formatDays(wait)} wait + ${formatHours(hours)} of work`;
  return unknown ? `${base}, plus unknown` : base;
}

/** Walk the guide and collect every Evidence object (claims, steps, blockers, agent checks). */
export function collectEvidence(node: unknown, out: Evidence[] = []): Evidence[] {
  if (Array.isArray(node)) {
    for (const n of node) collectEvidence(n, out);
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === "evidence" && v && typeof v === "object" && "kind" in v) out.push(v as Evidence);
      else collectEvidence(v, out);
    }
  }
  return out;
}

export function computeConfidence(guide: Guide): GradeResult["confidence"] {
  const all = collectEvidence(guide);
  const proven = all.filter((e) => e.kind !== "uncertain" && e.verified === true).length;
  const score = all.length === 0 ? 0 : round(proven / all.length);
  const label = score >= 0.8 ? "high" : score >= 0.5 ? "medium" : "low";
  return { score, label, proven, total: all.length };
}

/**
 * Deterministic grade + clocks. The LLM never writes the grade: it only fills structured fields.
 * selectedScopes: scope names the agent needs. `undefined` = every scope in the guide; `[]` = none.
 */
export function computeGrade(guide: Guide, selectedScopes?: string[]): GradeResult {
  const scopes = selectScopes(guide, selectedScopes);
  const r = guide.review;
  const drivers: Driver[] = [];

  const kd = kindDriver(r.kind.value, r.required_for_production.value);
  if (kd) drivers.push({ ...kd, uncertain: isUncertain(r.kind.evidence) || isUncertain(r.required_for_production.evidence) });
  if (r.security_assessment.value)
    drivers.push({ level: 3, reason: "A third-party security assessment is required.", uncertain: isUncertain(r.security_assessment.evidence) });
  if (r.paid_tier_required.value)
    drivers.push({ level: 3, reason: "A paid plan or tier is required for API/OAuth access.", uncertain: isUncertain(r.paid_tier_required.evidence) });
  for (const s of scopes) {
    const d = scopeDriver(s);
    if (d) drivers.push({ ...d, uncertain: isUncertain(s.triggers_review.evidence) });
  }

  drivers.sort((a, b) => b.level - a.level);
  const top = drivers[0];
  const level = top?.level ?? 0;
  const grade = GRADES[level] as Grade;
  let reason = top ? top.reason : "Self-serve: no review needed, production immediately.";
  if (top?.uncertain) reason += " (unconfirmed)";

  const stages = applicableStages(guide, scopes);
  const first = stages.filter((s) => s.phase === "first_connection");
  const prodOnly = stages.filter((s) => s.phase === "production");

  const fh = sum(first.map((s) => s.active_hours.value));
  const fw = sum(first.map((s) => s.wait_days.value));
  const ph = sum(stages.map((s) => s.active_hours.value));
  const pw = sum(stages.map((s) => s.wait_days.value));
  const aw = sum(prodOnly.map((s) => s.wait_days.value));

  const firstUnknown = fh.unknown || fw.unknown;
  const prodUnknown = ph.unknown || pw.unknown;

  return {
    grade,
    reason,
    drivers,
    time_to_first_connection: {
      active_hours: fh.range,
      wait_days: fw.range,
      unknown: firstUnknown,
      label: clockLabel(fh.range, fw.range, firstUnknown),
    },
    time_to_production: {
      active_hours: ph.range,
      wait_days: pw.range,
      unknown: prodUnknown,
      label: clockLabel(ph.range, pw.range, prodUnknown),
      approval_wait_days: aw.range,
      approval_wait_unknown: aw.unknown,
    },
    active_hours: ph.range,
    confidence: computeConfidence(guide),
    selected_scopes: scopes.map((s) => s.name),
  };
}
