import type { ReactNode } from "react";

/** True when every non-empty cell in the column reads as a number (count, %, seconds, "28 of 30"). */
const NUMERIC = /^(-|[-+]?[\d,.]+(\s?(%|s|ms|h))?( \([\d.]+%\))?|\d+ \/ \d+)$/;
export function numericColumns(rows: ReactNode[][], n: number): boolean[] {
  return Array.from({ length: n }, (_, j) => {
    const cells = rows.map((r) => r[j]).filter((c) => c !== "" && c !== undefined && c !== null);
    return cells.length > 0 && cells.every((c) => typeof c === "string" && NUMERIC.test(c.trim())) && cells.some((c) => c !== "-");
  });
}

/**
 * Table with hairline row dividers, small grey column headers and right-aligned tabular numbers.
 * Scrolls sideways inside its card on narrow screens instead of widening the page.
 */
export function Table({ head, rows, minWidth, numeric, caption }: { head: ReactNode[]; rows: ReactNode[][]; minWidth?: number; numeric?: boolean[]; caption?: string }) {
  const num = numeric ?? numericColumns(rows, head.length);
  // Below this width the table scrolls inside its card instead of breaking words letter by letter.
  const min = minWidth ?? (head.length > 2 ? head.length * 140 : undefined);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-body" style={min ? { minWidth: min } : undefined}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-separator">
            {head.map((h, j) => (
              <th key={j} scope="col" className={`px-4 py-2.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-label-2 ${num[j] ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-separator">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2 align-top text-label [overflow-wrap:break-word] ${num[j] ? "whitespace-nowrap text-right tabular-nums" : ""}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
