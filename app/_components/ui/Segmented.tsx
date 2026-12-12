"use client";
import { useRef, type ReactNode } from "react";

export type Segment<T extends string> = { value: T; label: ReactNode; ariaLabel?: string };

/**
 * macOS segmented control (tabs). Arrow keys move between segments. `size="lg"` holds larger content
 * (the two clocks: number large, label small).
 */
export function Segmented<T extends string>({ segments, value, onChange, label, size = "sm", controls, full = false }: { segments: Segment<T>[]; value: T; onChange: (v: T) => void; label: string; size?: "sm" | "lg"; controls?: string; full?: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const i = segments.findIndex((s) => s.value === value);
  const move = (d: number) => {
    const n = (i + d + segments.length) % segments.length;
    onChange(segments[n]!.value);
    refs.current[n]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`${full ? "flex w-full items-stretch" : "inline-flex"} ${size === "lg" ? "rounded-[14px]" : "rounded-full"} bg-fill-2 p-[3px]`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(1); }
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      }}
    >
      {segments.map((s, k) => {
        const on = s.value === value;
        return (
          <button
            key={s.value}
            ref={(el) => { refs.current[k] = el; }}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={controls}
            aria-label={s.ariaLabel}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(s.value)}
            className={`min-w-0 flex-1 ${size === "lg" ? "rounded-[11px]" : "rounded-full"} transition duration-150 ease-out ${size === "lg" ? "flex flex-col justify-start px-4 py-2.5 text-left" : "h-7 px-3 text-[13px] font-medium"} ${on ? "bg-card text-label shadow-control" : "text-label-2 hover:text-label"}`}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}
