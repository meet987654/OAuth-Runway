import type { ReactNode } from "react";

/** A number with a small grey label above and an optional caption below. */
export function StatTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-[10px] border border-hairline bg-card px-3 py-3 shadow-card sm:px-4">
      <div className="text-caption text-label-2">{label}</div>
      <div className="mt-1 text-h2 font-semibold tabular-nums text-label [overflow-wrap:anywhere]">{value}</div>
      {sub && <div className="mt-0.5 text-caption text-label-2">{sub}</div>}
    </div>
  );
}

export function StatGrid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={`grid grid-cols-2 gap-3 ${c}`}>{children}</div>;
}
