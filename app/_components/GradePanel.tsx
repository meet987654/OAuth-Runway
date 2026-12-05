"use client";
/**
 * The interactive island of the guide page: the scope selection is shared by the header (grade and clocks)
 * and the scope picker. Grade, range and clocks recompute with the same deterministic computeGrade /
 * gradeRange the server uses. Server-rendered first, so the page reads fine without JS.
 */
import { createContext, useContext, useId, useMemo, useState, type ReactNode } from "react";
import { formatHours } from "@/lib/grade";
import type { Guide } from "@/lib/schema";
import { guideState, hasScopeTiers } from "@/lib/ui/view";
import { Badge, Button, EvidencePill, GradeBadge, Segmented, StatTile, TIER_TONE, Toggle } from "./ui";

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

type Clock = "first" | "production";

/** Grade (or range / not graded) as a large badge, then the two clocks as a segmented control. */
export function AtAGlance() {
  const { guide, selected } = useScopes();
  const picked = hasScopeTiers(guide) ? selected : undefined;
  const s = guideState(guide, picked);
  const scopeNote = picked && guide.scopes.length ? `For ${selected.length ? selected.join(", ") : "no scopes"}` : null;
  const [clock, setClock] = useState<Clock>("production");
  const panel = useId();

  if (s.kind === "grade") {
    const g = s.grade;
    return (
      <div>
        <div className="flex items-start gap-4">
          <GradeBadge grade={g.grade} size="lg" />
          <div className="min-w-0 pt-1">
            <div className="text-h2 font-semibold text-label">Grade {g.grade}</div>
            <p className="mt-1 text-body text-label-2">{g.reason}</p>
            {scopeNote && <p className="mt-1 font-mono text-caption text-label-2 [overflow-wrap:anywhere]">{scopeNote}</p>}
          </div>
        </div>

        <div className="mt-5">
          <Segmented<Clock>
            label="Clocks"
            size="lg"
            full
            controls={panel}
            value={clock}
            onChange={setClock}
            segments={[
              { value: "first", ariaLabel: `Time to first connection: ${g.time_to_first_connection.label}`, label: <ClockLabel value={g.time_to_first_connection.label} label="Time to first connection" /> },
              { value: "production", ariaLabel: `Time to production: ${g.time_to_production.label}`, label: <ClockLabel value={g.time_to_production.label} label="Time to production" /> },
            ]}
          />
          <p id={panel} role="tabpanel" className="mt-2 px-1 text-caption text-label-2">
            {clock === "first"
              ? "You, connecting your own test account, before any review."
              : `Until any user can connect. Approval wait on the provider's clock: ${g.time_to_production.approval_wait_label}.`}
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
          <StatTile label="Approval wait" value={<span className="text-h3">{g.time_to_production.approval_wait_label}</span>} sub="Provider's clock, not yours" />
          <StatTile label="Active effort" value={<span className="text-h3">{formatHours(g.active_hours)}</span>} sub="Hours of your work" />
          <StatTile label="Confidence" value={<span className="text-h3 capitalize">{g.confidence.label}</span>} sub={g.confidence.note} />
        </div>
      </div>
    );
  }
  if (s.kind === "range") {
    const r = s.range;
    return (
      <div className="flex items-start gap-4">
        <GradeBadge range={r} size="lg" />
        <div className="min-w-0 pt-1">
          <div className="text-h2 font-semibold text-label">
            {r.min === r.max ? r.min : `${r.min}–${r.max}`} <span className="font-normal text-label-2">· review requirement unknown</span>
          </div>
          <p className="mt-1 text-body text-label-2">
            No fetched page says whether a review is needed before other users can connect, so this guide isn&apos;t given a single grade.
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-body text-label">
            <Badge>{r.min} if no review is required</Badge>
            <Badge>{r.max} if {kindText(r.max_kind)} is required</Badge>
          </p>
          {scopeNote && <p className="mt-2 font-mono text-caption text-label-2 [overflow-wrap:anywhere]">{scopeNote}</p>}
        </div>
      </div>
    );
  }
  const msg = s.message.replace(/^Not graded: /, "");
  return (
    <div className="flex items-start gap-4">
      <GradeBadge size="lg" />
      <div className="min-w-0 pt-1">
        <div className="text-h2 font-semibold text-label">Not graded</div>
        <p className="mt-1 text-body text-label-2">
          {msg[0]!.toUpperCase() + msg.slice(1)}. We don&apos;t compute a grade from guesses: below is exactly what&apos;s missing and how to find out.
        </p>
      </div>
    </div>
  );
}

function ClockLabel({ value, label }: { value: string; label: string }) {
  return (
    <span className="block min-w-0">
      <span className={`block font-semibold tabular-nums [overflow-wrap:break-word] ${value.length > 18 ? "text-h3" : "text-h2"}`}>{value}</span>
      <span className="mt-0.5 block text-caption font-normal text-label-2">{label}</span>
    </span>
  );
}

/** Scope list. When tiers matter, each scope has a switch and the grade and clocks above update live. */
export function ScopePicker() {
  const { guide, selected, toggle, setAll } = useScopes();
  const interactive = hasScopeTiers(guide);
  if (!guide.scopes.length) return <p className="px-4 py-3 text-body text-label-2">No scopes listed.</p>;
  return (
    <div>
      {interactive && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator px-4 py-2.5">
          <span className="text-caption text-label-2">Turn on what your agent needs; the grade and clocks above update.</span>
          <div className="flex gap-1.5">
            <Button onClick={() => setAll(guide.scopes.map((s) => s.name))}>All</Button>
            <Button onClick={() => setAll([])}>None</Button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-separator">
        {guide.scopes.map((sc) => {
          const on = selected.includes(sc.name);
          return (
            <li key={sc.name} className={`flex items-start gap-3 px-4 py-3 transition-opacity duration-150 ease-out ${interactive && !on ? "opacity-60" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-mono text-body text-label [overflow-wrap:anywhere]">{sc.name}</code>
                  <Badge tone={TIER_TONE[sc.tier]}>{sc.tier}</Badge>
                </div>
                <p className="mt-0.5 text-body text-label-2">{sc.purpose}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-caption text-label-2">
                  Triggers review: <span className="font-medium text-label">{sc.triggers_review.value ? "Yes" : "No"}</span>
                  <EvidencePill e={sc.triggers_review.evidence} />
                </p>
              </div>
              {interactive && <div className="pt-0.5"><Toggle checked={on} onChange={() => toggle(sc.name)} label={`Need ${sc.name}`} /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
