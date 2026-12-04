import type { ReactNode } from "react";

const GRADE_STYLE: Record<string, string> = {
  A: "bg-emerald-600 text-white",
  B: "bg-teal-600 text-white",
  C: "bg-amber-500 text-white",
  D: "bg-orange-600 text-white",
  E: "bg-red-700 text-white",
};

/** Grade tile: a letter, a range ("A–C", dashed) or "?" for not graded. */
export function GradeTile({ grade, range, size = "lg" }: { grade?: string; range?: { min: string; max: string }; size?: "lg" | "sm" }) {
  const dim = size === "lg" ? "h-16 min-w-16 text-3xl" : "h-9 min-w-9 text-base";
  if (grade) return <span className={`inline-flex items-center justify-center rounded-xl px-2 font-bold ${dim} ${GRADE_STYLE[grade]}`}>{grade}</span>;
  if (range)
    return (
      <span className={`inline-flex items-center justify-center rounded-xl border-2 border-dashed border-zinc-400 bg-white px-2 font-bold text-zinc-800 ${dim}`}>
        {range.min === range.max ? range.min : `${range.min}–${range.max}`}
      </span>
    );
  return <span className={`inline-flex items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-2 font-bold text-zinc-400 ${dim}`}>?</span>;
}

export function Section({ id, n, title, children, aside }: { id: string; n?: number; title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-zinc-200 pt-8">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-zinc-900">
          {n !== undefined && <span className="mr-2 text-zinc-400">{n}.</span>}
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Pill({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "violet" | "sky" | "rose" | "emerald" | "amber" }) {
  const t = {
    zinc: "bg-zinc-100 text-zinc-700",
    violet: "bg-violet-100 text-violet-800",
    sky: "bg-sky-100 text-sky-800",
    rose: "bg-rose-100 text-rose-800",
    emerald: "bg-emerald-100 text-emerald-800",
    amber: "bg-amber-100 text-amber-900",
  }[tone];
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${t}`}>{children}</span>;
}

export const TIER_TONE = { basic: "zinc", sensitive: "amber", restricted: "rose", admin: "sky", partner: "violet" } as const;

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-lg bg-zinc-50 p-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-sm font-semibold text-zinc-900">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}
