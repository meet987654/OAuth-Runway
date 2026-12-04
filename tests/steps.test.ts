import { describe, expect, it } from "vitest";
import { resultHeadline } from "@/lib/ui/result";
import { applyEvent, closeOut, initialItems, itemFor, seconds } from "@/lib/ui/steps";

const ev = (step: string, status: "start" | "done" | "error" | "skip" | "info", detail: string) => ({ step, status, detail });

describe("live run checklist", () => {
  it("maps pipeline events onto the 11 items (extract x5 by section name)", () => {
    expect(initialItems().map((i) => i.id)).toEqual(["resolve", "discover", "probe", "extract:review_gate", "extract:setup", "extract:review_details", "extract:scopes", "extract:limits", "support", "verify", "grade"]);
    expect(itemFor(ev("extract", "start", "review_details (openai/gpt-oss-120b)"))).toBe("extract:review_details");
    expect(itemFor(ev("extract", "info", "scopes: waiting 18 s: …"))).toBe("extract:scopes");
    expect(itemFor(ev("extract", "done", "merged: 1 stages, 1 scopes, 4 gotchas"))).toBeNull();
    expect(itemFor(ev("save", "done", "pipedrive"))).toBeNull();
  });

  it("times each item from start to done", () => {
    let items = applyEvent(initialItems(), ev("resolve", "start", "Pipedrive"), 1_000);
    items = applyEvent(items, ev("resolve", "done", "Pipedrive; official domains: pipedrive.com"), 2_500);
    expect(items[0]).toMatchObject({ status: "done", detail: "Pipedrive; official domains: pipedrive.com" });
    expect(seconds(items[0]!, 9_999)).toBe(1.5);
    expect(seconds(items[1]!, 9_999)).toBeNull();
  });

  it("a failed search warns and keeps discover running; a failed section errors until a retry succeeds", () => {
    let items = applyEvent(initialItems(), ev("discover", "start", "Composio"), 0);
    items = applyEvent(items, ev("discover", "error", 'search "x": search failed: HTTP 429'), 1);
    expect(items[1]!.status).toBe("running");
    items = applyEvent(items, ev("discover", "done", "8 pages"), 2);
    expect(items[1]!.status).toBe("warn");
    items = applyEvent(items, ev("extract", "error", "setup: model output unparseable"), 3);
    expect(items[4]!.status).toBe("error");
    items = applyEvent(items, ev("extract", "done", "setup: ok"), 4);
    expect(items[4]!.status).toBe("warn");
  });

  it("a cached result ticks everything; closeOut closes running items", () => {
    expect(applyEvent(initialItems(), ev("cache", "done", "cached 2026-12-05"), 5).every((i) => i.status === "done")).toBe(true);
    const items = closeOut(applyEvent(initialItems(), ev("verify", "start", "re-fetching"), 0), 10);
    expect(items[9]).toMatchObject({ status: "done", endedAt: 10 });
  });

  it("not identified: identify step fails, the rest are skipped", () => {
    const done = applyEvent(applyEvent(initialItems(), ev("resolve", "start", "Flurbix"), 0), ev("resolve", "done", "couldn't identify this app: …"), 5);
    const items = closeOut(done, 9, "not_found");
    expect(items[0]!.status).toBe("error");
    expect(items.slice(1).every((i) => i.status === "skip")).toBe(true);
    expect(closeOut(done, 9, "guide")[1]!.status).toBe("pending");
  });

  it("headlines for the five result states", () => {
    expect(resultHeadline({ slug: "zoho-crm", grade: "C" })).toBe("Grade C");
    expect(resultHeadline({ slug: "pipedrive", not_graded: "Not graded: review requirements unknown", grade_range: "A–C · review requirement unknown" })).toBe("A–C · review requirement unknown");
    expect(resultHeadline({ slug: "netflix", not_graded: "Not graded: review requirements unknown", partial: true })).toBe("Not graded: review requirements unknown");
    expect(resultHeadline({ slug: "x", grade: "B", partial: true })).toBe("Grade B (partial)");
    expect(resultHeadline({ error: "not a real app", not_found: true })).toBe("Couldn't identify this app");
  });
});
