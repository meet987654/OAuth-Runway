import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeGrade } from "@/lib/grade";
import { Guide } from "@/lib/schema";

const DIR = join(import.meta.dirname, "..", "data", "guides");
const guides = Object.fromEntries(
  readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => [f.replace(".json", ""), JSON.parse(readFileSync(join(DIR, f), "utf8"))]),
);

describe("library guides", () => {
  it("has the six apps", () => {
    expect(Object.keys(guides).sort()).toEqual(["github", "gmail", "linkedin", "microsoft-outlook", "notion", "slack"]);
  });
  for (const [slug, g] of Object.entries(guides)) {
    it(`${slug} validates against the schema`, () => {
      const r = Guide.safeParse(g);
      expect(r.success, JSON.stringify(r.error?.issues.slice(0, 3))).toBe(true);
    });
  }
  it("Gmail scope picker: basic B, send C, readonly D (from Google's own scope tables)", () => {
    const g = Guide.parse(guides.gmail);
    expect(computeGrade(g, ["openid email profile"]).grade).toBe("B");
    expect(computeGrade(g, ["openid email profile", "gmail.send"]).grade).toBe("C");
    expect(computeGrade(g, ["gmail.readonly"]).grade).toBe("D");
  });
  it("Slack grades D, and the reason states the stated wait (up to 10 weeks), never 'days'", () => {
    const r = computeGrade(Guide.parse(guides.slack));
    expect(r.grade).toBe("D");
    expect(r.reason).toBe("Slack Marketplace functional review: stated wait up to 10 weeks, over 4 weeks.");
    expect(r.time_to_production.approval_wait_label).toBe("up to 12 weeks (preliminary up to 2 + functional up to 10)");
    expect(r.time_to_production.label).toMatch(/^up to 12 weeks \(preliminary up to 2 \+ functional up to 10\) wait \+ at least /);
    for (const d of r.drivers) expect(d.reason).not.toMatch(/days/);
  });

  it("Gmail with gmail.send + gmail.readonly counts 42 days of approval wait, not 56", () => {
    const r = computeGrade(Guide.parse(guides.gmail), ["gmail.send", "gmail.readonly"]);
    expect(r.time_to_production.approval_wait_days).toEqual([42, 42]);
    expect(r.counted_stages).not.toContain("sensitive-verification");
    expect(r.grade).toBe("D");
  });

  it("GitHub grade A is marked unconfirmed (no-review claim is inferred)", () => {
    const r = computeGrade(Guide.parse(guides.github));
    expect(r.grade).toBe("A");
    expect(r.reason).toBe("Self-serve: no review step, production immediately. (unconfirmed)");
  });

  it("every effort estimate is flagged, and only on uncertain active_hours", () => {
    let n = 0;
    for (const g of Object.values(guides) as Guide[])
      for (const s of g.stages) {
        if (s.active_hours.evidence.estimate) { n++; expect(s.active_hours.value).not.toBeNull(); }
        expect(s.wait_days.evidence.estimate).toBeUndefined();
      }
    expect(n).toBe(25);
  });

  it("superseding effort is never smaller: gmail.readonly effort >= gmail.send effort, shown as a floor", () => {
    const g = Guide.parse(guides.gmail);
    const send = computeGrade(g, ["gmail.send"]);
    const read = computeGrade(g, ["gmail.readonly"]);
    expect(read.active_hours[0]).toBeGreaterThanOrEqual(send.active_hours[0]);
    expect(read.active_hours[1]).toBeGreaterThanOrEqual(send.active_hours[1]);
    expect(read.time_to_production.label).toBe("6 weeks wait + at least 3.95 h of work, plus unstated");
  });

  it("Microsoft + Mail.Read (application): reason says each customer's admin has to consent", () => {
    const r = computeGrade(Guide.parse(guides["microsoft-outlook"]), ["User.Read (delegated)", "Mail.Read (application)"]);
    expect(r.grade).toBe("B");
    expect(r.reason).toBe("Scope Mail.Read (application): each customer's admin has to consent.");
  });

  it("Microsoft: an application (admin) permission counts the customer admin-consent stage", () => {
    const g = Guide.parse(guides["microsoft-outlook"]);
    const delegated = computeGrade(g, ["User.Read (delegated)", "Mail.Read (delegated)"]);
    const app = computeGrade(g, ["Mail.Read (application)"]);
    expect(delegated.counted_stages).not.toContain("admin-consent");
    expect(app.counted_stages).toContain("admin-consent");
    expect(app.time_to_production.approval_wait_label).toBe("not stated");
    expect(app.time_to_production.label).toMatch(/plus unstated/);
  });

  it("LinkedIn: open permissions A, Page scopes D (partner)", () => {
    const g = Guide.parse(guides.linkedin);
    expect(computeGrade(g, ["openid profile email", "w_member_social"]).grade).toBe("A");
    expect(computeGrade(g, ["w_organization_social / r_organization_social"]).grade).toBe("D");
  });
});
