import type { ReactNode } from "react";

export type Tone = "neutral" | "green" | "blue" | "amber" | "red" | "teal" | "orange" | "purple";

export const TONE: Record<Tone, string> = {
  neutral: "bg-fill-2 text-label-2",
  green: "bg-green-bg text-green",
  blue: "bg-blue-bg text-blue",
  amber: "bg-amber-bg text-amber",
  red: "bg-red-bg text-red",
  teal: "bg-teal-bg text-teal",
  orange: "bg-orange-bg text-orange",
  purple: "bg-purple-bg text-purple",
};

/** Pill-shaped badge, 11px. */
export function Badge({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11.5px] font-medium ${TONE[tone]} ${className}`}>
      {children}
    </span>
  );
}

/** Scope sensitivity tier -> tone. */
export const TIER_TONE = { basic: "neutral", sensitive: "amber", restricted: "red", admin: "blue", partner: "purple" } as const satisfies Record<string, Tone>;

const GRADE_TONE: Record<string, Tone> = { A: "green", B: "teal", C: "amber", D: "orange", E: "red" };

const SIZE = {
  sm: "h-6 min-w-6 rounded-[6px] px-1 font-mono text-caption",
  md: "h-10 min-w-10 rounded-[10px] px-1.5 font-mono text-h3",
  lg: "h-[72px] min-w-[72px] rounded-[16px] px-3 font-mono text-[34px] tracking-[-0.04em]",
} as const;

/**
 * Grade badge: a letter (tinted by grade), a range "A–C" (dashed, neutral: the review requirement is unknown)
 * or "?" (not graded). The grade always comes from lib/grade.ts; this only draws it.
 */
export function GradeBadge({ grade, range, size = "md" }: { grade?: string; range?: { min: string; max: string }; size?: keyof typeof SIZE }) {
  const base = `inline-flex shrink-0 items-center justify-center font-semibold tabular-nums ${SIZE[size]}`;
  if (grade) return <span className={`${base} ${TONE[GRADE_TONE[grade] ?? "neutral"]}`} aria-label={`Grade ${grade}`}>{grade}</span>;
  if (range) {
    const text = range.min === range.max ? range.min : `${range.min}–${range.max}`;
    return <span className={`${base} border border-dashed border-label-3 text-label`} aria-label={`Grade range ${text}`}>{text}</span>;
  }
  return <span className={`${base} border border-dashed border-label-3 text-label-2`} aria-label="Not graded">?</span>;
}
