import type { ReactNode } from "react";

/** A grouped surface: paper card, hairline border, 16px radius (the landing page cards). */
export function Card({ children, className = "", id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`rounded-[16px] border border-hairline bg-card shadow-card ${className}`}>
      {children}
    </div>
  );
}

/** Rows inside a card, divided by hairline separators. */
export function Rows({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`divide-y divide-separator ${className}`}>{children}</div>;
}

export function Row({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`px-4 py-3 ${className}`}>{children}</div>;
}

/** A labelled row: label on the left, value on the right (stacks on narrow screens). */
export function FieldRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="text-body text-label">{label}</div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-body text-label-2 sm:justify-end">{children}</div>
    </div>
  );
}

/** A section: optional index pill ("02 / Gate"), a serif heading (Hedvig, as on the landing page), caption and actions, then its card. */
export function Group({ id, title, caption, aside, index, children }: { id?: string; title: string; caption?: ReactNode; aside?: ReactNode; index?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-0.5">
        <div className="min-w-0">
          {index && <div aria-hidden className="mb-3 inline-flex items-center rounded-full border border-hairline bg-card px-2.5 py-0.5 font-mono text-[11px] tracking-[0.02em] text-label-2 shadow-card">{index}</div>}
          <h2 id={id ? `${id}-title` : undefined} className="font-serif text-[clamp(24px,2.6vw,30px)] font-normal leading-[1.12] tracking-[-0.025em] text-label">{title}</h2>
          {caption && <p className="mt-1.5 max-w-[64ch] text-body text-label-2">{caption}</p>}
        </div>
        {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** Empty state line inside a card. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-3 text-body text-label-2">{children}</p>;
}
