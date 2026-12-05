/** Planning for scripts/warm.ts (pure, tested offline): which apps to run, and which already have a done guide. */
import type { Guide } from "../schema";
import { slugify } from "./draft";

export const DEFAULT_APPS = ["Calendly", "HubSpot", "Asana", "Pipedrive", "Zoho CRM", "Netflix"];

export type WarmArgs = { apps: string[]; force: boolean; pauseMs: number; maxWaitMs: number; outDir: string | null };

/** `[App ...] [--only "A,B"] [--force] [--pause 90] [--max-wait 20] [--out dir]`. --only replaces the list. */
export function parseWarmArgs(argv: string[]): WarmArgs {
  const valued = new Set(["--pause", "--max-wait", "--out", "--only"]);
  const val = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
  const skip = new Set(argv.flatMap((a, i) => (valued.has(a) ? [i + 1] : [])));
  const positional = argv.filter((a, i) => !a.startsWith("--") && !skip.has(i));
  const only = val("--only")?.split(",").map((s) => s.trim()).filter(Boolean);
  return {
    apps: only?.length ? only : positional.length ? positional : DEFAULT_APPS,
    force: argv.includes("--force"),
    pauseMs: Number(val("--pause") ?? 90) * 1000,
    maxWaitMs: Number(val("--max-wait") ?? 20) * 60_000,
    outDir: val("--out") ?? null,
  };
}

/** The slug a run for this name will most likely save under (the resolved name can differ; then it just runs). */
export const warmSlug = (app: string) => slugify(app);

/** "Done": a guide exists and isn't partial (no failed sections, budget not exceeded). */
export const isDone = (g: Guide | null | undefined) => !!g && !g.partial && !(g.sections_failed?.length);
