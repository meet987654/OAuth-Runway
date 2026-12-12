import type { ReactNode } from "react";

/** A number with a small grey label above and an optional caption below. Short values use the serif display face. */
export function StatTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-[16px] border border-hairline bg-card px-3.5 py-3.5 shadow-card sm:px-4">
      <div className="eyebrow">{label}</div>
      <div className={`mt-2 tabular-nums text-label [overflow-wrap:anywhere] ${typeof value === "string" && value.length <= 14 ? "font-serif text-[28px] font-normal leading-[1.1] tracking-[-0.02em]" : "text-h3 font-semibold"}`}>{value}</div>
      {sub && <div className="mt-0.5 text-caption text-label-2">{sub}</div>}
    </div>
  );
}

export function StatGrid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={`grid grid-cols-2 gap-3 ${c}`}>{children}</div>;
}
