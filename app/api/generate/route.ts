import { z } from "zod";
import { getModels } from "@/lib/agent/llm";
import { CACHE_MS, normKey, runAgent } from "@/lib/agent/pipeline";
import { clientIp, RateLimiter } from "@/lib/agent/ratelimit";
import { quotaFor } from "@/lib/agent/quota";
import { getStore } from "@/lib/agent/store";
import { libraryGuides, recentGenerated } from "@/lib/guides";
import { firecrawlScraper, firecrawlSearcher } from "@/lib/agent/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const limiter = new RateLimiter(5, 60 * 60 * 1000);
/** force: re-check (skip the 24 h cache and re-run the agent). */
const Body = z.object({ query: z.string().trim().min(2).max(80), force: z.boolean().optional() });

const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;

/** POST {query} -> text/event-stream of {step, status, detail} events, then a final {slug} (or {error}). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "body must be {query: string (2-80 chars)}" }, { status: 400 });
  const { query, force = false } = parsed.data;
  const store = await getStore();

  // A guide finished in the last 24 h is served instantly and doesn't count against the rate limit.
  const cached = await store.findFresh({ query_key: normKey(query), app_key: normKey(query) }, Date.now() - CACHE_MS);
  if (cached && !cached.guide.partial && !force) {
    return new Response(sse({ step: "cache", status: "done", detail: `cached ${new Date(cached.created_at).toISOString()}` }) + sse({ slug: cached.slug, cached: true }), {
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
    });
  }

  if (!process.env.ANTHROPIC_API_KEY && !process.env.GROQ_API_KEY) return Response.json({ error: "server has no model key (ANTHROPIC_API_KEY or GROQ_API_KEY)" }, { status: 503 });
  const models = await getModels();

  // Free-tier quota: answer "busy" before using the visitor's run allowance; nothing runs, nothing is saved.
  const busy = await quotaFor(store, [models.resolve.model, models.extract.model, ...(models.extractAlt ? [models.extractAlt.model] : [])], process.env.FIRECRAWL_API_KEY, models.provider === "groq")().catch(() => null);
  if (busy) {
    const [lib, gen] = await Promise.all([libraryGuides(), recentGenerated(6)]);
    const guides = [...lib.map((g) => ({ slug: g.slug, app_name: g.app_name })), ...gen.map((g) => ({ slug: g.slug, app_name: g.guide.app_name }))];
    return new Response(sse({ step: "quota", status: "error", detail: busy.reasons.join("; ") }) + sse({ busy: true, message: busy.message, retry_in_s: busy.retry_in_ms === null ? null : Math.ceil(busy.retry_in_ms / 1000), guides }), {
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
    });
  }

  const rl = limiter.take(clientIp(req.headers));
  if (!rl.ok) return Response.json({ error: `rate limit: 5 runs per hour; retry in ${rl.retryAfter}s` }, { status: 429, headers: { "retry-after": String(rl.retryAfter) } });

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (o: unknown) => { try { controller.enqueue(enc.encode(sse(o))); } catch { /* client gone */ } };
      try {
        const out = await runAgent(query, {
          models,
          budget: { ms: models.budgetMs },
          store,
          searcher: firecrawlSearcher(process.env.FIRECRAWL_API_KEY),
          scraper: firecrawlScraper(process.env.FIRECRAWL_API_KEY),
          onEvent: (e) => send({ step: e.step, status: e.status, detail: e.detail, ms: e.ms }),
          useCache: !force,
        });
        if (out.status === "busy") send({ busy: true, message: out.message, retry_in_s: out.retry_in_ms == null ? null : Math.ceil(out.retry_in_ms / 1000), guides: [] });
        else if (out.status === "not_found") send({ error: out.message, not_found: true });
        else if (out.status === "failed") send({ failed: true, message: out.message, reason: out.reason });
        else if (out.slug) send({ slug: out.slug, partial: out.status === "partial", grade: out.grade?.grade, not_graded: out.not_graded, grade_range: out.grade_range?.label });
        else send({ error: out.message ?? "run failed" });
      } catch (e) {
        // Don't leak internals (or anything credential-shaped) to the client.
        console.error("generate failed:", (e as Error).name);
        send({ error: "run failed" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-ratelimit-remaining": String(rl.remaining) } });
}
