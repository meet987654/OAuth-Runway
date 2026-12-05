"use client";
/** "Re-check": re-runs the agent for this app (skipping the cache) and shows which claims changed. */
import { ArrowRight, LoaderCircle, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import type { Guide } from "@/lib/schema";
import { diffGuides, type DiffRow } from "@/lib/ui/view";
import { streamRun } from "@/lib/ui/sse";
import { Button, ICON } from "./ui";

const CHANGE = { added: "border-green", removed: "border-red", changed: "border-amber" } as const;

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
      <Button variant="primary" onClick={run} disabled={state.phase === "running"}>
        {state.phase === "running" ? <LoaderCircle {...ICON} className="animate-spin" /> : <RefreshCw {...ICON} />}
        {state.phase === "running" ? "Re-checking…" : "Re-check"}
      </Button>
      {state.phase !== "idle" && (
        <div role="dialog" aria-label={`Re-check ${guide.app_name}`} className="fixed inset-x-3 bottom-3 z-40 mx-auto max-h-[60vh] max-w-[560px] overflow-auto rounded-[12px] border border-hairline bg-card p-4 text-body shadow-pop">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-h3 font-semibold text-label">Re-check {guide.app_name}</h2>
            {state.phase !== "running" && (
              <button type="button" onClick={() => setState({ phase: "idle" })} aria-label="Close" className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-label-2 transition duration-150 ease-out hover:bg-fill hover:text-label">
                <X {...ICON} />
              </button>
            )}
          </div>
          {state.phase === "running" && <p className="mt-2 truncate font-mono text-caption text-label-2">{state.last}</p>}
          {state.phase === "error" && <p className="mt-2 text-red [overflow-wrap:anywhere]">{state.error}</p>}
          {state.phase === "done" && state.version && (
            <a href={`/guides/${state.slug}?v=${state.version}`} className="mt-1 inline-flex items-center gap-1 text-link hover:underline">
              Saved as version {state.version}: open it <ArrowRight {...ICON} />
            </a>
          )}
          {state.phase === "done" && (
            state.diff!.length === 0 ? <p className="mt-2 text-label-2">No claims changed.</p> : (
              <ul className="mt-3 space-y-2.5">
                {state.diff!.map((d, i) => (
                  <li key={i} className={`border-l-2 pl-2.5 ${CHANGE[d.change]}`}>
                    <div className="text-caption text-label-2">{d.section} · {d.change}</div>
                    {d.before && <div className="text-label-2 line-through">{d.before}</div>}
                    {d.after && <div className="text-label">{d.after}</div>}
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
