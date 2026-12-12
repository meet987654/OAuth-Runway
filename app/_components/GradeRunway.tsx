"use client";
/**
 * The grade scale as a runway seen from straight above, running down the page (after an aerial photo of an
 * airliner on its runway). Light concrete, white markings, a drawn plane with its shadow; no icons.
 *
 * Step by step, driven by scrolling: the plane rolls down the runway with the reader. The centreline behind it
 * turns runway orange, and each grade lights up as the plane reaches it: its touchdown markers, the line out to
 * its card, and the card itself (grade, meaning, the apps that have that grade now). Stations get further apart
 * from A to D, as the gate before production grows; the runway ends at E under a closed-runway X.
 */
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AppLogo } from "./ui";

const ZONES = [
  { g: "A", label: "Self-serve", note: "No review step. Register an app and your agent's users can connect today.", gap: 260, tone: "#2f9e4f", text: "text-green", bg: "bg-green-bg" },
  { g: "B", label: "Light gate", note: "Admin consent or an optional review. Most users connect; some need their admin first.", gap: 300, tone: "#1f97ab", text: "text-teal", bg: "bg-teal-bg" },
  { g: "C", label: "Review", note: "A provider review before production. Build now, and plan the wait before launch.", gap: 360, tone: "#d98a00", text: "text-amber", bg: "bg-amber-bg" },
  { g: "D", label: "Heavy review", note: "A security assessment, partner programme or paid tier stands between you and production.", gap: 430, tone: "#e0661a", text: "text-orange", bg: "bg-orange-bg" },
  { g: "E", label: "Closed", note: "No public OAuth. The runway ends here: there is nothing to take off from.", gap: 300, tone: "#d0342c", text: "text-red", bg: "bg-red-bg" },
] as const;

export type GradedApp = { slug: string; name: string; homepage: string; grade: string };

/** A top-down airliner, nose pointing down the page (the direction of travel). */
function Airliner({ className = "", shadow = false }: { className?: string; shadow?: boolean }) {
  return (
    <svg viewBox="0 0 100 106" className={className} aria-hidden>
      <g transform="rotate(180 50 53)" fill={shadow ? "rgb(28 25 20 / 0.17)" : "#fdfcfa"} stroke={shadow ? "none" : "rgb(28 25 20 / 0.28)"} strokeWidth="0.6" strokeLinejoin="round">
        <path d="M50 2C54 2 55.4 8 55.4 15L55.4 40L98 63.5L98 68.5L55.4 57.5L55.4 86L68.5 97L68.5 101.5L54 98.5L52 104L48 104L46 98.5L31.5 101.5L31.5 97L44.6 86L44.6 57.5L2 68.5L2 63.5L44.6 40L44.6 15C44.6 8 46 2 50 2Z" />
        {!shadow && (
          <>
            <rect x="28.5" y="46" width="5.5" height="11" rx="2.4" />
            <rect x="66" y="46" width="5.5" height="11" rx="2.4" />
            <path d="M47.5 9.5Q50 7.6 52.5 9.5" fill="none" stroke="rgb(28 25 20 / 0.4)" strokeWidth="1.1" />
          </>
        )}
      </g>
    </svg>
  );
}

export function GradeRunway({ apps }: { apps: GradedApp[] }) {
  const runway = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const stations = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(-1);

  // Follow the scroll: the plane's nose sits at the middle of the viewport, held between the threshold and the X.
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = runway.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const len = plane.current?.offsetHeight ?? 200;
      const y = Math.min(Math.max(window.innerHeight * 0.55 - r.top - len, 96), r.height - len - 150);
      el.style.setProperty("--y", `${y}px`);
      const nose = r.top + y + len;
      let a = -1;
      stations.current.forEach((s, i) => { if (s && s.getBoundingClientRect().top + s.offsetHeight / 2 <= nose + 4) a = i; });
      setActive(a);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);

  const rows = `160px ${ZONES.map((z) => `${z.gap}px`).join(" ")} 220px`;

  return (
    <section aria-labelledby="scale-title" className="relative overflow-hidden border-y border-hairline bg-[#efede6] py-20 sm:py-28">
      {/* The field either side of the runway: faint mown stripes. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_40%_at_50%_0%,rgb(255_255_255/0.6),transparent_70%)]" />

      <div className="relative mx-auto max-w-[1200px] px-4 sm:px-8">
        <header className="mx-auto max-w-[640px] text-center">
          <span className="inline-flex items-center rounded-full border border-hairline bg-card px-3 py-1 text-caption text-label-2 shadow-card">The grade</span>
          <h2 id="scale-title" className="mt-5 font-serif text-[clamp(36px,4.8vw,60px)] font-normal leading-[1.04] tracking-[-0.03em] text-label">How long is the runway?</h2>
          <p className="mx-auto mt-4 max-w-[52ch] text-body text-label-2">
            Every guide lands on one grade. The highest blocker wins; an uncited review gate gives a range or no grade at all, never a guess. Scroll to roll down it.
          </p>
        </header>

        <div className="mt-14 grid grid-cols-[76px_1fr] gap-x-5 lg:grid-cols-[1fr_220px_1fr] lg:gap-x-0" style={{ gridTemplateRows: rows }}>
          {/* The runway, across every row. */}
          <div
            ref={runway}
            className="relative col-start-1 row-[1/-1] rounded-t-[6px] bg-[#d9d6ce] shadow-[inset_0_0_0_1px_rgb(28_25_20/0.06)] lg:col-start-2"
            style={{ "--y": "96px" } as CSSProperties}
          >
            {/* Concrete slabs and tyre marks. */}
            <span aria-hidden className="absolute inset-0 rounded-t-[6px] bg-[linear-gradient(rgb(28_25_20/0.045)_1px,transparent_1px),linear-gradient(90deg,rgb(28_25_20/0.045)_1px,transparent_1px)] bg-[length:100%_64px,33.33%_100%]" />
            <span aria-hidden className="absolute inset-x-[22%] top-[120px] h-[520px] bg-[linear-gradient(rgb(28_25_20/0.09),rgb(28_25_20/0.03)_70%,transparent)] blur-[6px]" />
            {/* Edge lines. */}
            <span aria-hidden className="absolute inset-y-0 left-[7%] w-[2px] bg-white/90" />
            <span aria-hidden className="absolute inset-y-0 right-[7%] w-[2px] bg-white/90" />
            {/* Threshold piano keys. */}
            <span aria-hidden className="absolute inset-x-[14%] top-8 h-[84px] bg-[repeating-linear-gradient(90deg,#fff_0_8%,transparent_8%_14%)]" />
            {/* Centreline, and the part the plane has rolled over. */}
            <span aria-hidden className="absolute bottom-[200px] left-1/2 top-[136px] w-[4px] -translate-x-1/2 bg-[repeating-linear-gradient(180deg,#fff_0_42px,transparent_42px_80px)]" />
            <span
              aria-hidden
              className="absolute left-1/2 top-[136px] w-[4px] -translate-x-1/2 bg-[repeating-linear-gradient(180deg,#ff5a1f_0_42px,transparent_42px_80px)]"
              style={{ height: "max(0px, calc(var(--y) - 136px + 8px))" }}
            />
            {/* Closed-runway X at the far end. */}
            <span aria-hidden className="absolute bottom-[56px] left-1/2 h-[96px] w-[14px] -translate-x-1/2 rotate-[40deg] rounded-[2px] bg-[#f2c230]" />
            <span aria-hidden className="absolute bottom-[56px] left-1/2 h-[96px] w-[14px] -translate-x-1/2 -rotate-[40deg] rounded-[2px] bg-[#f2c230]" />
            {/* The plane and its shadow (light from the upper left, as in the photo). */}
            <div ref={plane} className="absolute left-1/2 top-0 z-20 w-[100px] will-change-transform lg:w-[250px]" style={{ transform: "translate(-50%, var(--y))" }}>
              <Airliner shadow className="absolute left-[16%] top-[18%] w-full" />
              <Airliner className="relative w-full drop-shadow-[0_1px_0_rgb(28_25_20/0.08)]" />
            </div>
          </div>

          {/* Start and end labels. */}
          <p className="col-start-2 row-start-1 self-center font-mono text-[11px] text-label-3 lg:col-start-3 lg:pl-12">Your agent starts here</p>
          <p className="col-start-2 self-center font-mono text-[11px] text-label-3 lg:col-start-1 lg:pr-12 lg:text-right" style={{ gridRow: ZONES.length + 2 }}>End of runway</p>

          {ZONES.map((z, i) => {
            const on = i === active;
            const reached = i <= active;
            const left = i % 2 === 1;
            const here = apps.filter((a) => a.grade === z.g);
            const row = i + 2;
            return (
              <div key={z.g} className="contents">
                {/* Touchdown markers on the runway at this station. */}
                <div aria-hidden className="pointer-events-none relative z-10 col-start-1 flex items-center justify-center gap-[18%] lg:col-start-2" style={{ gridRow: row }}>
                  {[0, 1].map((k) => (
                    <span key={k} className="h-[46px] w-[14%] rounded-[2px] transition-colors duration-500" style={{ background: reached ? z.tone : "#ffffff" }} />
                  ))}
                </div>

                {/* The station's card, with a line out to the runway. */}
                <div
                  ref={(el) => { stations.current[i] = el; }}
                  className={`relative col-start-2 flex items-center ${left ? "lg:col-start-1 lg:justify-end lg:pr-12" : "lg:col-start-3 lg:pl-12"}`}
                  style={{ gridRow: row }}
                >
                  <span
                    aria-hidden
                    className={`absolute top-1/2 hidden h-px w-12 transition-colors duration-500 lg:block ${left ? "right-0" : "left-0"}`}
                    style={{ background: reached ? z.tone : "rgb(28 25 20 / 0.15)" }}
                  />
                  <article
                    className={`w-full max-w-[420px] rounded-[20px] border bg-card p-6 transition duration-500 ease-out ${on ? "border-transparent shadow-window" : "border-hairline shadow-card"} ${reached ? "opacity-100" : "opacity-45"} ${on ? "translate-y-0" : "lg:translate-y-2"}`}
                    style={on ? { boxShadow: `0 0 0 1.5px ${z.tone}, 0 24px 64px -24px rgb(28 25 20 / 0.22)` } : undefined}
                  >
                    <div className="flex items-baseline justify-between gap-4">
                      <div className="flex items-baseline gap-3">
                        <span className={`font-serif text-[56px] leading-[0.9] tracking-[-0.03em] transition-colors duration-500 ${reached ? z.text : "text-label-3"}`}>{z.g}</span>
                        <h3 className="font-serif text-[26px] leading-[1.1] tracking-[-0.02em] text-label">{z.label}</h3>
                      </div>
                      <span className="font-mono text-[11px] text-label-3">{i + 1} / {ZONES.length}</span>
                    </div>
                    <p className="mt-3 text-body text-label-2">{z.note}</p>
                    <div className="mt-5 border-t border-dashed border-hairline pt-4">
                      {here.length === 0 ? (
                        <p className="font-mono text-[11px] text-label-3">No guide has this grade yet</p>
                      ) : (
                        <ul className="flex flex-wrap gap-2" aria-label={`Apps graded ${z.g}`}>
                          {here.map((a) => (
                            <li key={a.slug}>
                              <Link href={`/guides/${a.slug}`} className={`inline-flex h-9 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-caption font-medium text-label transition duration-150 ease-out hover:brightness-95 ${z.bg}`}>
                                <AppLogo slug={a.slug} homepage={a.homepage} size={22} className="ring-0" />
                                {a.name.replace(/ \(.*\)$/, "")}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
