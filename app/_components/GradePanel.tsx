"use client";
/**
 * The interactive island of the guide page: the scope selection is shared by "At a glance" (section 2)
 * and the scope picker (section 4). Grade, range and clocks recompute with the same deterministic
 * computeGrade / gradeRange the server uses. Server-rendered first, so the page reads fine without JS.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { formatHours } from "@/lib/grade";
import type { Guide } from "@/lib/schema";
import { guideState, hasScopeTiers } from "@/lib/ui/view";
import { Chip } from "./Chip";
import { GradeTile, Pill, Stat, TIER_TONE } from "./ui";

type Ctx = { guide: Guide; selected: string[]; toggle: (name: string) => void; setAll: (names: string[]) => void };
const ScopeCtx = createContext<Ctx | null>(null);
const useScopes = () => {
  const c = useContext(ScopeCtx);
  if (!c) throw new Error("ScopeProvider missing");
  return c;
};

export function ScopeProvider({ guide, children }: { guide: Guide; children: ReactNode }) {
  const [selected, setSelected] = useState<string[]>(() => guide.scopes.map((s) => s.name));
  const value = useMemo<Ctx>(
    () => ({
      guide,
      selected,
      toggle: (n) => setSelected((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n])),
      setAll: setSelected,
    }),
    [guide, selected],
  );
  return <ScopeCtx.Provider value={value}>{children}</ScopeCtx.Provider>;
}

const kindText = (k: string) => k.replace(/_/g, " ");

export function AtAGlance() {
  const { guide, selected } = useScopes();
  const picked = hasScopeTiers(guide) ? selected : undefined;
  const s = guideState(guide, picked);
  const scopeNote = picked && guide.scopes.length ? `for ${selected.length ? selected.join(", ") : "no scopes"}` : null;

  if (s.kind === "grade") {
    const g = s.grade;
    return (
      <div>
        <div className="flex items-start gap-4">
          <GradeTile grade={g.grade} />
          <div className="min-w-0">
            <div className="text-xl font-semibold text-zinc-900">Grade {g.grade}</div>
            <p className="mt-0.5 text-sm text-zinc-700">{g.reason}</p>
            {scopeNote && <p className="mt-1 text-xs text-zinc-500">{scopeNote}</p>}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Stat label="First connection" value={g.time_to_first_connection.label} sub="your own test account" />
          <Stat label="Production" value={g.time_to_production.label} sub="any user can connect" />
          <Stat label="Approval wait" value={g.time_to_production.approval_wait_label} sub="provider's clock, not yours" />
          <Stat label="Active effort" value={formatHours(g.active_hours)} sub="hours of your work" />
          <Stat label="Confidence" value={<span className="capitalize">{g.confidence.label}</span>} sub={g.confidence.note} />
        </div>
      </div>
    );
  }
  if (s.kind === "range") {
    const r = s.range;
    return (
      <div className="flex items-start gap-4">
        <GradeTile range={r} />
        <div className="min-w-0">
          <div className="text-xl font-semibold text-zinc-900">
            {r.min === r.max ? r.min : `${r.min}–${r.max}`} <span className="font-normal text-zinc-500">· review requirement unknown</span>
          </div>
          <p className="mt-1 text-sm text-zinc-700">
            No fetched page says whether a review is needed before other users can connect, so this guide isn&apos;t given a single grade.
            <span className="block mt-1">
              <b>{r.min}</b> if no review is required · <b>{r.max}</b> if {kindText(r.max_kind)} is required.
            </span>
          </p>
          {scopeNote && <p className="mt-1 text-xs text-zinc-500">{scopeNote}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-4">
      <GradeTile />
      <div className="min-w-0">
        <div className="text-xl font-semibold text-zinc-900">Not graded</div>
        <p className="mt-1 text-sm text-zinc-700">
          {s.message.replace(/^Not graded: /, "")[0]!.toUpperCase() + s.message.replace(/^Not graded: /, "").slice(1)}. We don&apos;t compute a grade from guesses: below is
          exactly what&apos;s missing and how to find out.
        </p>
      </div>
    </div>
  );
}

export function ScopePicker() {
  const { guide, selected, toggle, setAll } = useScopes();
  const interactive = hasScopeTiers(guide);
  if (!guide.scopes.length) return <p className="text-sm text-zinc-500">No scopes listed.</p>;
  return (
    <div>
      {interactive && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
          <span>Tick what your agent needs; the grade and clocks above update.</span>
          <button type="button" onClick={() => setAll(guide.scopes.map((s) => s.name))} className="rounded border border-zinc-300 px-2 py-0.5 hover:bg-zinc-50">All</button>
          <button type="button" onClick={() => setAll([])} className="rounded border border-zinc-300 px-2 py-0.5 hover:bg-zinc-50">None</button>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-zinc-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-500">
            <tr>
              {interactive && <th className="w-8 px-3 py-2" />}
              <th className="px-3 py-2 font-medium">Scope</th>
              <th className="px-3 py-2 font-medium">Purpose</th>
              <th className="px-3 py-2 font-medium">Tier</th>
              <th className="px-3 py-2 font-medium">Triggers review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {guide.scopes.map((sc) => {
              const on = selected.includes(sc.name);
              return (
                <tr key={sc.name} className={interactive && !on ? "text-zinc-400" : ""}>
                  {interactive && (
                    <td className="px-3 py-2">
                      <input type="checkbox" aria-label={`Need ${sc.name}`} checked={on} onChange={() => toggle(sc.name)} className="h-4 w-4 accent-zinc-900" />
                    </td>
                  )}
                  <td className="px-3 py-2 font-mono text-xs">{sc.name}</td>
                  <td className="px-3 py-2">{sc.purpose}</td>
                  <td className="px-3 py-2"><Pill tone={TIER_TONE[sc.tier]}>{sc.tier}</Pill></td>
                  <td className="px-3 py-2">
                    <span className="mr-1.5">{sc.triggers_review.value ? "Yes" : "No"}</span>
                    <Chip e={sc.triggers_review.evidence} compact />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
