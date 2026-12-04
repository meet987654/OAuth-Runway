/**
 * Server-only guide lookup: the hand-checked library (data/guides/*.json) first, then generated guides in the store.
 * A library slug always wins, so a live run on "Gmail" never replaces the hand-checked Gmail guide.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { getStore, type SavedGuide } from "./agent/store";
import { Guide } from "./schema";

const DIR = join(process.cwd(), "data", "guides");

export async function libraryGuides(): Promise<Guide[]> {
  const files = (await readdir(DIR)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (f) => Guide.parse(JSON.parse(await readFile(join(DIR, f), "utf8")))));
}

export type Found = { guide: Guide; source: "library" | "generated"; saved_at?: number };

/** generatedOnly: skip the library (re-check compares the hand-checked guide with a fresh agent run under the same slug). */
export async function findGuide(slug: string, opts: { generatedOnly?: boolean } = {}): Promise<Found | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const lib = opts.generatedOnly ? undefined : (await libraryGuides()).find((g) => g.slug === slug);
  if (lib) return { guide: lib, source: "library" };
  const saved = await (await getStore()).getGuide(slug).catch(() => null);
  if (!saved) return null;
  const parsed = Guide.safeParse(saved.guide);
  return parsed.success ? { guide: parsed.data, source: "generated", saved_at: saved.created_at } : null;
}

/** Recent live runs (generated guides), excluding slugs that the library already covers. */
export async function recentGenerated(limit = 8): Promise<SavedGuide[]> {
  const lib = new Set((await libraryGuides()).map((g) => g.slug));
  const rows = await (await getStore()).listGuides(limit + lib.size).catch(() => []);
  return rows.filter((r) => !lib.has(r.slug) && Guide.safeParse(r.guide).success).slice(0, limit);
}

/** Absolute URL of a guide page for exports (share link, Markdown). */
export function guideUrl(req: Request | null, slug: string): string {
  const origin = req ? new URL(req.url).origin : process.env.PUBLIC_URL ?? "http://localhost:3000";
  return `${origin}/guides/${slug}`;
}
