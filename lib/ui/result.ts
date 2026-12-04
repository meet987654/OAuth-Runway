/** The final SSE event from POST /api/generate, and what the UI shows for it. */
export type FinalEvent =
  | { slug: string; grade?: string; partial?: boolean; cached?: boolean; not_graded?: string; grade_range?: string }
  | { failed: true; message: string; reason?: string }
  | { error: string; not_found?: boolean };

/** Headline for a finished run. A failed or not-graded run never shows a grade. */
export function resultHeadline(e: FinalEvent): string {
  if ("failed" in e) return "Couldn't build a guide";
  if ("error" in e) return e.not_found ? "Couldn't identify this app" : "Run failed";
  if (e.grade_range) return e.grade_range;
  if (e.not_graded) return e.not_graded;
  return e.grade ? `Grade ${e.grade}${e.partial ? " (partial)" : ""}` : "Guide ready";
}
