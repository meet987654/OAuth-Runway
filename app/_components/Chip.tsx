import type { Evidence } from "@/lib/schema";
import { CHIP_LABEL, chipDetail, chipKind, type ChipKind } from "@/lib/ui/view";

const STYLE: Record<ChipKind, string> = {
  tested: "bg-emerald-50 text-emerald-800 ring-emerald-600/30",
  sourced: "bg-blue-50 text-blue-800 ring-blue-600/30",
  uncertain: "bg-amber-50 text-amber-900 ring-amber-600/40",
  estimate: "bg-zinc-100 text-zinc-700 ring-zinc-500/30",
};

const host = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
};

/**
 * Evidence chip. Hover or focus (tap on mobile) shows the quote and source, or why it's uncertain.
 * Pure CSS: works on the server-rendered page without JavaScript.
 */
export function Chip({ e, compact = false }: { e: Evidence; compact?: boolean }) {
  const k = chipKind(e);
  const d = chipDetail(e);
  const label = CHIP_LABEL[k] + (k === "sourced" && d.verified ? " ✓" : "");
  return (
    <span className="group relative inline-flex align-middle">
      <span
        tabIndex={0}
        className={`cursor-help select-none whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset outline-none focus-visible:ring-2 ${STYLE[k]}`}
        aria-label={`${label}${d.quote ? `: "${d.quote}"` : d.note ? `: ${d.note}` : ""}`}
      >
        {compact ? label.split(" ")[0] : label}
      </span>
      <span className="invisible absolute left-0 top-full z-30 w-80 max-w-[85vw] pt-1 opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
        <span className="block rounded-lg border border-zinc-200 bg-white p-3 text-left text-xs font-normal leading-relaxed text-zinc-700 shadow-lg">
          {d.quote && <span className="block border-l-2 border-blue-300 pl-2 italic text-zinc-800">“{d.quote}”</span>}
          {d.source && (
            <a href={d.source} target="_blank" rel="noreferrer" className="mt-1.5 block truncate text-blue-700 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-700">
              {host(d.source)}
            </a>
          )}
          {d.note && <span className={`block ${d.quote ? "mt-1.5 text-zinc-500" : ""}`}>{d.note}</span>}
          <span className="mt-1.5 block text-[11px] text-zinc-400">
            {k === "tested" && "The agent ran this check itself. "}
            {k === "sourced" && (d.verified ? "Quote re-found on the page by the verifier. " : "Not re-verified. ")}
            {k === "estimate" && "Our estimate, not the provider's. "}
            {d.fetched && `Fetched ${d.fetched}.`}
          </span>
        </span>
      </span>
    </span>
  );
}
