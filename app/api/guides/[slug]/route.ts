import { findGuide } from "@/lib/guides";
import { computeGrade } from "@/lib/grade";
import { guideState } from "@/lib/ui/view";

export const runtime = "nodejs";

/** GET /api/guides/{slug}.json: the guide for agents, plus the computed result (grade, range or not graded). */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const slug = (await ctx.params).slug.replace(/\.json$/, "");
  // ?generated=1: the latest agent run for this slug, even when the library has a hand-checked guide.
  const sp = new URL(req.url).searchParams;
  const found = await findGuide(slug, { generatedOnly: sp.get("generated") === "1", ...(Number(sp.get("v")) > 0 ? { version: Number(sp.get("v")) } : {}) });
  if (!found) return Response.json({ error: "guide not found" }, { status: 404 });
  const s = guideState(found.guide);
  const result =
    s.kind === "grade" ? { state: "grade", grade: s.grade.grade, reason: s.grade.reason, time_to_first_connection: s.grade.time_to_first_connection.label, time_to_production: s.grade.time_to_production.label, approval_wait: s.grade.time_to_production.approval_wait_label, confidence: s.grade.confidence }
    : s.kind === "range" ? { state: "range", ...s.range, confidence: computeGrade(found.guide).confidence }
    : { state: "not_graded", message: s.message };
  return Response.json({ source: found.source, ...(found.version ? { version: found.version, versions: found.versions?.length } : {}), result, guide: found.guide }, { headers: { "cache-control": "public, max-age=300" } });
}
