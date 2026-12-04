import { describe, expect, it } from "vitest";
import { computeGrade, formatDays, formatHours, formatWait } from "@/lib/grade";
import { Guide } from "@/lib/schema";
import { c, guide, scope, stage, unc } from "./fixtures";

/** A Google-shaped guide: grade depends on which Gmail scopes the agent needs. */
function gmailLike() {
  return guide({
    stages: [
      stage({ id: "register", hours: [0.25, 0.5] }),
      stage({ id: "consent-screen", hours: [0.5, 1] }),
      stage({ id: "test", hours: [0.1, 0.25] }),
      stage({ id: "verification", phase: "production", who: "provider", hours: [2, 4], wait: [3, 10], only_for_tiers: ["sensitive", "restricted"] }),
      stage({ id: "casa", phase: "production", who: "provider", hours: [8, 20], wait: [14, 56], only_for_tiers: ["restricted"] }),
    ],
    scopes: [
      scope("openid email", "basic", false),
      scope("gmail.send", "sensitive", true),
      scope("gmail.readonly", "restricted", true),
    ],
  }, { test_mode_user_cap: c(100) });
}

describe("computeGrade", () => {
  it("A: self-serve, no review, production immediately", () => {
    const r = computeGrade(guide());
    expect(r.grade).toBe("A");
    expect(r.reason).toBe("Self-serve: no review step, production immediately.");
    expect(r.time_to_production.approval_wait_days).toEqual([0, 0]);
  });

  it("B: review kind exists but is optional for production", () => {
    const r = computeGrade(guide({}, { kind: c("optional_listing" as const), required_for_production: c(false) }));
    expect(r.grade).toBe("B");
    expect(r.reason).toMatch(/optional/);
  });

  it("B: light review required", () => {
    expect(computeGrade(guide({}, { kind: c("light_review" as const), required_for_production: c(true) })).grade).toBe("B");
  });

  it("C: app review required before production", () => {
    expect(computeGrade(guide({}, { kind: c("app_review" as const), required_for_production: c(true) })).grade).toBe("C");
  });

  it("D: verification required", () => {
    expect(computeGrade(guide({}, { kind: c("verification" as const), required_for_production: c(true) })).grade).toBe("D");
  });

  it("D: security assessment or paid tier, even with no review kind", () => {
    expect(computeGrade(guide({}, { security_assessment: c(true) })).grade).toBe("D");
    expect(computeGrade(guide({}, { paid_tier_required: c(true) })).grade).toBe("D");
  });

  it("E: closed beats everything, even when 'not required'", () => {
    const r = computeGrade(guide({}, { kind: c("closed" as const), required_for_production: c(false), paid_tier_required: c(true) }));
    expect(r.grade).toBe("E");
  });

  it("scope picker: Gmail send-only is C, read-only is D, basic-only is A", () => {
    const g = gmailLike();
    expect(computeGrade(g, ["openid email"]).grade).toBe("A");
    expect(computeGrade(g, ["openid email", "gmail.send"]).grade).toBe("C");
    const ro = computeGrade(g, ["gmail.readonly"]);
    expect(ro.grade).toBe("D");
    expect(ro.reason).toMatch(/gmail\.readonly/);
  });

  it("scope picker: undefined selection counts every scope; unknown names are ignored", () => {
    const g = gmailLike();
    expect(computeGrade(g).grade).toBe("D");
    expect(computeGrade(g, ["not-a-scope"]).grade).toBe("A");
  });

  it("scope picker changes the clocks: only stages for selected tiers are counted", () => {
    const g = gmailLike();
    const basic = computeGrade(g, ["openid email"]);
    const send = computeGrade(g, ["gmail.send"]);
    const read = computeGrade(g, ["gmail.readonly"]);
    // First connection never includes production stages.
    expect(basic.time_to_first_connection).toEqual(send.time_to_first_connection);
    expect(basic.time_to_first_connection.wait_days).toEqual([0, 0]);
    expect(basic.time_to_production.approval_wait_days).toEqual([0, 0]);
    expect(send.time_to_production.approval_wait_days).toEqual([3, 10]);
    expect(read.time_to_production.approval_wait_days).toEqual([17, 66]);
    expect(read.active_hours).toEqual([10.85, 25.75]);
  });

  it("admin scope without provider review is B (tenant admin consent)", () => {
    const g = guide({ scopes: [scope("Mail.Read (application)", "admin", false)] });
    expect(computeGrade(g).grade).toBe("B");
  });

  it("partner-tier scope is D regardless of triggers_review", () => {
    const g = guide({ scopes: [scope("r_member_social", "partner", false)] });
    expect(computeGrade(g).grade).toBe("D");
  });

  it("optional stages are never counted in the clocks", () => {
    const g = guide({
      stages: [stage({ id: "register", hours: [1, 1] }), stage({ id: "marketplace", phase: "production", optional: true, hours: [5, 5], wait: [7, 30] })],
    });
    const r = computeGrade(g);
    expect(r.active_hours).toEqual([1, 1]);
    expect(r.time_to_production.approval_wait_days).toEqual([0, 0]);
  });

  it("unknown (null) wait is flagged, never filled with a guess", () => {
    const g = guide({
      stages: [stage({ id: "register" }), stage({ id: "review", phase: "production", wait: null })],
    }, { kind: c("app_review" as const), required_for_production: c(true) });
    const r = computeGrade(g);
    expect(r.time_to_production.approval_wait_unknown).toBe(true);
    expect(r.time_to_production.unknown).toBe(true);
    expect(r.time_to_production.label).toMatch(/unstated/);
    expect(r.reason).toMatch(/wait not stated/);
    expect(r.time_to_first_connection.unknown).toBe(false);
  });

  it("marks the reason unconfirmed when the deciding claim is uncertain", () => {
    const r = computeGrade(guide({}, { kind: { value: "app_review", evidence: unc() }, required_for_production: c(true) }));
    expect(r.grade).toBe("C");
    expect(r.reason).toMatch(/\(unconfirmed\)$/);
  });

  it("confidence = share of evidence that is tested/sourced AND verified", () => {
    const g = guide({}, { kind: { value: "none", evidence: unc() }, paid_tier_required: c(false, { kind: "sourced", source_url: "https://x.dev", quote: "q", verified: false }) });
    const r = computeGrade(g);
    // 3 stages x 2 claims + managed_oauth + 5 review claims = 12; 2 not proven
    expect(r.confidence.total).toBe(12);
    expect(r.confidence.proven).toBe(10);
    expect(r.confidence.score).toBe(0.83);
    expect(r.confidence.label).toBe("high");
  });

  it("is deterministic and the fixture is a valid Guide", () => {
    const g = gmailLike();
    expect(() => Guide.parse(g)).not.toThrow();
    expect(computeGrade(g, ["gmail.send"])).toEqual(computeGrade(g, ["gmail.send"]));
  });
});

describe("long waits, up-to waits, supersedes", () => {
  const review = { kind: c("app_review" as const), required_for_production: c(true) };

  it("a required stage with a stated max wait over 28 days grades at least D; reason quotes the stated wait", () => {
    const g = guide({ stages: [stage({ id: "register" }), stage({ id: "review", title: "Functional review", phase: "production", wait: { up_to: 70 } })] }, review);
    const r = computeGrade(g);
    expect(r.grade).toBe("D");
    expect(r.reason).toBe("Functional review: stated wait up to 10 weeks, over 4 weeks.");
  });

  it("never says 'days' for a 10-week wait, in any driver or label", () => {
    const g = guide({ stages: [stage({ id: "register" }), stage({ id: "review", phase: "production", wait: { up_to: 70 } })] }, review);
    const r = computeGrade(g);
    for (const text of [r.reason, ...r.drivers.map((d) => d.reason), r.time_to_production.label, r.time_to_production.approval_wait_label])
      expect(text).not.toMatch(/days/);
    expect(r.drivers.find((d) => d.level === 2)?.reason).toBe("App review required before production; stated wait up to 10 weeks.");
  });

  it("exactly 28 days does not trigger the long-wait rule", () => {
    const g = guide({ stages: [stage({ id: "register" }), stage({ id: "review", phase: "production", wait: [20, 28] })] }, review);
    expect(computeGrade(g).grade).toBe("C");
  });

  it("optional and scope-excluded stages never trigger the long-wait rule", () => {
    const g = guide({ stages: [stage({ id: "register" }), stage({ id: "listing", phase: "production", optional: true, wait: { up_to: 70 } })] });
    expect(computeGrade(g).grade).toBe("A");
  });

  it("an up-to wait has no invented minimum and is labelled 'up to'", () => {
    const g = guide({ stages: [stage({ id: "register" }), stage({ id: "a", phase: "production", wait: { up_to: 14 } }), stage({ id: "b", phase: "production", wait: { up_to: 70 } })] }, review);
    const r = computeGrade(g);
    expect(r.time_to_production.approval_wait_days).toEqual([0, 84]);
    expect(r.time_to_production.approval_wait_max_only).toBe(true);
    expect(r.time_to_production.approval_wait_label).toBe("up to 12 weeks (a up to 2 + b up to 10)");
  });

  it("supersedes: when both stages count, only the superseding one is summed", () => {
    const g = guide({
      stages: [
        stage({ id: "register" }),
        stage({ id: "sens", phase: "production", wait: [14, 14], only_for_tiers: ["sensitive"] }),
        stage({ id: "restr", phase: "production", wait: [42, 42], only_for_tiers: ["restricted"], supersedes: { stages: ["sens"], evidence: unc() } }),
      ],
      scopes: [scope("send", "sensitive", true), scope("read", "restricted", true)],
    });
    expect(computeGrade(g, ["send", "read"]).time_to_production.approval_wait_days).toEqual([42, 42]);
    expect(computeGrade(g, ["send", "read"]).counted_stages).toEqual(["register", "restr"]);
    expect(computeGrade(g, ["send"]).time_to_production.approval_wait_days).toEqual([14, 14]);
  });

  it("effort floor: a superseding stage with null or lower effort shows the replaced stage's effort", () => {
    const mk = (own: [number, number] | null) =>
      guide({
        stages: [
          stage({ id: "register", hours: [1, 1] }),
          stage({ id: "sens", phase: "production", hours: [3, 8], only_for_tiers: ["sensitive"] }),
          stage({ id: "restr", phase: "production", hours: own, only_for_tiers: ["restricted"], supersedes: { stages: ["sens"], evidence: unc() } }),
        ],
        scopes: [scope("read", "restricted", true)],
      });
    const nul = computeGrade(mk(null));
    expect(nul.active_hours).toEqual([4, 9]);
    expect(nul.time_to_production.label).toBe("at least 4 h, plus unstated");
    expect(computeGrade(mk([1, 2])).active_hours).toEqual([4, 9]); // lower own effort is raised to the floor
    expect(computeGrade(mk([5, 20])).active_hours).toEqual([6, 21]); // higher own effort stands
  });

  it("tie-break: a driver tied to a required step beats an optional one at the same level", () => {
    const g = guide({ scopes: [scope("Mail.Read (application)", "admin", false)] }, { kind: c("light_review" as const), required_for_production: c(false) });
    expect(computeGrade(g).reason).toBe("Scope Mail.Read (application): each customer's admin has to consent.");
  });

  it("no breakdown for a single up-to part or a fully stated range", () => {
    const one = guide({ stages: [stage({ id: "register" }), stage({ id: "b", phase: "production", wait: { up_to: 70 } })] });
    expect(computeGrade(one).time_to_production.approval_wait_label).toBe("up to 10 weeks");
    const ranges = guide({ stages: [stage({ id: "register" }), stage({ id: "a", phase: "production", wait: [2, 5] }), stage({ id: "b", phase: "production", wait: [14, 14] })] });
    expect(computeGrade(ranges).time_to_production.approval_wait_label).toBe("2–3 weeks");
  });

  it("no-driver grade A is marked unconfirmed when the no-review claim is inferred", () => {
    const r = computeGrade(guide({}, { required_for_production: { value: false, evidence: unc("inferred") } }));
    expect(r.grade).toBe("A");
    expect(r.reason).toMatch(/\(unconfirmed\)$/);
  });

  it("confidence ignores effort estimates and reports them separately", () => {
    const g = guide();
    g.stages[0]!.active_hours.evidence = { kind: "uncertain", estimate: true, note: "ours" };
    g.stages[1]!.active_hours.evidence = { kind: "uncertain", estimate: true, note: "ours" };
    const r = computeGrade(g);
    expect(r.confidence.total).toBe(10);
    expect(r.confidence.proven).toBe(10);
    expect(r.confidence.estimates).toBe(2);
    expect(r.confidence.note).toBe("10 of 10 claims proven; 2 effort estimates are ours and not counted");
  });
});

describe("formatting", () => {
  it("formats hours and days", () => {
    expect(formatHours([0.25, 0.5])).toBe("15–30 min");
    expect(formatHours([1, 3])).toBe("1–3 h");
    expect(formatDays([0, 0])).toBe("no wait");
    expect(formatDays([3, 10])).toBe("3–10 days");
    expect(formatDays([14, 56])).toBe("2–8 weeks");
    expect(formatWait([0, 70], true)).toBe("up to 10 weeks");
    expect(formatWait([0, 14], true)).toBe("up to 2 weeks");
    expect(formatWait([0, 10], true)).toBe("up to 10 days");
  });
});
