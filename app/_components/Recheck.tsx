"use client";
/** "Re-check": re-runs the agent for this app (skipping the cache) and shows which claims changed. */
import { useState } from "react";
import type { Guide } from "@/lib/schema";
import { diffGuides, type DiffRow } from "@/lib/ui/view";
import { streamRun } from "@/lib/ui/sse";

export function Recheck({ guide }: { guide: Guide }) {
  const [state, setState] = useState<{ phase: "idle" | "running" | "done" | "error"; last?: string; diff?: DiffRow[]; slug?: string; version?: number; error?: string }>({ phase: "idle" });

  async function run() {
    setState({ phase: "running", last: "starting…" });
    const final = await streamRun(guide.app_name, { force: true, onStep: (s) => setState((p) => ({ ...p, last: `${s.step}: ${s.detail}` })) }).catch((e: Error) => ({ error: e.message }));
    if (!("slug" in final)) return setState({ phase: "error", error: "busy" in final ? final.message : "error" in final ? final.error : final.message });
    const res = await fetch(`/api/guides/${final.slug}.json?generated=1`);
    if (!res.ok) return setState({ phase: "error", error: `HTTP ${res.status} loading the new guide` });
    const j = (await res.json()) as { guide: Guide; version?: number };
    setState({ phase: "done", diff: diffGuides(guide, j.guide), slug: final.slug, version: j.version });
  }

  return (
    <>
      <button type="button" onClick={run} disabled={state.phase === "running"} className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-60">
        {state.phase === "running" ? "Re-checking…" : "Re-check"}
      </button>
      {state.phase !== "idle" && (
        <div className="fixed inset-x-3 bottom-3 z-40 mx-auto max-h-[60vh] max-w-2xl overflow-auto rounded-xl border border-zinc-200 bg-white p-4 text-sm shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <b>Re-check {guide.app_name}</b>
            {state.phase !== "running" && <button type="button" onClick={() => setState({ phase: "idle" })} className="text-zinc-400 hover:text-zinc-900" aria-label="Close">✕</button>}
          </div>
          {state.phase === "running" && <p className="mt-2 truncate text-xs text-zinc-500">{state.last}</p>}
          {state.phase === "error" && <p className="mt-2 text-red-700">{state.error}</p>}
          {state.phase === "done" && state.version && (
            <a href={`/guides/${state.slug}?v=${state.version}`} className="mt-1 block text-xs text-blue-700 underline">Saved as version {state.version}: open it</a>
          )}
          {state.phase === "done" && (
            state.diff!.length === 0 ? <p className="mt-2 text-zinc-600">No claims changed.</p> : (
              <ul className="mt-2 space-y-2">
                {state.diff!.map((d, i) => (
                  <li key={i} className="border-l-2 pl-2 text-xs" style={{ borderColor: d.change === "added" ? "#059669" : d.change === "removed" ? "#dc2626" : "#d97706" }}>
                    <div className="text-[10px] uppercase tracking-wide text-zinc-400">{d.section} · {d.change}</div>
                    {d.before && <div className="text-zinc-500 line-through decoration-zinc-300">{d.before}</div>}
                    {d.after && <div className="text-zinc-900">{d.after}</div>}
                  </li>
                ))}
              </ul>
            )
          )}
        </div>
      )}
    </>
  );
}
