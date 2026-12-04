import { z } from "zod";

/**
 * Evidence attached to every claim.
 * - tested:    the agent ran it itself (discovery doc, authorize probe). Needs source_url (what was probed).
 * - sourced:   copied from a page. Needs source_url AND a verbatim quote.
 * - uncertain: no proof. Should carry a note explaining what is unknown.
 * estimate: true marks our own effort estimate (only allowed on uncertain evidence). Confidence ignores these.
 */
export const EvidenceKind = z.enum(["tested", "sourced", "uncertain"]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;

export const Evidence = z
  .object({
    kind: EvidenceKind,
    source_url: z.url().optional(),
    quote: z.string().optional(),
    fetched_at: z.iso.datetime({ offset: true }).optional(),
    verified: z.boolean().optional(),
    note: z.string().optional(),
    estimate: z.boolean().optional(),
    /** The support check found the quote doesn't back the claim: the value never feeds the grade or its reason. */
    unsupported: z.boolean().optional(),
  })
  .superRefine((e, ctx) => {
    if (e.kind === "sourced") {
      if (!e.source_url) ctx.addIssue({ code: "custom", path: ["source_url"], message: "sourced evidence needs source_url" });
      if (!e.quote || e.quote.trim() === "")
        ctx.addIssue({ code: "custom", path: ["quote"], message: "sourced evidence needs a verbatim quote" });
    }
    if (e.estimate && e.kind !== "uncertain") {
      ctx.addIssue({ code: "custom", path: ["estimate"], message: "estimate is only allowed on uncertain evidence" });
    }
    if (e.kind === "tested" && !e.source_url) {
      ctx.addIssue({ code: "custom", path: ["source_url"], message: "tested evidence needs the probed source_url" });
    }
  });
export type Evidence = z.infer<typeof Evidence>;

/** A value plus the proof for it. */
export const claim = <T extends z.ZodType>(value: T) => z.object({ value, evidence: Evidence });
export type Claim<T> = { value: T; evidence: Evidence };

/** [low, high] range. `null` means unknown: we never invent a number. */
export const Range = z
  .tuple([z.number().min(0), z.number().min(0)])
  .refine(([lo, hi]) => lo <= hi, { message: "range low must be <= high" });
export type Range = z.infer<typeof Range>;

/** A wait the provider only bounds from above ("up to N days"). We never invent the minimum. */
export const UpTo = z.object({ up_to: z.number().min(0) }).strict();
export type UpTo = z.infer<typeof UpTo>;
export const Wait = z.union([Range, UpTo]);
export type Wait = z.infer<typeof Wait>;

export const ScopeTier = z.enum(["basic", "sensitive", "restricted", "admin", "partner"]);
export type ScopeTier = z.infer<typeof ScopeTier>;

/**
 * What the provider makes you do before *any* user can connect (independent of scopes).
 * Ordered from easiest to hardest; the grader relies on this order.
 */
export const ReviewKind = z.enum([
  "none", // self-serve, production immediately
  "optional_listing", // a directory/marketplace listing you may skip
  "light_review", // a form or quick check (e.g. publisher info, public-integration details)
  "app_review", // a human review of the app before production, days
  "verification", // brand / business / domain verification, weeks
  "partner_program", // must be accepted into a partner programme
  "closed", // invite-only or no public OAuth for third parties
]);
export type ReviewKind = z.infer<typeof ReviewKind>;

export const Step = z.object({
  text: z.string().min(1),
  url: z.url().optional(),
  evidence: Evidence,
});

export const Stage = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  /** Short label used in wait breakdowns ("preliminary up to 2 + functional up to 10"). Defaults to id. */
  short_name: z.string().min(1).optional(),
  who: z.enum(["agent", "you", "provider"]),
  /** Stages in "first_connection" make up clock 1; every applicable stage makes up clock 2. */
  phase: z.enum(["first_connection", "production"]),
  /** Optional stages (e.g. a marketplace listing) are shown but never counted in the clocks. */
  optional: z.boolean().optional(),
  /** Only counts when at least one selected scope is in one of these tiers (e.g. Google CASA for restricted). */
  only_for_tiers: z.array(ScopeTier).optional(),
  /** When this stage counts, the listed stages don't (e.g. restricted verification covers sensitive). */
  supersedes: z.object({ stages: z.array(z.string().min(1)).min(1), evidence: Evidence }).optional(),
  active_hours: claim(Range.nullable()),
  wait_days: claim(Wait.nullable()),
  steps: z.array(Step),
});
export type Stage = z.infer<typeof Stage>;

export const Scope = z.object({
  name: z.string().min(1),
  purpose: z.string().min(1),
  tier: ScopeTier,
  triggers_review: claim(z.boolean()),
});
export type Scope = z.infer<typeof Scope>;

export const Guide = z
  .object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  app_name: z.string().min(1),
  homepage: z.url(),
  docs_url: z.url(),
  composio: z.object({
    toolkit_slug: z.string().optional(),
    managed_oauth: claim(z.boolean()),
  }),
  stages: z.array(Stage).min(1),
  requirements: z.array(claim(z.string())),
  gotchas: z.array(claim(z.string())),
  scopes: z.array(Scope),
  review: z.object({
    required_for_production: claim(z.boolean()),
    kind: claim(ReviewKind),
    security_assessment: claim(z.boolean()),
    paid_tier_required: claim(z.boolean()),
    test_mode_user_cap: claim(z.number().int().min(0).nullable()),
    /** "listing" when the cited review only covers Marketplace listing (unlisted/private apps unknown). */
    applies_to: z.enum(["production", "listing"]).optional(),
  }),
  blockers: z.array(z.object({ symptom: z.string(), cause: z.string(), fix: z.string(), evidence: Evidence })),
  agent_checks: z.array(z.object({ check: z.string(), result: z.string(), evidence: Evidence })),
  you_do: z.array(z.object({ step: z.string(), url: z.url().optional() })),
  provider_email_draft: z.string().optional(),
  /** Set when the agent ran out of budget and published what it had. */
  partial: z.boolean().optional(),
  /** Sections the model couldn't produce (rate limit, unparseable output); their content is missing, not guessed. */
  sections_failed: z.array(z.object({ section: z.string(), reason: z.string() })).optional(),
  /** Set when the grade can't be computed honestly (e.g. review requirements unknown). The UI shows it instead of a grade. */
  not_graded: z.string().optional(),
  /** With not_graded: each unknown, the question that settles it, and which page type would confirm it. */
  unknowns: z.array(z.object({ field: z.string(), question: z.string(), confirm_with: z.string() })).optional(),
  /** With "review requirements unknown": the grade if review isn't required (min) and if it is (max). */
  grade_range: z.object({ min: z.enum(["A", "B", "C", "D", "E"]), max: z.enum(["A", "B", "C", "D", "E"]), max_kind: ReviewKind, label: z.string() }).optional(),
  generated: z.object({
    by: z.enum(["library", "agent"]),
    model: z.string().optional(),
    at: z.iso.datetime({ offset: true }),
    run_id: z.string().optional(),
  }),
})
  .superRefine((g, ctx) => {
    const ids = new Set(g.stages.map((s) => s.id));
    if (ids.size !== g.stages.length) ctx.addIssue({ code: "custom", path: ["stages"], message: "stage ids must be unique" });
    g.stages.forEach((s, i) =>
      s.supersedes?.stages.forEach((id, j) => {
        if (!ids.has(id) || id === s.id)
          ctx.addIssue({ code: "custom", path: ["stages", i, "supersedes", "stages", j], message: `unknown stage id "${id}"` });
      }),
    );
  });
export type Guide = z.infer<typeof Guide>;
