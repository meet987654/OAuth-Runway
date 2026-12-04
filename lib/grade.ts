import type { Evidence, Guide, Range, ReviewKind, Scope, ScopeTier, Stage, Wait } from "./schema";

export type Grade = "A" | "B" | "C" | "D" | "E";
const GRADES: Grade[] = ["A", "B", "C", "D", "E"];

/** A required production stage whose stated maximum wait is above this many days grades at least D. */
export const LONG_WAIT_DAYS = 28;

/** One reason that pushes the grade up. The highest level wins; ties keep insertion order. */
export type Driver = { level: number; reason: string; uncertain: boolean };

export type Clock = {
  active_hours: Range;
  /** [low, high]. When `wait_max_only`, the low end is not stated and only `high` is meaningful. */
  wait_days: Range;
  wait_max_only: boolean;
  /** True when at least one counted stage has no stated value (null): the clock is a floor. */
  unknown: boolean;
  label: string;
};

export type GradeResult = {
  grade: Grade;
  reason: string;
  drivers: Driver[];
  time_to_first_connection: Clock;
  time_to_production: Clock & { approval_wait_days: Range; approval_wait_max_only: boolean; approval_wait_unknown: boolean; approval_wait_label: string };
  active_hours: Range;
  confidence: { score: number; label: "high" | "medium" | "low"; proven: number; total: number; estimates: number; note: string };
  selected_scopes: string[];
  counted_stages: string[];
};

const isUncertain = (e: Evidence) => e.kind === "uncertain";
const round = (n: number) => Math.round(n * 100) / 100;

const KIND_LABEL: Record<ReviewKind, string> = {
  none: "no review",
  optional_listing: "a marketplace listing",
  light_review: "a light review",
  app_review: "App review",
  verification: "Verification",
  partner_program: "Acceptance into a partner programme",
  closed: "closed",
};

// ---------------------------------------------------------------- durations

const maxOf = (w: Wait): number => (Array.isArray(w) ? w[1] : w.up_to);
const isUpTo = (w: Wait): w is { up_to: number } => !Array.isArray(w);

/** A single duration in days, in the unit a reader expects ("10 days", "10 weeks"). */
export function formatDuration(days: number): string {
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  const w = Math.round(days / 7);
  return `${w} weeks`;
}

export function formatHours([lo, hi]: Range): string {
  if (hi < 1) return lo === hi ? `${Math.round(hi * 60)} min` : `${Math.round(lo * 60)}–${Math.round(hi * 60)} min`;
  return lo === hi ? `${hi} h` : `${lo}–${hi} h`;
}

export function formatDays([lo, hi]: Range): string {
  if (hi === 0) return "no wait";
  if (hi < 14) return lo === hi ? formatDuration(hi) : `${lo}–${hi} days`;
  const wlo = Math.max(1, Math.round(lo / 7));
  const whi = Math.round(hi / 7);
  return wlo === whi ? `${whi} weeks` : `${wlo}–${whi} weeks`;
}

/** Format a wait as stated: a range, or "up to N" when only a maximum is given. */
export function formatWait(range: Range, maxOnly: boolean): string {
  if (range[1] === 0) return "no wait";
  return maxOnly ? `up to ${formatDuration(range[1])}` : formatDays(range);
}

const formatStageWait = (w: Wait) => (isUpTo(w) ? formatWait([0, w.up_to], true) : formatDays(w));

function sumHours(rs: (Range | null)[]) {
  let lo = 0, hi = 0, unknown = false;
  for (const r of rs) {
    if (r === null) unknown = true;
    else { lo += r[0]; hi += r[1]; }
  }
  return { range: [round(lo), round(hi)] as Range, unknown };
}

function sumWaits(ws: (Wait | null)[]) {
  let lo = 0, hi = 0, unknown = false, maxOnly = false;
  for (const w of ws) {
    if (w === null) unknown = true;
    else if (isUpTo(w)) { hi += w.up_to; if (w.up_to > 0) maxOnly = true; }
    else { lo += w[0]; hi += w[1]; }
  }
  return { range: [round(lo), round(hi)] as Range, unknown, maxOnly };
}

function clockLabel(hours: Range, wait: Range, maxOnly: boolean, unknown: boolean): string {
  const base = wait[1] === 0 ? formatHours(hours) : `${formatWait(wait, maxOnly)} wait + ${formatHours(hours)} of work`;
  return unknown ? `${base}, plus unstated` : base;
}

// ---------------------------------------------------------------- stages and scopes

function selectScopes(guide: Guide, selected?: string[]): Scope[] {
  if (selected === undefined) return guide.scopes;
  const want = new Set(selected);
  return guide.scopes.filter((s) => want.has(s.name));
}

/** Stages that count for these scopes: not optional, tier matches, and not superseded by another counted stage. */
export function applicableStages(guide: Guide, scopes: Scope[]): Stage[] {
  // Partner and admin scopes always bring their stages (programme application, customer admin consent), even without provider review.
  const tiers = new Set<ScopeTier>(scopes.filter((s) => s.triggers_review.value || s.tier === "partner" || s.tier === "admin").map((s) => s.tier));
  const counted = guide.stages.filter((st) => {
    if (st.optional) return false;
    if (st.only_for_tiers && st.only_for_tiers.length > 0) return st.only_for_tiers.some((t) => tiers.has(t));
    return true;
  });
  const superseded = new Set(counted.flatMap((s) => s.supersedes?.stages ?? []));
  return counted.filter((s) => !superseded.has(s.id));
}

function kindDriver(kind: ReviewKind, required: boolean, approvalWait: string): Omit<Driver, "uncertain"> | null {
  if (kind === "closed") return { level: 4, reason: "Closed: invite-only or no public OAuth for third-party apps." };
  if (kind === "none") return null;
  if (!required) return { level: 1, reason: `Self-serve; ${KIND_LABEL[kind].toLowerCase()} is optional and not needed for production.` };
  const level = kind === "optional_listing" || kind === "light_review" ? 1 : kind === "app_review" ? 2 : 3;
  const what = level === 1 ? `Self-serve with ${KIND_LABEL[kind].toLowerCase()} before production` : `${KIND_LABEL[kind]} required before production`;
  return { level, reason: `${what}; ${approvalWait}.` };
}

function scopeDriver(s: Scope): Omit<Driver, "uncertain"> | null {
  if (s.tier === "partner") return { level: 3, reason: `Scope ${s.name} is only available through a partner programme.` };
  if (!s.triggers_review.value) {
    return s.tier === "admin" ? { level: 1, reason: `Scope ${s.name} needs an admin of each customer org to consent.` } : null;
  }
  switch (s.tier) {
    case "restricted":
      return { level: 3, reason: `Restricted scope ${s.name} needs verification and a security assessment.` };
    case "sensitive":
      return { level: 2, reason: `Sensitive scope ${s.name} needs provider review before production.` };
    default:
      return { level: 2, reason: `Scope ${s.name} triggers provider review before production.` };
  }
}

// ---------------------------------------------------------------- confidence

/** Walk the guide and collect every Evidence object (claims, steps, blockers, agent checks, supersedes). */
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

/** Share of claims that are tested/sourced AND verified. Our own effort estimates are excluded and reported separately. */
export function computeConfidence(guide: Guide): GradeResult["confidence"] {
  const all = collectEvidence(guide);
  const estimates = all.filter((e) => e.estimate === true).length;
  const claims = all.filter((e) => e.estimate !== true);
  const proven = claims.filter((e) => e.kind !== "uncertain" && e.verified === true).length;
  const score = claims.length === 0 ? 0 : round(proven / claims.length);
  const label = score >= 0.8 ? "high" : score >= 0.5 ? "medium" : "low";
  const note = `${proven} of ${claims.length} claims proven` + (estimates ? `; ${estimates} effort estimates are ours and not counted` : "");
  return { score, label, proven, total: claims.length, estimates, note };
}

// ---------------------------------------------------------------- grade

/**
 * Deterministic grade + clocks. The LLM never writes the grade: it only fills structured fields.
 * selectedScopes: scope names the agent needs. `undefined` = every scope in the guide; `[]` = none.
 */
export function computeGrade(guide: Guide, selectedScopes?: string[]): GradeResult {
  const scopes = selectScopes(guide, selectedScopes);
  const r = guide.review;

  const stages = applicableStages(guide, scopes);
  const first = stages.filter((s) => s.phase === "first_connection");
  const prod = stages.filter((s) => s.phase === "production");

  const fh = sumHours(first.map((s) => s.active_hours.value));
  const fw = sumWaits(first.map((s) => s.wait_days.value));
  const ph = sumHours(stages.map((s) => s.active_hours.value));
  const pw = sumWaits(stages.map((s) => s.wait_days.value));
  const aw = sumWaits(prod.map((s) => s.wait_days.value));
  const approvalWait =
    aw.range[1] === 0 && aw.unknown ? "wait not stated"
    : aw.range[1] === 0 ? "no stated wait"
    : `stated wait ${formatWait(aw.range, aw.maxOnly)}${aw.unknown ? " plus unstated stages" : ""}`;

  const drivers: Driver[] = [];
  const kd = kindDriver(r.kind.value, r.required_for_production.value, approvalWait);
  if (kd) drivers.push({ ...kd, uncertain: isUncertain(r.kind.evidence) || isUncertain(r.required_for_production.evidence) });
  if (r.security_assessment.value)
    drivers.push({ level: 3, reason: "A third-party security assessment is required.", uncertain: isUncertain(r.security_assessment.evidence) });
  if (r.paid_tier_required.value)
    drivers.push({ level: 3, reason: "A paid plan or tier is required for API/OAuth access.", uncertain: isUncertain(r.paid_tier_required.evidence) });
  for (const s of scopes) {
    const d = scopeDriver(s);
    if (d) drivers.push({ ...d, uncertain: isUncertain(s.triggers_review.evidence) });
  }
  for (const st of prod) {
    const w = st.wait_days.value;
    if (w !== null && maxOf(w) > LONG_WAIT_DAYS)
      drivers.push({ level: 3, reason: `${st.title}: stated wait ${formatStageWait(w)}, over ${LONG_WAIT_DAYS / 7} weeks.`, uncertain: isUncertain(st.wait_days.evidence) });
  }

  drivers.sort((a, b) => b.level - a.level);
  const top = drivers[0];
  const grade = GRADES[top?.level ?? 0] as Grade;
  let reason: string;
  if (top) reason = top.reason + (top.uncertain ? " (unconfirmed)" : "");
  else {
    reason = "Self-serve: no review step, production immediately.";
    if (isUncertain(r.required_for_production.evidence) || isUncertain(r.kind.evidence)) reason += " (unconfirmed)";
  }

  return {
    grade,
    reason,
    drivers,
    time_to_first_connection: {
      active_hours: fh.range, wait_days: fw.range, wait_max_only: fw.maxOnly, unknown: fh.unknown || fw.unknown,
      label: clockLabel(fh.range, fw.range, fw.maxOnly, fh.unknown || fw.unknown),
    },
    time_to_production: {
      active_hours: ph.range, wait_days: pw.range, wait_max_only: pw.maxOnly, unknown: ph.unknown || pw.unknown,
      label: clockLabel(ph.range, pw.range, pw.maxOnly, ph.unknown || pw.unknown),
      approval_wait_days: aw.range, approval_wait_max_only: aw.maxOnly, approval_wait_unknown: aw.unknown,
      approval_wait_label: aw.range[1] === 0 && aw.unknown ? "not stated" : formatWait(aw.range, aw.maxOnly) + (aw.unknown ? ", plus unstated" : ""),
    },
    active_hours: ph.range,
    confidence: computeConfidence(guide),
    selected_scopes: scopes.map((s) => s.name),
    counted_stages: stages.map((s) => s.id),
  };
}
