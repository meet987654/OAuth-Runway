import { findGuide } from "@/lib/guides";
import { toChecklist } from "@/lib/ui/view";

export const runtime = "nodejs";

/** GET /guides/{slug}/checklist.md (rewritten here): a Markdown checklist. */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const found = await findGuide(slug);
  if (!found) return new Response("guide not found\n", { status: 404 });
  return new Response(toChecklist(found.guide), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
