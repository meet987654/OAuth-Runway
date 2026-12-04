/** Maps the pipeline's SSE step events onto the live run checklist. Pure, so it's tested without a browser. */
import type { StepMsg } from "./sse";

export const CHECKLIST = [
  { id: "resolve", label: "Identify the app" },
  { id: "discover", label: "Find official docs" },
  { id: "probe", label: "Probe the OAuth endpoints" },
  { id: "extract:review_gate", label: "Extract: review gate" },
  { id: "extract:setup", label: "Extract: setup" },
  { id: "extract:review_details", label: "Extract: review details" },
  { id: "extract:scopes", label: "Extract: scopes" },
  { id: "extract:limits", label: "Extract: limits & gotchas" },
  { id: "support", label: "Support check (quote backs claim?)" },
  { id: "verify", label: "Verify quotes on the live pages" },
  { id: "grade", label: "Grade" },
] as const;
export type ItemId = (typeof CHECKLIST)[number]["id"];

export type ItemStatus = "pending" | "running" | "done" | "warn" | "error" | "skip";
export type Item = { id: ItemId; label: string; status: ItemStatus; detail: string; startedAt?: number; endedAt?: number; notes: string[] };

export const initialItems = (): Item[] => CHECKLIST.map((c) => ({ ...c, status: "pending", detail: "", notes: [] }));

const SECTIONS = ["review_gate", "setup", "review_details", "scopes", "limits"] as const;

/** Which checklist item an event belongs to; null for events that don't map (cache, save, extract "merged"). */
export function itemFor(e: StepMsg): ItemId | null {
  if (e.step === "extract") {
    // Section events lead with the section name ("setup: ok", "scopes (model)"); "merged: … 1 scopes" is not one.
    const sec = SECTIONS.find((s) => new RegExp(`^${s}\\b`).test(e.detail));
    return sec ? (`extract:${sec}` as ItemId) : null;
  }
  return (CHECKLIST.find((c) => c.id === e.step)?.id as ItemId | undefined) ?? null;
}

/** Apply one event. Non-fatal errors (one failed search) mark the item "warn" and keep it running. */
export function applyEvent(items: Item[], e: StepMsg, now: number): Item[] {
  if (e.step === "cache" && e.status === "done") return items.map((it) => ({ ...it, status: "done", detail: it.id === "resolve" ? e.detail : "cached", endedAt: now, startedAt: now }));
  const id = itemFor(e);
  if (!id) return items;
  return items.map((it) => {
    if (it.id !== id) return it;
    const startedAt = it.startedAt ?? now;
    switch (e.status) {
      case "start": return { ...it, status: "running", startedAt, detail: e.detail };
      case "info": return { ...it, status: it.status === "pending" ? "running" : it.status, startedAt, detail: e.detail, notes: [...it.notes, e.detail] };
      case "done": return { ...it, status: it.notes.some((n) => n.startsWith("⚠")) ? "warn" : "done", startedAt, endedAt: now, detail: e.detail };
      case "skip": return { ...it, status: "skip", startedAt, endedAt: now, detail: e.detail };
      case "error": {
        // discover/support errors are per-search / per-batch: the step goes on with a warning.
        // Anything else marks the item failed (a later "done", e.g. after a retry, still overrides it).
        if (id === "discover" || id === "support") return { ...it, status: "running", startedAt, notes: [...it.notes, `⚠ ${e.detail}`] };
        return { ...it, status: "error", startedAt, endedAt: now, detail: e.detail, notes: [...it.notes, `⚠ ${e.detail}`] };
      }
    }
  });
}

/**
 * When the final event arrives: anything still running is closed (e.g. a section that failed without a done event).
 * If the run didn't produce a guide, steps that never ran are "skip"; "not_found" marks identification itself failed.
 */
export function closeOut(items: Item[], now: number, outcome: "guide" | "not_found" | "failed" = "guide"): Item[] {
  return items.map((it) => {
    if (outcome === "not_found" && it.id === "resolve") return { ...it, status: "error", endedAt: it.endedAt ?? now };
    if (it.status === "running") return { ...it, status: it.notes.some((n) => n.startsWith("⚠")) ? "warn" : "done", endedAt: now };
    if (it.status === "pending" && outcome !== "guide") return { ...it, status: "skip" };
    return it;
  });
}

export const seconds = (it: Item, now: number) => (it.startedAt === undefined ? null : ((it.endedAt ?? now) - it.startedAt) / 1000);
