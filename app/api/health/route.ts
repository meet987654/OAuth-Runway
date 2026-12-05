/** Health check for the platform (Railway healthcheck): the app is up and the store answers. No secrets, no details. */
import { getStore } from "@/lib/agent/store";
import { libraryGuides } from "@/lib/guides";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = process.env.DATABASE_URL?.trim().startsWith("postgres") ? "postgres" : "sqlite";
  try {
    const [store, library] = await Promise.all([getStore(), libraryGuides()]);
    await store.listGuides(1);
    return Response.json({ ok: true, db, library: library.length }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false, db, error: "store unreachable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
