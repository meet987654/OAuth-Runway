import { findGuide, guideUrl } from "@/lib/guides";
import { toMarkdown } from "@/lib/ui/view";

export const runtime = "nodejs";

/** GET /guides/{slug}.md (rewritten here): the guide as Markdown. */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const found = await findGuide(slug);
  if (!found) return new Response("guide not found\n", { status: 404 });
  return new Response(toMarkdown(found.guide, guideUrl(req, slug)), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
