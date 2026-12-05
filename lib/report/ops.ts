/**
 * /ops: the function's own metrics, from stored run traces, stored guides and the stored quota snapshot.
 * Pure (the page loads the data). Shows no IPs, keys, raw queries or org IDs: runs are listed by app slug and
 * every recorded text goes through redactIds.
 */
import { redactIds } from "../agent/redact";
import type { BusyLog, QuotaState } from "../agent/quota";
import type { RunTrace } from "../agent/store";
import type { Guide } from "../schema";
import { guideState } from "../ui/view";
import { type Block, type Doc, type Section, pct } from "./doc";
import { failureCause } from "./verification";

export type OpsInput = {
  runs: RunTrace[];
  libraryCount: number;
  /** Every stored generated guide version. */
  versions: { slug: string; version: number; guide: Guide }[];
  busy: BusyLog | null;
  quota: QuotaState;
  now: number;
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const secs = (ms: number | null) => (ms === null ? "-" : `${(Math.floor(ms / 100) / 10).toFixed(1)} s`);
const int = (x: number) => String(Math.floor(x));
const iso = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ");
const tally = <T extends string>(xs: T[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>())].sort((a, b) => b[1] - a[1]);

/** Older traces lack some fields; normalise so every metric reads the same shape. */
const norm = (r: RunTrace): RunTrace => ({ ...r, steps: r.steps ?? [], tool_calls: r.tool_calls ?? [], tokens: { input: r.tokens?.input ?? 0, output: r.tokens?.output ?? 0, cache_read: r.tokens?.cache_read ?? 0, by_model: r.tokens?.by_model ?? {} } });

export function buildOps(input: OpsInput): Doc {
  const runs = input.runs.map(norm);
  const sections: Section[] = [];
  const byRun = new Map(input.versions.filter((v) => v.guide.generated.run_id).map((v) => [v.guide.generated.run_id!, v.guide]));

  // Guides
  const slugs = new Set(input.versions.map((v) => v.slug));
  sections.push({
    title: "Guides",
    blocks: [{ kind: "table", head: ["", "Count"], rows: [
      ["Library guides", String(input.libraryCount)],
      ["Agent guides (slugs)", String(slugs.size)],
      ["Agent guide versions", String(input.versions.length)],
      ["Freshness rule", "a guide older than 30 days is flagged for re-check"],
      ["Agent guide versions older than 30 days", String(input.versions.filter((v) => input.now - Date.parse(v.guide.generated.at) > 30 * 86_400_000).length)],
    ] }],
  });

  // Runs by status and result
  const results = runs.map((r) => {
    const g = byRun.get(r.id);
    // Before versioning (CORRECTIONS 16) a re-run overwrote the guide, so older runs with a slug lost theirs.
    if (!g) return r.slug ? "guide overwritten (saved before versioning)" : "no guide (not identified or failed)";
    const s = guideState(g);
    return s.kind === "grade" ? "graded" : s.kind === "range" ? "range" : "not graded";
  });
  const times = runs.map((r) => r.ms);
  sections.push({
    title: "Runs",
    blocks: [
      { kind: "p", text: `${runs.length} stored runs${runs.length ? `, ${iso(Math.min(...runs.map((r) => r.created_at)))} to ${iso(Math.max(...runs.map((r) => r.created_at)))} UTC` : ""}. Median run time ${secs(median(times))}.` },
      { kind: "table", head: ["Status", "Runs"], rows: tally(runs.map((r) => r.status)).map(([k, v]) => [k, String(v)]) },
      { kind: "table", head: ["Result", "Runs"], rows: tally(results).map(([k, v]) => [k, String(v)]) },
      { kind: "p", text: `Quota "busy" answers: ${input.busy ? `${input.busy.count} since ${iso(input.busy.first_at)} UTC (${Object.entries(input.busy.by_source).map(([k, v]) => `${k} ${v}`).join(", ")})` : "0 recorded"}. A busy answer runs nothing and saves no trace, so it is counted separately.` },
    ],
  });

  // Models
  const calls = runs.flatMap((r) => r.llm_calls ?? []);
  const models = [...new Set([...calls.map((c) => c.model), ...runs.flatMap((r) => Object.keys(r.tokens.by_model))])].sort();
  const withTiming = runs.filter((r) => r.llm_calls?.length).length;
  const withTokens = runs.filter((r) => Object.keys(r.tokens.by_model).length).length;
  sections.push({
    title: "Models",
    blocks: [
      { kind: "table", head: ["Model", "HTTP attempts", "429s", "Other errors", "Median latency", "Median wait before send", "Tokens in", "Tokens out", "Runs using it", "Tokens per run (mean)"], rows: models.map((m) => {
        const cs = calls.filter((c) => c.model === m);
        const used = runs.filter((r) => r.tokens.by_model[m]);
        const tin = used.reduce((a, r) => a + r.tokens.by_model[m]!.input, 0), tout = used.reduce((a, r) => a + r.tokens.by_model[m]!.output, 0);
        return [m, String(cs.length), String(cs.filter((c) => c.status === 429).length), String(cs.filter((c) => c.status === "error" || (typeof c.status === "number" && c.status >= 400 && c.status !== 429)).length),
          secs(median(cs.map((c) => c.request_ms + c.response_ms))), secs(median(cs.map((c) => c.waiting_ms))), int(tin), int(tout), String(used.length), used.length ? int((tin + tout) / used.length) : "-"];
      }) },
      { kind: "note", text: `HTTP attempts, 429s and latency come from ${withTiming} of ${runs.length} runs (older traces have no per-call timing). Tokens per model come from ${withTokens} of ${runs.length} runs. Latency is send to full response.` },
    ],
  });

  // Failed sections
  const failures = input.versions.flatMap((v) => (v.guide.sections_failed ?? []).map((f) => ({ ...f, slug: v.slug })));
  const sectionRows = tally(failures.map((f) => f.section)).map(([sec, n]) => {
    const causes = tally(failures.filter((f) => f.section === sec).map((f) => failureCause(f.reason)));
    return [sec, String(n), causes.map(([c, k]) => `${c} (${k})`).join("; ")];
  });
  const failedRuns = runs.filter((r) => r.status === "failed" || r.status === "error");
  sections.push({
    title: "Failed sections",
    blocks: [
      { kind: "p", text: `${failures.length} failed sections across ${input.versions.filter((v) => v.guide.sections_failed?.length).length} of ${input.versions.length} stored guide versions.` },
      ...(sectionRows.length ? [{ kind: "table" as const, head: ["Section", "Failures", "Causes (from the recorded reasons)"], rows: sectionRows }] : []),
      ...(failedRuns.length ? [{ kind: "list" as const, items: failedRuns.map((r) => `${iso(r.created_at)} ${r.slug ?? r.app_key ?? "(not identified)"}: ${r.status}: ${redactIds(r.reason ?? "no reason recorded").slice(0, 200)}`) }] : []),
    ],
  });

  // Fallback model
  const fb = runs.flatMap((r) => r.steps.map((s) => s.detail.match(/^(\w+): (\S+) rate limited .*switching to (\S+)$/)).filter((m): m is RegExpMatchArray => !!m));
  sections.push({
    title: "Fallback model",
    blocks: [fb.length
      ? { kind: "table", head: ["From", "To", "Sections"], rows: tally(fb.map((m) => `${m[2]} -> ${m[3]}`)).map(([k, v]) => [...k.split(" -> "), String(v)]) }
      : { kind: "p", text: "No section has used the fallback model yet (it was added after the stored runs; CORRECTIONS 17)." }],
  });

  // Firecrawl
  const perRun = runs.map((r) => r.tool_calls.filter((t) => t.tool === "search"));
  const searches = perRun.flat();
  sections.push({
    title: "Firecrawl",
    blocks: [{ kind: "table", head: ["", "Value"], rows: [
      ["Searches", String(searches.length)],
      ["Failed searches", `${searches.filter((s) => !s.ok).length}${searches.length ? ` (${pct(searches.filter((s) => !s.ok).length / searches.length)})` : ""}`],
      ["Searches per run (median)", String(median(perRun.map((p) => p.length)) ?? "-")],
      ["Searches per run (max)", String(perRun.length ? Math.max(...perRun.map((p) => p.length)) : "-")],
      ["JS re-fetches (scrape)", String(runs.flatMap((r) => r.tool_calls).filter((t) => t.tool === "fetch_page_js").length)],
    ] }],
  });

  // Quota snapshot
  const q = input.quota;
  const qBlocks: Block[] = [
    { kind: "table", head: ["Groq model", "Seen", "Tokens left this minute", "Requests left today", "Blocked until"], rows: Object.entries(q.groq).sort().map(([m, s]) => [m, iso(s.at), s.tpm_remaining === undefined ? "-" : String(s.tpm_remaining), s.rpd_remaining === undefined ? "-" : String(s.rpd_remaining), s.blocked_until && s.blocked_until > input.now ? `${iso(s.blocked_until)} UTC` : "-"]) },
    { kind: "p", text: `Firecrawl: ${q.firecrawl?.blocked_until && q.firecrawl.blocked_until > input.now ? `blocked until ${iso(q.firecrawl.blocked_until)} UTC` : "not blocked"} (last 429 ${q.firecrawl ? iso(q.firecrawl.at) + " UTC" : "none recorded"}). Credits are checked before each run, not on this page.` },
    { kind: "note", text: "Stored snapshot from the last run's rate-limit headers; this page makes no API calls." },
  ];
  sections.push({ title: "Quota (stored snapshot)", blocks: qBlocks });

  // Recent runs
  sections.push({
    title: "Recent runs",
    blocks: [{ kind: "table", head: ["Time (UTC)", "App", "Status", "Result", "Time", "Extraction models"], rows: runs.slice(0, 15).map((r, i) => [iso(r.created_at), r.slug ?? "(no guide)", r.status, results[i]!, secs(r.ms), r.section_models ? [...new Set(Object.values(r.section_models))].join(" + ") : "-"]) }],
  });

  return { title: "Ops", intro: [{ kind: "p", text: "The agent's own metrics, from stored run traces and guides. No IPs, keys, raw queries or org IDs are shown." }], sections };
}
