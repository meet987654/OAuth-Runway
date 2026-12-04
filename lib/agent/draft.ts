/**
 * What the LLM fills (structured output), and the deterministic mapping to a Guide.
 * The draft schema is deliberately simple (no tuples, no refinements); every evidence rule is enforced here in code:
 * - sourced needs a source_url that was fetched in THIS run and a non-empty quote, else it becomes uncertain
 * - the LLM can't produce "tested": only probe results are tested
 * - effort it invents is marked estimate: true
 */
import { z } from "zod";
import type { Evidence, Guide, Range, Scope, Stage, Wait } from "../schema";
import { ReviewKind, ScopeTier } from "../schema";
import type { ConsoleCheck, Page, ProbeResult } from "./tools";

const Ev = z.object({
  kind: z.enum(["sourced", "uncertain"]),
  source_url: z.string().nullable(),
  quote: z.string().nullable().describe("Verbatim text copied from the page, 1-2 sentences. Required when kind is sourced."),
  note: z.string().nullable(),
});
const claim = <T extends z.ZodType>(v: T) => z.object({ value: v, evidence: Ev });

export const ResolveSchema = z.strictObject({
  is_real_app: z.boolean().describe("true only if the query clearly names a real software product or service"),
  reason: z.string(),
  app_name: z.string(),
  homepage: z.string().nullable(),
  developer_docs_url: z.string().nullable(),
  developer_console_url: z.string().nullable().describe("Where developers register OAuth apps, if known"),
  docs_hosts: z.array(z.string()).describe("Exact hostnames serving the provider's developer docs, including on shared hosting, e.g. pipedrive.readme.io, developers.pipedrive.com"),
  review_hosts: z.array(z.string()).describe("Exact hostnames of the provider's app marketplace, partner programme or app directory, e.g. marketplace.zoho.com"),
  official_domains: z.array(z.string()).describe("The provider's own registrable domains for docs and developer pages, e.g. pipedrive.com, zoho.com"),
  oauth_hosts: z.array(z.string()).describe("Hostnames likely to serve OAuth/OIDC (e.g. accounts.example.com)"),
  composio_slug_guesses: z.array(z.string()).describe("Likely Composio toolkit slugs, lowercase with underscores, e.g. zoho, pipedrive"),
});
export type Resolution = z.infer<typeof ResolveSchema>;

export const DraftSchema = z.object({
  public_third_party_oauth: claim(z.boolean()).describe("Can a third-party developer register an OAuth app so ANY user of the provider can authorize it? false if only API keys, invite-only, or no public API."),
  stages: z.array(z.object({
    key: z.string().describe("short id, e.g. register, test, review"),
    title: z.string(),
    short_name: z.string().nullable(),
    who: z.enum(["agent", "you", "provider"]),
    phase: z.enum(["first_connection", "production"]),
    optional: z.boolean(),
    only_for_tiers: z.array(ScopeTier),
    supersedes: z.array(z.string()).describe("keys of stages this one replaces when both apply"),
    active_hours: z.object({ value: z.object({ lo: z.number(), hi: z.number() }).nullable(), evidence: Ev }),
    wait_days: z.object({ value: z.object({ lo: z.number().nullable(), hi: z.number(), max_only: z.boolean() }).nullable(), evidence: Ev }),
    steps: z.array(z.object({ text: z.string(), url: z.string().nullable(), evidence: Ev })),
  })),
  requirements: z.array(claim(z.string())),
  gotchas: z.array(claim(z.string())),
  scopes: z.array(z.object({ name: z.string(), purpose: z.string(), tier: ScopeTier, triggers_review: claim(z.boolean()) })),
  review: z.object({
    required_for_production: claim(z.boolean()),
    kind: claim(ReviewKind),
    security_assessment: claim(z.boolean()),
    paid_tier_required: claim(z.boolean()),
    test_mode_user_cap: claim(z.number().nullable()),
  }),
  blockers: z.array(z.object({ symptom: z.string(), cause: z.string(), fix: z.string(), evidence: Ev })),
  you_do: z.array(z.object({ step: z.string(), url: z.string().nullable() })),
  provider_email_draft: z.string().nullable(),
});
export type Draft = z.infer<typeof DraftSchema>;

// ---------------------------------------------------------------- sections (free-tier extraction: 5 small calls)
// What the model fills is FLAT: each claim is {value, evidence_kind, cite_ids, note}. The model never writes quote
// text: it cites numbered sentences ([P3.S2]) and code builds the quote and source_url from them (selected, never
// written). Every property is required, objects allow no extra properties, and "unknown" is null.

const evFields = {
  evidence_kind: z.enum(["sourced", "uncertain"]),
  cite_ids: z.array(z.string()),
  note: z.string().nullable(),
};
const flat = <T extends z.ZodType>(v: T) => z.strictObject({ value: v, ...evFields });
const FlatStep = z.strictObject({ text: z.string(), url: z.string().nullable(), ...evFields });
const FlatStage = z.strictObject({
  key: z.string(),
  title: z.string(),
  who: z.enum(["agent", "you", "provider"]),
  optional: z.boolean(),
  hours_lo: z.number().nullable(),
  hours_hi: z.number().nullable(),
  wait: z.strictObject({ days_lo: z.number().nullable(), days_hi: z.number().nullable(), max_only: z.boolean(), ...evFields }),
  steps: z.array(FlatStep),
});
/** Production stages (review, listing): no per-step list, keeps review_details under ~600 schema tokens. */
const FlatReviewStage = FlatStage.omit({ steps: true });

export const SECTIONS = {
  setup: z.strictObject({
    public_third_party_oauth: flat(z.boolean().nullable()),
    stages: z.array(FlatStage),
    you_do: z.array(z.strictObject({ step: z.string(), url: z.string().nullable() })),
  }),
  scopes: z.strictObject({
    scopes: z.array(z.strictObject({ name: z.string(), purpose: z.string(), tier: ScopeTier, triggers_review: z.boolean().nullable(), ...evFields })),
  }),
  review_gate: z.strictObject({
    required_for_production: flat(z.boolean().nullable()),
    kind: flat(ReviewKind.nullable()),
  }),
  review_details: z.strictObject({
    security_assessment: flat(z.boolean().nullable()),
    paid_tier_required: flat(z.boolean().nullable()),
    test_mode_user_cap: flat(z.number().nullable()),
    stages: z.array(FlatReviewStage),
    provider_email_draft: z.string().nullable(),
  }),
  limits: z.strictObject({
    requirements: z.array(flat(z.string())),
    gotchas: z.array(flat(z.string())),
    blockers: z.array(z.strictObject({ symptom: z.string(), cause: z.string(), fix: z.string(), ...evFields })),
  }),
} as const;
export type SectionName = keyof typeof SECTIONS;
export type SectionOut = { [K in SectionName]: z.infer<(typeof SECTIONS)[K]> };
export type FailedSection = { section: SectionName; reason: string };

type EvIn = z.infer<typeof Ev>;
export type FlatEv = { evidence_kind: "sourced" | "uncertain"; cite_ids: string[]; note: string | null };
/** Resolves cite ids to {url, quote}; see discover.resolveCites. */
export type CiteResolver = (ids: string[]) => { ok: true; url: string; quote: string } | { ok: false; reason: string };

export const NO_SOURCED_INFO = "No sourced information found for this section";
export const NOT_GRADED_REVIEW = "Not graded: review requirements unknown";
export const NOT_GRADED_SETUP = "Not graded: setup steps unknown";

export type Unknown = { field: string; question: string; confirm_with: string };
const REVIEW_PAGE = "the provider's app review / marketplace publishing policy page in its developer docs";
export const UNKNOWN_TEXT: Record<string, Unknown> = {
  "review.required_for_production": { field: "review.required_for_production", question: "Is an app review, approval or marketplace listing required before users outside our own account can authorize our OAuth app?", confirm_with: REVIEW_PAGE },
  "review.kind": { field: "review.kind", question: "If so, what kind of review is it (app review, verification, security assessment or partner programme), and how long does it usually take?", confirm_with: REVIEW_PAGE },
  stages: { field: "stages", question: "What are the steps to register an OAuth app and connect a first account?", confirm_with: "the provider's OAuth app registration guide" },
  "review.unlisted": { field: "review.applies_to", question: "Your docs say apps are reviewed before Marketplace listing. Do unlisted or private apps (not published to the Marketplace) also need review before users outside our own account can authorize them?", confirm_with: REVIEW_PAGE },
};

/** The cited gate sentence only talks about listing/publishing, not about who can authorize an unlisted app. */
export function listingOnlyQuote(quote: string | undefined): boolean {
  if (!quote) return false;
  return /\b(list(ing|ed)?|publish(ing|ed)?)\b/i.test(quote) && !/\b(install|authori[sz]|connect|production|private|unlisted|any user|other users|outside)/i.test(quote);
}

/** Graded guide whose gate quote only covers listing: mark it, and ask about unlisted apps. */
export function listingGate(g: Guide): Unknown[] {
  const r = g.review;
  if (!r.required_for_production.value || r.kind.value === "closed" || r.kind.value === "none") return [];
  const quotes = [r.required_for_production.evidence.quote, r.kind.evidence.quote];
  if (!quotes.some((q) => q) || !quotes.every((q) => !q || listingOnlyQuote(q))) return [];
  r.applies_to = "listing";
  return [UNKNOWN_TEXT["review.unlisted"]!];
}

/**
 * Final grading gate, after the support check and the verifier (either can downgrade the gate's evidence).
 * Graded only when required_for_production and kind are both sourced (cited, supported, re-verified) and setup was
 * extracted; or when grade E is backed (closed, from a fetched page). Otherwise: not graded, with what's unknown.
 */
export function gradeGate(g: Guide, setupOk: boolean): { notGraded: string | null; unknowns: Unknown[] } {
  const r = g.review;
  if (r.kind.value === "closed" && !/NOT BACKED/.test(r.kind.evidence.note ?? "")) return { notGraded: null, unknowns: [] };
  const unknowns: Unknown[] = [];
  if (r.required_for_production.evidence.kind !== "sourced") unknowns.push(UNKNOWN_TEXT["review.required_for_production"]!);
  if (r.kind.evidence.kind !== "sourced") unknowns.push(UNKNOWN_TEXT["review.kind"]!);
  if (unknowns.length) return { notGraded: NOT_GRADED_REVIEW, unknowns: setupOk ? unknowns : [...unknowns, UNKNOWN_TEXT.stages!] };
  if (!setupOk) return { notGraded: NOT_GRADED_SETUP, unknowns: [UNKNOWN_TEXT.stages!] };
  return { notGraded: null, unknowns: [] };
}

/** Email to the provider asking exactly the unknown questions (code-written; the model doesn't draft it). */
export function unknownsEmail(app: string, unknowns: Unknown[]): string {
  return [
    `Subject: OAuth app requirements for ${app}`,
    "",
    `Hello ${app} developer support,`,
    "",
    `We're building an integration that connects to ${app} through OAuth on behalf of our users, and we couldn't find the answer to these in your public documentation:`,
    "",
    ...unknowns.map((u, i) => `${i + 1}. ${u.question}`),
    "",
    "A link to the page that documents this would be ideal.",
    "",
    "Thank you,",
  ].join("\n");
}

export type Built = {
  draft: Draft;
  /** null when the grade can be computed; otherwise why not (the UI shows it instead of a grade). */
  notGraded: string | null;
  /** List items dropped because no fetched page backs them. */
  dropped: { list: string; value: string; reason: string }[];
};

/**
 * Build one Draft from the section outputs.
 * - Evidence: sourced needs resolvable cite_ids; code sets source_url and builds the quote from the cited sentences.
 *   Unknown ids, or sourced without ids, become uncertain. Uncertain claims with valid cites keep the page as source_url.
 * - Lists (scopes, gotchas, requirements, blockers): an item with no source_url fetched in this run is dropped. An
 *   empty list gets one uncertain placeholder ("No sourced information found for this section").
 * - A failed section keeps its place with placeholders whose evidence is "extraction failed: <reason>".
 * - Placeholders never reach the grader: unknown review gate or failed setup -> not graded.
 */
export function buildDraft(out: Partial<SectionOut>, failed: FailedSection[], cite: CiteResolver): Built {
  const why = (s: SectionName) => failed.find((f) => f.section === s)?.reason ?? "section missing";
  const failedEv = (s: SectionName): EvIn => ({ kind: "uncertain", source_url: null, quote: null, note: `extraction failed: ${why(s)}` });
  const fail = <T,>(value: T, s: SectionName) => ({ value, evidence: failedEv(s) });
  const toEv = (f: FlatEv, prefix?: string): EvIn => {
    const r = f.cite_ids.length ? cite(f.cite_ids) : null;
    const note = (extra?: string) => [prefix, extra, f.note].filter(Boolean).join(": ") || null;
    if (r && !r.ok) return { kind: "uncertain", source_url: null, quote: null, note: note(`rejected citation (${r.reason})`) };
    if (!r) return { kind: "uncertain", source_url: null, quote: null, note: note(f.evidence_kind === "sourced" ? "sourced without cite_ids" : undefined) };
    if (prefix || f.evidence_kind === "uncertain") return { kind: "uncertain", source_url: r.url, quote: null, note: note() };
    return { kind: "sourced", source_url: r.url, quote: r.quote, note: f.note };
  };
  /** A null ("unknown") value becomes a stated default with uncertain evidence: never a sourced claim. */
  const known = <T,>(f: { value: T | null } & FlatEv, fallback: T) =>
    f.value === null ? { value: fallback, evidence: toEv(f, "unknown") } : { value: f.value, evidence: toEv(f) };
  const stageFrom = (st: z.infer<typeof FlatReviewStage> & { steps?: z.infer<typeof FlatStep>[] }, phase: "first_connection" | "production"): Draft["stages"][number] => ({
    key: st.key, title: st.title, short_name: null, who: st.who, phase, optional: st.optional, only_for_tiers: [], supersedes: [],
    active_hours: { value: st.hours_lo !== null && st.hours_hi !== null ? { lo: st.hours_lo, hi: st.hours_hi } : null, evidence: { kind: "uncertain", source_url: null, quote: null, note: "estimate" } },
    wait_days: { value: st.wait.days_hi !== null ? { lo: st.wait.days_lo, hi: st.wait.days_hi, max_only: st.wait.max_only } : null, evidence: toEv(st.wait) },
    steps: (st.steps ?? []).map((x) => ({ text: x.text, url: x.url, evidence: toEv(x) })),
  });

  const dropped: Built["dropped"] = [];
  /** Keep list items whose evidence points at a page fetched in this run (every resolvable cite does). */
  const backed = <T extends { evidence: EvIn }>(list: string, items: T[], label: (t: T) => string): T[] =>
    items.filter((it) => {
      if (it.evidence.source_url) return true;
      dropped.push({ list, value: label(it), reason: it.evidence.note ?? "no fetched source" });
      return false;
    });
  const placeholder = (s: SectionName, has: boolean): EvIn =>
    has ? { kind: "uncertain", source_url: null, quote: null, note: NO_SOURCED_INFO } : failedEv(s);

  const { setup, scopes, review_gate: rawGate, review_details: det, limits } = out;
  // Review gate counts only when cited from a fetched page: uncertain or uncited answers are treated as unknown (null).
  const cited = <T,>(f: { value: T | null } & FlatEv): { value: T | null } & FlatEv => {
    if (f.value === null) return f;
    if (f.evidence_kind === "sourced" && f.cite_ids.length && cite(f.cite_ids).ok) return f;
    return { ...f, value: null, note: `not cited from a fetched page (model said ${String(f.value)})${f.note ? `; ${f.note}` : ""}` };
  };
  const gate = rawGate && { required_for_production: cited(rawGate.required_for_production), kind: cited(rawGate.kind) };
  let notGraded: string | null = null;
  if (!gate || gate.required_for_production.value === null || gate.kind.value === null) notGraded = NOT_GRADED_REVIEW;
  else if (!setup) notGraded = NOT_GRADED_SETUP;

  let scopeList = backed("scopes", (scopes?.scopes ?? []).map((x) => ({ name: x.name, purpose: x.purpose, tier: x.tier, triggers_review: known({ ...x, value: x.triggers_review }, false) as Draft["scopes"][number]["triggers_review"], evidence: toEv(x) })), (x) => x.name)
    .map(({ evidence: _e, ...rest }) => rest);
  if (!scopeList.length) scopeList = [{ name: "(none sourced)", purpose: scopes ? NO_SOURCED_INFO : `extraction failed: ${why("scopes")}`, tier: "basic", triggers_review: { value: false, evidence: placeholder("scopes", !!scopes) } }];
  const claimList = (list: string, items: { value: string; evidence: EvIn }[]) => {
    const kept = backed(list, items, (x) => x.value);
    return kept.length ? kept : [{ value: limits ? NO_SOURCED_INFO : `extraction failed: ${why("limits")}`, evidence: placeholder("limits", !!limits) }];
  };
  const blockers = backed("blockers", (limits?.blockers ?? []).map((b) => ({ symptom: b.symptom, cause: b.cause, fix: b.fix, evidence: toEv(b) })), (b) => b.symptom);

  const draft: Draft = {
    public_third_party_oauth: setup ? known(setup.public_third_party_oauth, true) : fail(true, "setup"),
    stages: [
      ...(setup?.stages ?? []).map((st) => stageFrom(st, "first_connection")),
      ...(det?.stages ?? []).map((st) => stageFrom(st, "production")),
    ],
    you_do: setup?.you_do ?? [],
    scopes: scopeList,
    review: {
      required_for_production: gate ? known(gate.required_for_production, false) : fail(false, "review_gate"),
      kind: gate ? known(gate.kind, "none") : fail("none", "review_gate"),
      security_assessment: det ? known(det.security_assessment, false) : fail(false, "review_details"),
      paid_tier_required: det ? known(det.paid_tier_required, false) : fail(false, "review_details"),
      test_mode_user_cap: det
        ? { value: det.test_mode_user_cap.value, evidence: toEv(det.test_mode_user_cap, det.test_mode_user_cap.value === null ? "unknown" : undefined) }
        : fail(null, "review_details"),
    },
    provider_email_draft: det?.provider_email_draft ?? null,
    requirements: claimList("requirements", (limits?.requirements ?? []).map((r) => ({ value: r.value, evidence: toEv(r) }))),
    gotchas: claimList("gotchas", (limits?.gotchas ?? []).map((r) => ({ value: r.value, evidence: toEv(r) }))),
    blockers: blockers.length ? blockers : [{ symptom: limits ? NO_SOURCED_INFO : `extraction failed: ${why("limits")}`, cause: "", fix: "", evidence: placeholder("limits", !!limits) }],
  };
  return { draft, notGraded, dropped };
}

// ---------------------------------------------------------------- helpers

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "app";

const validUrl = (s: string | null | undefined): string | undefined => {
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
};

const urlKey = (u: string) => {
  try {
    const x = new URL(u);
    x.hash = "";
    return (x.origin + x.pathname.replace(/\/$/, "") + x.search).toLowerCase();
  } catch {
    return u.toLowerCase();
  }
};

export type Downgrade = { path: string; reason: string };

export class EvidenceMapper {
  readonly downgrades: Downgrade[] = [];
  private byUrl = new Map<string, Page>();
  constructor(pages: Iterable<Page>) {
    for (const p of pages) {
      this.byUrl.set(urlKey(p.url), p);
      this.byUrl.set(urlKey(p.finalUrl), p);
    }
  }

  /** True if this URL was fetched in the run and loaded (HTTP < 400). */
  fetchedOk(url: string | undefined): boolean {
    const page = url ? this.byUrl.get(urlKey(url)) : undefined;
    return !!page && page.status < 400;
  }

  ev(e: z.infer<typeof Ev>, path: string): Evidence {
    const url = validUrl(e.source_url);
    const note = e.note?.trim() || undefined;
    if (e.kind === "sourced") {
      const quote = e.quote?.trim();
      const page = url ? this.byUrl.get(urlKey(url)) : undefined;
      let reason: string | null = null;
      if (!url) reason = "no valid source_url";
      else if (!quote) reason = "no quote";
      else if (!page) reason = "source not fetched in this run";
      else if (page.status >= 400) reason = `source returned HTTP ${page.status}`;
      if (!reason) return { kind: "sourced", source_url: url, quote, fetched_at: page!.fetched_at, ...(note ? { note } : {}) };
      this.downgrades.push({ path, reason });
      return { kind: "uncertain", ...(url ? { source_url: url } : {}), ...(quote ? { quote } : {}), note: `downgraded: ${reason}${note ? `; ${note}` : ""}` };
    }
    return { kind: "uncertain", ...(url ? { source_url: url } : {}), note: note ?? "not stated in the pages the agent fetched" };
  }
}

function range(v: { lo: number; hi: number } | null): Range | null {
  if (!v || !Number.isFinite(v.lo) || !Number.isFinite(v.hi) || v.lo < 0 || v.hi < 0) return null;
  return v.lo <= v.hi ? [v.lo, v.hi] : [v.hi, v.lo];
}

function wait(v: { lo: number | null; hi: number; max_only: boolean } | null): Wait | null {
  if (!v || !Number.isFinite(v.hi) || v.hi < 0) return null;
  if (v.max_only || v.lo === null || !Number.isFinite(v.lo) || v.lo < 0) return { up_to: v.hi };
  return v.lo <= v.hi ? [v.lo, v.hi] : [v.hi, v.lo];
}

const ESTIMATE_NOTE = "Agent's estimate of hands-on effort; providers don't state effort.";

// ---------------------------------------------------------------- probes -> tested evidence

export function probeChecks(probes: ProbeResult[], consoleCheck: ConsoleCheck | null): { agent_checks: Guide["agent_checks"]; gotchas: Guide["gotchas"] } {
  const agent_checks: Guide["agent_checks"] = [];
  const gotchas: Guide["gotchas"] = [];
  for (const p of probes) {
    if (p.metadata) {
      const m = p.metadata;
      const pkce = m.code_challenge_methods_supported?.join(", ");
      agent_checks.push({
        check: `OAuth/OIDC discovery document for ${p.target}`,
        result: `authorization_endpoint ${m.authorization_endpoint}${m.token_endpoint ? `; token_endpoint ${m.token_endpoint}` : ""}${pkce ? `; PKCE methods: ${pkce}` : "; no PKCE methods advertised"}${m.scopes_supported?.length ? `; ${m.scopes_supported.length} scopes advertised` : ""}`,
        evidence: { kind: "tested", source_url: m.source_url, fetched_at: p.fetched_at, verified: true },
      });
      if (m.code_challenge_methods_supported?.includes("S256"))
        gotchas.push({ value: "PKCE with S256 is supported (advertised in the discovery document).", evidence: { kind: "tested", source_url: m.source_url, fetched_at: p.fetched_at, verified: true } });
    } else if (p.discovery.length > 0) {
      agent_checks.push({
        check: `OAuth/OIDC discovery document for ${p.target}`,
        result: `not found: ${p.discovery.map((d) => `${d.url} -> ${d.status ?? d.error}`).join("; ")}`,
        evidence: { kind: "tested", source_url: p.discovery[0]!.url, fetched_at: p.fetched_at, verified: true },
      });
    }
    if (p.authorize) {
      agent_checks.push({
        check: "Authorize endpoint with a dummy client_id (oauth-runway-probe)",
        result: p.authorize.error ? `request failed: ${p.authorize.error}` : `HTTP ${p.authorize.status}; final URL ${p.authorize.final_url}; page says: "${p.authorize.error_text || "(empty)"}"`,
        evidence: { kind: "tested", source_url: p.authorize.url, fetched_at: p.fetched_at, verified: true },
      });
    }
  }
  if (consoleCheck) {
    agent_checks.push({
      check: `Developer console loads: ${consoleCheck.url}`,
      result: consoleCheck.error
        ? `failed: ${consoleCheck.error}`
        : `HTTP ${consoleCheck.status}; sign-in required: ${consoleCheck.sign_in_required ? "yes" : "no"}; asks for business details: ${consoleCheck.business_details ? "yes" : "no"}${consoleCheck.signals.length ? ` (${consoleCheck.signals.join("; ")})` : ""}`,
      evidence: { kind: "tested", source_url: consoleCheck.url, fetched_at: consoleCheck.fetched_at, verified: true },
    });
  }
  return { agent_checks, gotchas };
}

// ---------------------------------------------------------------- draft -> guide

export type MapContext = {
  slug: string;
  resolution: Resolution;
  composio: Guide["composio"];
  pages: Iterable<Page>;
  probes: ProbeResult[];
  consoleCheck: ConsoleCheck | null;
  generated: Guide["generated"];
};

export function draftToGuide(d: Draft, ctx: MapContext): { guide: Guide; downgrades: Downgrade[]; unbackedClosed: boolean } {
  const m = new EvidenceMapper(ctx.pages);

  // Stage ids: unique slugs; supersedes keys mapped to ids.
  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const s of d.stages) {
    let id = slugify(s.key || s.title);
    for (let i = 2; used.has(id); i++) id = `${slugify(s.key || s.title)}-${i}`;
    used.add(id);
    ids.set(s.key, id);
  }
  const stages: Stage[] = d.stages.map((s, i) => {
    const id = ids.get(s.key)!;
    const hoursEv = m.ev(s.active_hours.evidence, `stages[${id}].active_hours`);
    const hours = range(s.active_hours.value);
    const sup = s.supersedes.map((k) => ids.get(k)).filter((x): x is string => !!x && x !== id);
    return {
      id,
      title: s.title,
      ...(s.short_name ? { short_name: s.short_name } : {}),
      who: s.who,
      phase: s.phase,
      ...(s.optional ? { optional: true } : {}),
      ...(s.only_for_tiers.length ? { only_for_tiers: s.only_for_tiers } : {}),
      ...(sup.length ? { supersedes: { stages: sup, evidence: { kind: "uncertain", note: "overlap not stated by the provider; longer stage counted, not the sum" } as Evidence } } : {}),
      active_hours: {
        value: hours,
        evidence: hoursEv.kind === "sourced" ? hoursEv : hours ? { kind: "uncertain", estimate: true, note: ESTIMATE_NOTE } : { kind: "uncertain", note: "effort not stated" },
      },
      wait_days: { value: wait(s.wait_days.value), evidence: m.ev(s.wait_days.evidence, `stages[${id}].wait_days`) },
      steps: s.steps.map((st, j) => ({ text: st.text, ...(validUrl(st.url) ? { url: validUrl(st.url) } : {}), evidence: m.ev(st.evidence, `stages[${i}].steps[${j}]`) })),
    };
  });
  if (stages.length === 0) {
    stages.push({ id: "register", title: "Register an OAuth app", who: "you", phase: "first_connection",
      active_hours: { value: null, evidence: { kind: "uncertain", note: "not determined" } },
      wait_days: { value: null, evidence: { kind: "uncertain", note: "not determined" } }, steps: [] });
  }

  const c = <T,>(x: { value: T; evidence: z.infer<typeof Ev> }, path: string) => ({ value: x.value, evidence: m.ev(x.evidence, path) });

  // Closed: if the agent found no public third-party OAuth, the review kind is "closed" with that evidence.
  const publicOAuth = c(d.public_third_party_oauth, "public_third_party_oauth");
  let kind = c(d.review.kind, "review.kind");
  // Grade E needs a fetched page behind it (sourced, or uncertain with that page as source_url), never model knowledge alone.
  const closedBacked = publicOAuth.value === false && m.fetchedOk(publicOAuth.evidence.source_url);
  if (publicOAuth.value === false) {
    kind = closedBacked
      ? { value: "closed", evidence: publicOAuth.evidence }
      : { value: "closed", evidence: { kind: "uncertain", note: "NOT BACKED: no fetched page supports \"no public third-party OAuth\"" } };
  }

  const scopes: Scope[] = d.scopes.map((s) => ({ name: s.name, purpose: s.purpose, tier: s.tier, triggers_review: c(s.triggers_review, `scopes[${s.name}]`) }));
  const cap = d.review.test_mode_user_cap.value;
  const probe = probeChecks(ctx.probes, ctx.consoleCheck);

  const guide: Guide = {
    slug: ctx.slug,
    app_name: ctx.resolution.app_name,
    homepage: validUrl(ctx.resolution.homepage) ?? "https://example.com/",
    docs_url: validUrl(ctx.resolution.developer_docs_url) ?? validUrl(ctx.resolution.homepage) ?? "https://example.com/",
    composio: ctx.composio,
    stages,
    requirements: d.requirements.map((r, i) => c(r, `requirements[${i}]`)),
    gotchas: [...d.gotchas.map((r, i) => c(r, `gotchas[${i}]`)), ...probe.gotchas],
    scopes,
    review: {
      required_for_production: c(d.review.required_for_production, "review.required_for_production"),
      kind,
      security_assessment: c(d.review.security_assessment, "review.security_assessment"),
      paid_tier_required: c(d.review.paid_tier_required, "review.paid_tier_required"),
      test_mode_user_cap: { value: cap === null || !Number.isFinite(cap) || cap < 0 ? null : Math.round(cap), evidence: m.ev(d.review.test_mode_user_cap.evidence, "review.test_mode_user_cap") },
    },
    blockers: d.blockers.map((b, i) => ({ symptom: b.symptom, cause: b.cause, fix: b.fix, evidence: m.ev(b.evidence, `blockers[${i}]`) })),
    agent_checks: probe.agent_checks,
    you_do: d.you_do.map((y) => ({ step: y.step, ...(validUrl(y.url) ? { url: validUrl(y.url) } : {}) })),
    ...(d.provider_email_draft ? { provider_email_draft: d.provider_email_draft } : {}),
    generated: ctx.generated,
  };
  return { guide, downgrades: m.downgrades, unbackedClosed: publicOAuth.value === false && !closedBacked };
}
