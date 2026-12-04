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

export const ResolveSchema = z.object({
  is_real_app: z.boolean().describe("true only if the query clearly names a real software product or service"),
  reason: z.string(),
  app_name: z.string(),
  homepage: z.string().nullable(),
  developer_docs_url: z.string().nullable(),
  developer_console_url: z.string().nullable().describe("Where developers register OAuth apps, if known"),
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

// ---------------------------------------------------------------- sections (free-tier extraction: 4 small calls)

const D = DraftSchema.shape;
export const SECTIONS = {
  setup: z.object({ public_third_party_oauth: D.public_third_party_oauth, stages: D.stages, you_do: D.you_do }),
  scopes: z.object({ scopes: D.scopes }),
  review: z.object({ review: D.review, stages: D.stages, provider_email_draft: D.provider_email_draft }),
  limits: z.object({ requirements: D.requirements, gotchas: D.gotchas, blockers: D.blockers }),
} as const;
export type SectionName = keyof typeof SECTIONS;
export type SectionOut = { [K in SectionName]: z.infer<(typeof SECTIONS)[K]> };
/** setup and review decide the grade; without them the run fails rather than grade placeholders. */
export const REQUIRED_SECTIONS: SectionName[] = ["setup", "review"];

/** Merge section outputs into one Draft. Missing optional sections contribute nothing (and are listed as failed). */
export function mergeSections(s: { setup: SectionOut["setup"]; review: SectionOut["review"]; scopes?: SectionOut["scopes"]; limits?: SectionOut["limits"] }): Draft {
  return {
    public_third_party_oauth: s.setup.public_third_party_oauth,
    stages: [
      ...s.setup.stages.map((x) => ({ ...x, phase: "first_connection" as const })),
      ...s.review.stages.map((x) => ({ ...x, phase: "production" as const })),
    ],
    you_do: s.setup.you_do,
    scopes: s.scopes?.scopes ?? [],
    review: s.review.review,
    provider_email_draft: s.review.provider_email_draft,
    requirements: s.limits?.requirements ?? [],
    gotchas: s.limits?.gotchas ?? [],
    blockers: s.limits?.blockers ?? [],
  };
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
