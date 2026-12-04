/**
 * Support check: does each selected quote actually back the claim it's attached to?
 * The verifier only proves a quote exists on the page; this asks a small model (openai/gpt-oss-20b on Groq) whether
 * the quote states the claim. Runs after cite resolution and before the verifier. A "no" makes the claim uncertain.
 */
import { z } from "zod";
import type { Evidence, Guide, Wait } from "../schema";
import type { CallTiming, Llm } from "./llm";
import { redactIds } from "./redact";

export const SupportSchema = z.strictObject({
  results: z.array(z.strictObject({ id: z.string(), supports: z.boolean(), reason: z.string() })),
});
export const SUPPORT_BATCH = 8;
export const NOT_SUPPORTED = "quote doesn't support the claim";

const SYSTEM = `You check citations. For each item, decide whether the quote, on its own, states or directly supports the claim.
supports=true only if the quote backs the claim's main point (paraphrase is fine). If the claim adds facts the quote doesn't contain, or the quote is about something else, supports=false.
Approximate wording counts for numbers: "around two weeks" supports 14 days; "up to 10 weeks" supports up to 70 days; "a few business days" supports a few days.
reason: one short sentence. Answer every id exactly once.`;

// ---------------------------------------------------------------- durations, checked in code (deterministic)

const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, few: 3 };
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30 };
const NUM = String.raw`(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|few)`;
const DURATION = new RegExp(String.raw`(up to|within|no more than|at most|around|about|approximately|roughly|~)?\s*${NUM}(?:\s*(?:-|–|to)\s*${NUM})?\s*(business |working |calendar )?(day|week|month)s?`, "gi");

/** Durations stated in a quote, in days: {lo, hi, upTo}. "around two weeks" -> 14; "2-4 weeks" -> 14..28; "up to 10 weeks" -> upTo 70. */
export function quoteDurations(quote: string): { lo: number; hi: number; upTo: boolean }[] {
  const out: { lo: number; hi: number; upTo: boolean }[] = [];
  for (const m of quote.matchAll(DURATION)) {
    const n = (x: string | undefined) => (x === undefined ? undefined : /^\d/.test(x) ? Number(x) : WORD_NUM[x.toLowerCase()]);
    const a = n(m[2]), b = n(m[3]);
    if (a === undefined) continue;
    const unit = UNIT_DAYS[m[5]!.toLowerCase()]!;
    // business days: 5 business days ~ 7 calendar days
    const k = m[4] && /business|working/i.test(m[4]) ? 7 / 5 : 1;
    out.push({ lo: a * unit, hi: (b ?? a) * unit * k, upTo: !!m[1] && /up to|within|no more than|at most/i.test(m[1]) });
  }
  return out;
}

const near = (x: number, y: number) => Math.abs(x - y) <= Math.max(1, 0.15 * y);

/** Does the quote state this wait, allowing approximate wording? Code-only; null = can't tell, ask the model. */
export function waitSupported(w: Wait, quote: string): boolean | null {
  const ds = quoteDurations(quote);
  if (!ds.length) return null;
  const [lo, hi] = Array.isArray(w) ? w : [w.up_to, w.up_to];
  // The high end must match; the low end too, unless the claim is a single value or the quote states only a maximum.
  return ds.some((d) => near(hi, d.hi) && (lo === hi || d.upTo || near(lo, d.lo))) ? true : null;
}

export type SupportItem = { id: string; claim: string; quote: string; ev: Evidence; wait?: Wait };
export type SupportReport = {
  checked: number;
  downgraded: { id: string; claim: string; quote: string; reason: string }[];
  /** Items not checked because their batch call failed (they stay as they were, and the verifier still runs). */
  unchecked: number;
  errors: string[];
};

const weeks = (d: number) => (d >= 14 && d % 7 === 0 ? ` (${d / 7} weeks)` : "");
const fmtWait = (w: Wait | null) =>
  w === null ? "not stated" : Array.isArray(w) ? (w[0] === w[1] ? `${w[0]} days${weeks(w[0])}` : `${w[0]}–${w[1]} days`) : `up to ${w.up_to} days${weeks(w.up_to)}`;
const yn = (b: boolean) => (b ? "yes" : "no");

/** Every sourced claim in the guide with a readable claim sentence. Tested (probe) and code-made evidence are skipped. */
export function collectSupportItems(g: Guide): SupportItem[] {
  const out: SupportItem[] = [];
  const add = (id: string, claim: string, ev: Evidence, wait?: Wait | null) => {
    if (ev.kind === "sourced" && ev.quote) out.push({ id, claim, quote: ev.quote, ev, ...(wait ? { wait } : {}) });
  };
  g.stages.forEach((s, i) => {
    s.steps.forEach((st, j) => add(`stage${i}.step${j}`, `${s.title}: ${st.text}`, st.evidence));
    add(`stage${i}.wait`, `${s.title} takes ${fmtWait(s.wait_days.value)}.`, s.wait_days.evidence, s.wait_days.value);
  });
  g.requirements.forEach((r, i) => add(`req${i}`, r.value, r.evidence));
  g.gotchas.forEach((r, i) => add(`gotcha${i}`, r.value, r.evidence));
  g.scopes.forEach((s, i) => add(`scope${i}`, `Scope ${s.name} ${s.triggers_review.value ? "requires" : "does not require"} review.`, s.triggers_review.evidence));
  const r = g.review;
  add("review.required", `A review, approval or listing is required before users outside the developer's own account can connect: ${yn(r.required_for_production.value)}.`, r.required_for_production.evidence);
  add("review.kind", r.kind.value === "closed" ? "The provider offers no public third-party OAuth." : `The review process is: ${r.kind.value.replace(/_/g, " ")}.`, r.kind.evidence);
  add("review.security", `A security assessment is required: ${yn(r.security_assessment.value)}.`, r.security_assessment.evidence);
  add("review.paid", `A paid plan is required: ${yn(r.paid_tier_required.value)}.`, r.paid_tier_required.evidence);
  add("review.cap", `Before review, the app is limited to ${r.test_mode_user_cap.value ?? "an unstated number of"} users.`, r.test_mode_user_cap.evidence);
  g.blockers.forEach((b, i) => add(`blocker${i}`, `${b.symptom}: caused by ${b.cause}; fix: ${b.fix}`, b.evidence));
  return out;
}

export async function checkSupport(
  g: Guide,
  llm: Llm,
  opts: { deadline: number; timeoutMs: number; onWait?: (ms: number, why: string) => void; onTiming?: (t: CallTiming) => void; onUsage?: (m: Awaited<ReturnType<Llm["parse"]>>["message"]) => void; batch?: number },
): Promise<SupportReport> {
  const all = collectSupportItems(g);
  const report: SupportReport = { checked: 0, downgraded: [], unchecked: 0, errors: [] };
  // Waits whose number the quote states (approximately) are settled in code; the rest go to the model.
  const items = all.filter((it) => {
    if (it.wait && waitSupported(it.wait, it.quote)) { report.checked++; return false; }
    return true;
  });
  const size = opts.batch ?? SUPPORT_BATCH;
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    try {
      const r = await llm.parse({
        system: SYSTEM,
        messages: [{ role: "user", content: JSON.stringify(batch.map((b) => ({ id: b.id, claim: b.claim, quote: b.quote }))) }],
        schema: SupportSchema, effort: "low", maxTokens: 1_200, timeoutMs: opts.timeoutMs, deadline: opts.deadline,
        onWait: opts.onWait, onTiming: opts.onTiming,
      });
      opts.onUsage?.(r.message);
      const byId = new Map((r.parsed?.results ?? []).map((x) => [x.id, x]));
      for (const b of batch) {
        const v = byId.get(b.id);
        if (!v) { report.unchecked++; continue; } // no verdict: leave as is
        report.checked++;
        if (!v.supports) {
          const ev = b.ev;
          ev.kind = "uncertain";
          ev.unsupported = true;
          ev.note = `${NOT_SUPPORTED}: ${v.reason}${ev.note ? `; ${ev.note}` : ""}`;
          report.downgraded.push({ id: b.id, claim: b.claim, quote: b.quote, reason: v.reason });
        }
      }
    } catch (e) {
      // Rate limit, unparseable output or HTTP error: this batch stays unchecked (never silently "supported").
      report.errors.push(redactIds(`${(e as Error).name}: ${(e as Error).message}`).slice(0, 200));
      report.unchecked += batch.length;
    }
  }
  return report;
}
