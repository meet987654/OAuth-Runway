"use client";
/**
 * The three steps on the landing page. One step is active at a time: its card turns ink and lifts, the others sit as
 * white cards. Hovering or focusing a card makes it active, and so does its button in the bar above (all three cards
 * stay visible, so these are toggle buttons, not tabs). "Read and probe" is active first. Under reduced motion it
 * changes without movement.
 */
import { ArrowRight, Diamond, Gauge, Globe, ScanSearch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AppLogo } from "./ui";

const STEPS = [
  {
    icon: Globe,
    title: "Resolve",
    text: "The app name becomes its official domains, docs hosts and console. Unknown apps stop here: nothing is guessed.",
    points: ["Official domains only", "No guess for unknown apps"],
  },
  {
    icon: ScanSearch,
    title: "Read and probe",
    text: "Only official pages are read. OAuth endpoints are probed with a dummy client; that is the only tested evidence.",
    points: ["Official pages only", "Endpoints probed, never logged into"],
  },
  {
    icon: Gauge,
    title: "Grade",
    text: "Deterministic code turns cited fields into A–E and two clocks. The model never writes the grade.",
    points: ["A–E from cited fields", "First connection and production"],
  },
] as const;

export function HowItWorks({ apps }: { apps: { slug: string; homepage: string }[] }) {
  const [active, setActive] = useState(1);

  // The active column is wider; the grid animates between the three layouts.
  const cols = STEPS.map((_, i) => (i === active ? "1.3fr" : "1fr")).join(" ");

  return (
    <>
      <div role="group" aria-label="Highlight a step" className="mt-7 inline-flex flex-wrap justify-center gap-1 rounded-[12px] border border-hairline bg-card p-1 shadow-card">
        {STEPS.map((s, i) => {
          const on = i === active;
          return (
            <button
              key={s.title}
              type="button"
              aria-pressed={on}
              onClick={() => setActive(i)}
              className={`inline-flex h-8 items-center gap-2 rounded-[9px] pl-1 pr-3 text-caption font-medium transition duration-200 ease-out ${on ? "bg-ink text-on-ink" : "text-label-2 hover:bg-fill hover:text-label"}`}
            >
              <span className={`grid h-6 w-6 place-items-center rounded-[7px] transition-colors duration-200 ${on ? "bg-on-ink/15" : "bg-fill-2"}`}><s.icon size={13} strokeWidth={1.75} aria-hidden /></span>
              {s.title}
            </button>
          );
        })}
      </div>

      <ol
        className="mt-10 grid items-start gap-5 text-left transition-[grid-template-columns] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:[grid-template-columns:var(--cols)]"
        style={{ "--cols": cols } as React.CSSProperties}
      >
        {STEPS.map((s, i) => {
          const on = i === active;
          return (
            <li
              key={s.title}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              className={`flex flex-col rounded-[20px] border border-hairline bg-card p-2 transition duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${on ? "shadow-window lg:translate-y-0" : "shadow-card lg:translate-y-6"}`}
            >
              <div className={`flex min-h-[280px] flex-col rounded-[14px] p-6 transition-colors duration-300 ease-out sm:p-7 ${on ? "bg-ink text-on-ink" : "bg-card text-label"}`}>
                <span className={`grid h-11 w-11 place-items-center rounded-full shadow-pop transition-colors duration-300 ${on ? "bg-on-ink text-ink" : "bg-card text-label ring-1 ring-hairline"}`}>
                  <s.icon size={18} strokeWidth={1.75} aria-hidden />
                </span>
                <h3 className="mt-auto pt-10 text-[23px] font-medium leading-[30px] tracking-[-0.02em]">{s.title}</h3>
                <p className={`mt-3 max-w-[44ch] text-body transition-colors duration-300 ${on ? "text-on-ink/75" : "text-label-2"}`}>{s.text}</p>
                <ul className="mt-5 space-y-2">
                  {s.points.map((p) => (
                    <li key={p} className="flex items-center gap-2 text-body"><Diamond size={12} strokeWidth={2} aria-hidden className="text-accent" />{p}</li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-3 text-caption">
                {i === 1 ? (
                  <span className="inline-flex min-w-0 items-center gap-2.5 text-label-2">
                    <span className="flex -space-x-1.5">{apps.map((g) => <AppLogo key={g.slug} slug={g.slug} homepage={g.homepage} size={22} className="ring-2 ring-card" />)}</span>
                    <span className="whitespace-nowrap">{apps.length} library guides{on ? ", every field cited" : ""}</span>
                  </span>
                ) : (
                  <span className="text-label-3">Step {i + 1} of {STEPS.length}</span>
                )}
                <Link href="/report" className="inline-flex shrink-0 items-center gap-1 font-medium text-label hover:text-link">Learn more <ArrowRight size={14} strokeWidth={1.75} aria-hidden /></Link>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
