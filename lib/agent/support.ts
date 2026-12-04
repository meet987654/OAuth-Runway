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
reason: one short sentence. Answer every id exactly once.`;

export type SupportItem = { id: string; claim: string; quote: string; ev: Evidence };
export type SupportReport = {
  checked: number;
  downgraded: { id: string; claim: string; quote: string; reason: string }[];
  /** Items not checked because their batch call failed (they stay as they were, and the verifier still runs). */
  unchecked: number;
  errors: string[];
};

const fmtWait = (w: Wait | null) => (w === null ? "not stated" : Array.isArray(w) ? `${w[0]}–${w[1]} days` : `up to ${w.up_to} days`);
const yn = (b: boolean) => (b ? "yes" : "no");

/** Every sourced claim in the guide with a readable claim sentence. Tested (probe) and code-made evidence are skipped. */
export function collectSupportItems(g: Guide): SupportItem[] {
  const out: SupportItem[] = [];
  const add = (id: string, claim: string, ev: Evidence) => {
    if (ev.kind === "sourced" && ev.quote) out.push({ id, claim, quote: ev.quote, ev });
  };
  g.stages.forEach((s, i) => {
    s.steps.forEach((st, j) => add(`stage${i}.step${j}`, `${s.title}: ${st.text}`, st.evidence));
    add(`stage${i}.wait`, `${s.title} takes ${fmtWait(s.wait_days.value)}.`, s.wait_days.evidence);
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
  const items = collectSupportItems(g);
  const report: SupportReport = { checked: 0, downgraded: [], unchecked: 0, errors: [] };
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
