import { describe, expect, it } from "vitest";
import { Evidence, Guide } from "@/lib/schema";
import { guide } from "./fixtures";

describe("Evidence", () => {
  it("rejects a sourced claim without a quote", () => {
    const r = Evidence.safeParse({ kind: "sourced", source_url: "https://example.com" });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path.join("."))).toContain("quote");
  });

  it("rejects a sourced claim with a blank quote", () => {
    expect(Evidence.safeParse({ kind: "sourced", source_url: "https://example.com", quote: "   " }).success).toBe(false);
  });

  it("rejects a sourced claim without a source_url", () => {
    expect(Evidence.safeParse({ kind: "sourced", quote: "hello" }).success).toBe(false);
  });

  it("rejects a tested claim without the probed URL", () => {
    expect(Evidence.safeParse({ kind: "tested" }).success).toBe(false);
  });

  it("accepts uncertain with only a note, and a full sourced claim", () => {
    expect(Evidence.safeParse({ kind: "uncertain", note: "not stated" }).success).toBe(true);
    expect(
      Evidence.safeParse({ kind: "sourced", source_url: "https://x.dev/a", quote: "q", fetched_at: "2026-12-04T10:00:00Z" }).success,
    ).toBe(true);
  });
});

describe("Guide", () => {
  it("accepts the baseline fixture", () => {
    expect(Guide.safeParse(guide()).success).toBe(true);
  });

  it("rejects a guide whose nested sourced claim has no quote", () => {
    const g = guide();
    g.review.kind.evidence = { kind: "sourced", source_url: "https://example.com" };
    const r = Guide.safeParse(g);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["review", "kind", "evidence", "quote"]);
  });

  it("rejects an inverted range and an unknown review kind", () => {
    const g1 = guide();
    g1.stages[0]!.wait_days.value = [5, 1];
    expect(Guide.safeParse(g1).success).toBe(false);
    const g2 = guide({}, { kind: { value: "maybe" as never, evidence: { kind: "uncertain" } } });
    expect(Guide.safeParse(g2).success).toBe(false);
  });

  it("allows null (unknown) ranges", () => {
    const g = guide();
    g.stages[0]!.wait_days.value = null;
    expect(Guide.safeParse(g).success).toBe(true);
  });
});
