/**
 * The site's type and section system, taken from the landing page:
 * - PageTitle: Hedvig Letters Serif, large, tight tracking. One per page.
 * - SectionHead: a pill chip (icon disc + short label) over a serif heading, centred or left-aligned.
 * - Chip: the pill on its own.
 * - SkyBand: the hero's sky as a header band (gradient and soft sun), the brand world on inner pages.
 * - Eyebrow: the index over every section heading, a paper pill with a small green code tile.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const PAGE_TITLE = "font-serif text-[clamp(32px,4.2vw,48px)] font-normal leading-[1.04] tracking-[-0.03em] text-label";
export const SECTION_TITLE = "font-serif text-[clamp(26px,3vw,34px)] font-normal leading-[1.1] tracking-[-0.025em] text-label";

export function Chip({ icon: Icon, children, className = "" }: { icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border border-hairline bg-card py-1 pl-1 pr-3 text-caption text-label-2 shadow-card ${Icon ? "" : "pl-3"} ${className}`}>
      {Icon && <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-on-ink"><Icon size={11} strokeWidth={2} aria-hidden /></span>}
      {children}
    </span>
  );
}

export function PageTitle({ children, className = "", id }: { children: ReactNode; className?: string; id?: string }) {
  return <h1 id={id} className={`${PAGE_TITLE} ${className}`}>{children}</h1>;
}

export function SectionHead({ chip, icon, title, caption, aside, center = false, id, level = 2 }: { chip?: ReactNode; icon?: LucideIcon; title: ReactNode; caption?: ReactNode; aside?: ReactNode; center?: boolean; id?: string; level?: 2 | 3 }) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className={`flex flex-wrap gap-x-6 gap-y-3 ${center ? "flex-col items-center text-center" : "items-end justify-between"}`}>
      <div className={`min-w-0 ${center ? "flex flex-col items-center" : ""}`}>
        {chip && <Chip icon={icon}>{chip}</Chip>}
        <H id={id} className={`${SECTION_TITLE} ${chip ? "mt-4" : ""} ${center ? "max-w-[22ch]" : ""}`}>{title}</H>
        {caption && <p className={`mt-2 text-body text-label-2 ${center ? "max-w-[56ch]" : "max-w-[64ch]"}`}>{caption}</p>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
    </div>
  );
}

/** The hero's sky: blue at the top, warm near the horizon, a soft sun. Decorative. */
export function SkyBand({ className = "", children }: { className?: string; children?: ReactNode }) {
  return (
    <div className={`relative overflow-hidden bg-[linear-gradient(180deg,#67bedc_0%,#9fd5ea_45%,#e6eee6_78%,#fbf3e4_100%)] ${className}`}>
      <div aria-hidden className="pointer-events-none absolute -bottom-1/2 right-[12%] h-[160%] w-[55%] rounded-full bg-[radial-gradient(closest-side,rgb(255_244_214/0.85),rgb(255_244_214/0))]" />
      {children}
    </div>
  );
}

/** Section eyebrow: a paper pill with a small green code tile ("01", "L") and the label. */
export function Eyebrow({ code, children, className = "" }: { code: string; children?: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex h-7 select-none items-center gap-2 rounded-full border border-hairline bg-card py-1 pl-1 text-caption text-label-2 shadow-card ${children ? "pr-3" : "pr-1"} ${className}`}>
      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#2f6b3a] px-1.5 font-mono text-[10px] font-medium leading-none text-white">{code}</span>
      {children}
    </span>
  );
}
