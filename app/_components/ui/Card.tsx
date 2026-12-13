import type { ReactNode } from "react";
import { Eyebrow } from "./Section";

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
export function Group({ id, title, caption, aside, index, sign, children }: { id?: string; title: string; caption?: ReactNode; aside?: ReactNode; index?: string; sign?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-0.5">
        <div className="min-w-0">
          {index && <div aria-hidden className="mb-4"><IndexSign index={index} code={sign} /></div>}
          <h2 id={id ? `${id}-title` : undefined} className="font-serif text-[clamp(28px,3.2vw,40px)] font-normal leading-[1.12] tracking-[-0.025em] text-label">{title}</h2>
          {caption && <p className="mt-1.5 max-w-[64ch] text-body text-label-2">{caption}</p>}
        </div>
        {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** "01 / Path" becomes the sign 01 | Path; a plain label takes its first letter as the code. */
function IndexSign({ index, code }: { index: string; code?: string }) {
  const m = index.match(/^(\S+) \/ (.+)$/);
  return m ? <Eyebrow code={code ?? m[1]!}>{m[2]}</Eyebrow> : <Eyebrow code={code ?? index.charAt(0)}>{index}</Eyebrow>;
}

/** Empty state line inside a card. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-3 text-body text-label-2">{children}</p>;
}
