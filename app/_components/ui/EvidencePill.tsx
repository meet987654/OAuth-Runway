"use client";
/**
 * Evidence tag (Tested / Sourced / Uncertain / Our estimate). Hovering or focusing it opens a popover with the
 * selected quote, its source link and the verify status; Esc closes it and returns focus to the tag.
 * Without JS (or before hydration) plain CSS hover/focus still opens it.
 */
import { BadgeCheck, Check, CircleAlert, ExternalLink, FlaskConical, Ruler } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { Evidence } from "@/lib/schema";
import { CHIP_LABEL, chipDetail, chipKind, type ChipKind } from "@/lib/ui/view";

const STYLE: Record<ChipKind, string> = {
  tested: "bg-green-bg text-green",
  sourced: "bg-blue-bg text-blue",
  uncertain: "bg-amber-bg text-amber",
  estimate: "bg-fill-2 text-label-2",
};

const host = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
};

const POP_W = 320;

export function EvidencePill({ e }: { e: Evidence }) {
  const k = chipKind(e);
  const d = chipDetail(e);
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setReady(true), []);

  const place = useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth;
    const w = Math.min(POP_W, vw - 24);
    const left = Math.max(12, Math.min(r.left, vw - w - 12));
    const below = window.innerHeight - r.bottom > 220 || r.top < 240;
    // position: fixed, so the popover isn't clipped by scrolling tables.
    setPos({ position: "fixed", left, width: w, ...(below ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }) });
  }, []);

  const show = useCallback(() => { place(); setOpen(true); }, [place]);
  const hide = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const outside = (ev: PointerEvent) => { if (!wrap.current?.contains(ev.target as Node)) hide(); };
    const off = () => hide();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", off, true);
    window.addEventListener("resize", off);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", off, true);
      window.removeEventListener("resize", off);
    };
  }, [open, hide]);

  const label = CHIP_LABEL[k];
  const verified = k === "sourced" && d.verified;
  const status =
    k === "tested" ? { icon: FlaskConical, tone: "text-green", text: "The agent ran this check itself." }
    : k === "sourced" ? (d.verified ? { icon: BadgeCheck, tone: "text-green", text: "Quote re-found on the page by the verifier." } : { icon: CircleAlert, tone: "text-amber", text: "Not re-verified." })
    : k === "estimate" ? { icon: Ruler, tone: "text-label-2", text: "Our estimate, not the provider's." }
    : { icon: CircleAlert, tone: "text-amber", text: "Uncertain: no source backs this claim." };
  const StatusIcon = status.icon;

  return (
    <span
      ref={wrap}
      className="ev relative inline-flex align-middle"
      data-ready={ready ? "" : undefined}
      onPointerEnter={(ev) => {
        if (ev.pointerType !== "mouse") return;
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
        hoverTimer.current = setTimeout(show, 80);
      }}
      onPointerLeave={(ev) => {
        if (ev.pointerType !== "mouse") return;
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
        if (!wrap.current?.contains(document.activeElement)) hoverTimer.current = setTimeout(hide, 120);
      }}
      onFocus={() => { if (!open) show(); }}
      onBlur={(ev) => { if (!wrap.current?.contains(ev.relatedTarget as Node)) hide(); }}
      onKeyDown={(ev) => {
        if (ev.key === "Escape" && open) {
          ev.stopPropagation();
          hide();
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${label}${verified ? ", verified" : ""}: show evidence`}
        onClick={() => (open ? hide() : show())}
        className={`inline-flex h-[18px] cursor-help select-none items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-caption font-medium transition duration-150 ease-out hover:brightness-95 ${STYLE[k]}`}
      >
        {label}
        {verified && <Check size={12} strokeWidth={2} aria-hidden />}
      </button>
      <span
        id={id}
        role="dialog"
        aria-label={`${label} evidence`}
        data-open={open ? "true" : "false"}
        style={pos}
        className="ev-pop absolute left-0 top-full z-50 mt-1.5 block w-80 max-w-[calc(100vw-24px)] rounded-[12px] border border-hairline bg-card p-3.5 text-left text-body font-normal leading-[18px] text-label shadow-pop"
      >
        {d.quote && <span className="block border-l-2 border-accent pl-2.5 text-label">“{d.quote}”</span>}
        {d.source && (
          <a href={d.source} target="_blank" rel="noreferrer" className="mt-2 flex min-w-0 items-center gap-1 text-link hover:underline">
            <span className="truncate font-mono text-caption">{host(d.source)}</span>
            <ExternalLink size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
            <span className="sr-only">(opens the source in a new tab)</span>
          </a>
        )}
        {d.note && <span className={`block text-label-2 ${d.quote || d.source ? "mt-2" : ""}`}>{d.note}</span>}
        <span className="mt-2.5 flex items-start gap-1.5 border-t border-separator pt-2 text-caption text-label-2">
          <StatusIcon size={14} strokeWidth={1.5} aria-hidden className={`mt-px shrink-0 ${status.tone}`} />
          <span>{status.text}{d.fetched ? ` Fetched ${d.fetched}.` : ""}</span>
        </span>
      </span>
    </span>
  );
}
