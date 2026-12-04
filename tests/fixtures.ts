import type { Evidence, Guide, Range, Scope, Stage, Wait } from "@/lib/schema";

export const src = (quote = "a verbatim quote", verified = true): Evidence => ({
  kind: "sourced",
  source_url: "https://example.com/docs",
  quote,
  fetched_at: "2026-12-04T00:00:00Z",
  verified,
});
export const unc = (note = "not stated by provider"): Evidence => ({ kind: "uncertain", note });
export const c = <T,>(value: T, evidence: Evidence = src()) => ({ value, evidence });

export function stage(p: Partial<Stage> & { id: string; hours?: Range | null; wait?: Wait | null }): Stage {
  const { hours = [0.25, 0.5], wait = [0, 0], ...rest } = p;
  return {
    title: rest.id,
    who: "you",
    phase: "first_connection",
    steps: [],
    active_hours: c(hours),
    wait_days: c(wait),
    ...rest,
  };
}

export const scope = (name: string, tier: Scope["tier"], triggers: boolean, ev: Evidence = src()): Scope => ({
  name,
  purpose: name,
  tier,
  triggers_review: c(triggers, ev),
});

/** A grade-A baseline guide; override what each test needs. */
export function guide(over: Partial<Guide> = {}, review: Partial<Guide["review"]> = {}): Guide {
  return {
    slug: "test-app",
    app_name: "Test App",
    homepage: "https://example.com",
    docs_url: "https://example.com/docs",
    composio: { toolkit_slug: "test", managed_oauth: c(true) },
    stages: [
      stage({ id: "register", hours: [0.1, 0.25] }),
      stage({ id: "configure", hours: [0.25, 0.5] }),
      stage({ id: "test", hours: [0.1, 0.25] }),
    ],
    requirements: [],
    gotchas: [],
    scopes: [],
    review: {
      required_for_production: c(false),
      kind: c("none" as const),
      security_assessment: c(false),
      paid_tier_required: c(false),
      test_mode_user_cap: c(null),
      ...review,
    },
    blockers: [],
    agent_checks: [],
    you_do: [],
    generated: { by: "library", at: "2026-12-04T00:00:00Z" },
    ...over,
  };
}
