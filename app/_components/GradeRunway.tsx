"use client";
/**
 * The grade scale as an aerial photograph of a runway, running down the page: weathered asphalt with darker
 * strips and concrete shoulders, white markings, dry mown fields either side, a crossing taxiway, and a real
 * airliner (a Boeing 737-800 top view, see public/plane/CREDITS.md) with the long, sharp shadow of a low sun.
 * A photographic grade (warm light, vignette, grain) sits over the scene.
 *
 * Each grade is an editorial annotation on the photograph: a thin leader line from the runway to the grade
 * letter, its name, what it means and the apps that have it now. No boxes, no signs.
 *
 * Scrolling moves the plane down the runway, step by step: the camera follows it (it holds its place on screen
 * while the runway rolls under it), easing after the scroll with a little inertia in both directions. The
 * annotation the plane has reached is fully legible; the others rest dimmed. Nothing glows or changes colour.
 * Per frame only the plane's transform changes. Under reduced motion the plane follows the scroll without easing.
 */
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AppLogo } from "./ui";

const ZONES = [
  { g: "A", label: "Self-serve", note: "No review step. Register an app and your agent's users can connect today.", gap: 340, tone: "#4cc26a" },
  { g: "B", label: "Light gate", note: "Admin consent or an optional review. Most users connect; some need their admin first.", gap: 380, tone: "#3bb7cb" },
  { g: "C", label: "Review", note: "A provider review before production. Build now, and plan the wait before launch.", gap: 440, tone: "#f2b134" },
  { g: "D", label: "Heavy review", note: "A security assessment, partner programme or paid tier stands between you and production.", gap: 500, tone: "#f28a4a" },
  { g: "E", label: "Closed", note: "No public OAuth. The taxiway is closed: apps here never reach the runway.", gap: 580, tone: "#ef6359" },
] as const;

const TOP = 230; // px where the plane waits, just past the threshold markings
const END = 380; // px of runway after E: the far threshold
export type GradedApp = { slug: string; name: string; homepage: string; grade: string };

/** Two white bars either side of the centreline: touchdown zone paint. */
function Bars({ h = 54 }: { h?: number }) {
  return (
    <span aria-hidden className="flex w-full items-center justify-center gap-[24%]">
      {[0, 1].map((k) => <span key={k} className="w-[11%] bg-[#e9e8e3]/85" style={{ height: h }} />)}
    </span>
  );
}

export function GradeRunway({ apps }: { apps: GradedApp[] }) {
  const runway = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const stations = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const el = runway.current, p = plane.current;
    if (!el || !p) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, cur = TOP, target = TOP, last = -2;
    let centres: number[] = [], height = 0, len = 0;
    const measure = () => {
      const top = el.getBoundingClientRect().top;
      centres = stations.current.map((s) => (s ? s.getBoundingClientRect().top - top + s.offsetHeight / 2 : Infinity));
      height = el.offsetHeight;
      len = p.offsetHeight;
    };
    const aim = () => {
      const top = el.getBoundingClientRect().top;
      target = Math.min(Math.max(window.innerHeight * 0.5 - top - len / 2, TOP), height - len - END * 0.55);
    };
    const paint = () => {
      p.style.transform = `translate3d(-50%, ${cur}px, 0)`;
      const mid = cur + len * 0.55;
      let a = -1;
      centres.forEach((c, i) => { if (c <= mid + 40) a = i; });
      if (a !== last) { last = a; setActive(a); }
    };
    const tick = () => {
      const d = target - cur;
      cur = still || Math.abs(d) < 0.4 ? target : cur + d * 0.1;
      paint();
      raf = cur === target ? 0 : requestAnimationFrame(tick);
    };
    const onScroll = () => { aim(); if (!raf) raf = requestAnimationFrame(tick); };
    const onResize = () => { measure(); onScroll(); };
    measure(); aim(); cur = target; paint();
    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { ro.disconnect(); window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  const rows = (k: number) => `260px ${ZONES.map((z) => `${Math.round(z.gap * k)}px`).join(" ")} ${END}px`;
  const eRow = ZONES.length + 1;

  return (
    <section aria-labelledby="scale-title" className="relative overflow-clip bg-[#596638] pt-24 sm:pt-32">
      {/* The fields. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[url(/runway/field.webp)] bg-[length:380px]" />
      {/* The verge either side of the runway is kept watered and mown: greener, with faint mowing stripes. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-[min(1500px,180vw)] -translate-x-1/2 bg-[linear-gradient(90deg,transparent,rgb(84_138_46/0.55)_26%,rgb(92_150_50/0.62)_42%,rgb(92_150_50/0.62)_58%,rgb(84_138_46/0.55)_74%,transparent)] mix-blend-hard-light" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-[min(1100px,140vw)] -translate-x-1/2 bg-[repeating-linear-gradient(90deg,rgb(255_255_255/0.022)_0_46px,rgb(0_0_0/0.022)_46px_92px)] [mask-image:linear-gradient(90deg,transparent,#000_20%,#000_80%,transparent)]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(35%_14%_at_22%_34%,rgb(120_130_70/0.25),transparent),radial-gradient(40%_16%_at_78%_58%,rgb(40_34_20/0.22),transparent),radial-gradient(45%_12%_at_25%_80%,rgb(120_150_70/0.18),transparent)]" />

      <div className="relative mx-auto max-w-[1200px] px-4 sm:px-8">
        <header className="relative z-20 mx-auto max-w-[640px] text-center">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-label-3">The grade</span>
          <h2 id="scale-title" className="mt-4 font-serif text-[clamp(38px,5vw,64px)] font-normal leading-[1.02] tracking-[-0.03em] text-label">How long is the runway?</h2>
          <p className="mx-auto mt-5 max-w-[50ch] text-body text-label-2">
            Every guide lands on one grade. The highest blocker wins; an uncited review gate gives a range or no grade at all, never a guess.
          </p>
        </header>

        <div
          className="relative mt-10 grid grid-cols-[96px_1fr] gap-x-6 [grid-template-rows:var(--rows-phone)] lg:grid-cols-[1fr_320px_1fr] lg:gap-x-0 lg:[grid-template-rows:var(--rows)]"
          style={{ "--rows": rows(1), "--rows-phone": rows(0.74) } as CSSProperties}
        >
          {/* The crossing taxiway at E, closed: across the whole field, under the runway. */}
          <div aria-hidden className="relative col-[1/-1] self-center" style={{ gridRow: eRow }}>
            <div className="absolute -inset-x-[100vw] top-1/2 h-[118px] -translate-y-1/2 bg-[#4a4a48] bg-[url(/runway/asphalt.webp)] bg-[length:300px] shadow-[0_0_0_10px_rgb(122_120_112/0.9)]">
              <span className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-[repeating-linear-gradient(90deg,#d6a91c_0_40px,transparent_40px_64px)] opacity-80" />
              <span className="absolute inset-y-[6px] left-[calc(50%-260px)] hidden w-[5px] lg:block bg-[#d6a91c]/85 shadow-[9px_0_0_#d6a91c] lg:left-[calc(50%-300px)]" />
              <span className="absolute inset-y-[6px] right-[calc(50%-260px)] hidden w-[5px] lg:block bg-[#d6a91c]/85 shadow-[-9px_0_0_#d6a91c] lg:right-[calc(50%-300px)]" />
            </div>
            {/* Closed: yellow Xs on the taxiway, both sides. */}
            {["left-[calc(50%-420px)]", "right-[calc(50%-420px)]"].map((pos) => (
              <span key={pos} className={`absolute top-1/2 hidden h-[64px] w-[64px] -translate-y-1/2 lg:block ${pos}`}>
                <span className="absolute left-1/2 top-0 h-full w-[9px] -translate-x-1/2 rotate-45 bg-[#e3b52a]" />
                <span className="absolute left-1/2 top-0 h-full w-[9px] -translate-x-1/2 -rotate-45 bg-[#e3b52a]" />
              </span>
            ))}
          </div>

          {/* The runway, across every row. */}
          <div ref={runway} className="relative col-start-1 row-[1/-1] lg:col-start-2">
            <div aria-hidden className="absolute inset-0 overflow-hidden bg-[#7f7d76] bg-[url(/runway/concrete.webp)] bg-[length:260px]">
              {/* Asphalt between the shoulders; darker weathered strips along each side. */}
              <div className="absolute inset-y-0 left-[13%] right-[13%] bg-[#4b4b49] bg-[url(/runway/asphalt.webp)] bg-[length:300px]">
                <span className="absolute inset-y-0 left-0 w-[14%] bg-[linear-gradient(90deg,rgb(0_0_0/0.32),rgb(0_0_0/0.12))]" />
                <span className="absolute inset-y-0 right-0 w-[14%] bg-[linear-gradient(270deg,rgb(0_0_0/0.32),rgb(0_0_0/0.12))]" />
                <span className="absolute inset-y-0 left-1/2 w-[34%] -translate-x-1/2 bg-[linear-gradient(90deg,transparent,rgb(0_0_0/0.14),transparent)]" />
                {/* Edge lights: small fixtures just outside the edge lines, every 60px. */}
                <span className="absolute inset-y-0 -left-[7px] w-[6px] bg-[radial-gradient(circle,rgb(225_222_210/0.9)_0_1.6px,rgb(40_40_38/0.5)_2px,transparent_2.6px)] bg-[length:6px_60px]" />
                <span className="absolute inset-y-0 -right-[7px] w-[6px] bg-[radial-gradient(circle,rgb(225_222_210/0.9)_0_1.6px,rgb(40_40_38/0.5)_2px,transparent_2.6px)] bg-[length:6px_60px]" />
                {/* Fine transverse grooving, cut for drainage. */}
                <span className="absolute inset-0 bg-[repeating-linear-gradient(180deg,rgb(0_0_0/0.05)_0_1px,transparent_1px_5px)]" />
                {/* Edge lines. */}
                <span className="absolute inset-y-0 left-[3%] w-[2px] bg-[#e9e8e3]/85" />
                <span className="absolute inset-y-0 right-[3%] w-[2px] bg-[#e9e8e3]/85" />
                {/* Threshold, read by the pilot: piano keys and 18 (upside down to us). Far end: 36 and its keys. */}
                <span className="absolute inset-x-[8%] top-8 h-[120px] bg-[repeating-linear-gradient(90deg,#e9e8e3_0_8%,transparent_8%_14%)] opacity-85" />
                <span className="absolute left-1/2 top-[164px] -translate-x-1/2 rotate-180 font-sans text-[clamp(34px,4vw,54px)] font-semibold leading-none text-[#e9e8e3]/85">18</span>
                <span className="absolute bottom-[164px] left-1/2 -translate-x-1/2 font-sans text-[clamp(34px,4vw,54px)] font-semibold leading-none text-[#e9e8e3]/85">36</span>
                <span className="absolute inset-x-[8%] bottom-8 h-[120px] bg-[repeating-linear-gradient(90deg,#e9e8e3_0_8%,transparent_8%_14%)] opacity-85" />
                {/* Centreline. */}
                <span className="absolute bottom-[240px] left-1/2 top-[240px] w-[3px] -translate-x-1/2 bg-[repeating-linear-gradient(180deg,#e9e8e3_0_44px,transparent_44px_96px)] opacity-80" />
                {/* Rubber at touchdown. */}
                <span className="absolute inset-x-[22%] top-[300px] h-[620px] bg-[repeating-linear-gradient(90deg,rgb(0_0_0/0)_0_4px,rgb(0_0_0/0.22)_4px_7px,rgb(0_0_0/0)_7px_13px)] blur-[1.2px] [mask-image:linear-gradient(transparent,#000_20%,transparent)]" />
              </div>
              {/* Hold line across the runway at the start, as in the photo. */}
              <span className="absolute inset-x-[13%] top-[218px] h-[7px] bg-[repeating-linear-gradient(90deg,#d6a91c_0_18px,transparent_18px_24px)] opacity-90" />
            </div>

            {/* Touchdown paint at each station (always white: paint does not change). */}
            {ZONES.slice(0, 4).map((z, i) => (
              <div key={z.g} aria-hidden className="pointer-events-none absolute inset-x-[13%] -translate-y-1/2" style={{ top: `var(--st-${i}, -999px)` }}>
                <Bars />
              </div>
            ))}

            {/* The plane and its shadow: a low sun from the upper right throws it long, to the lower left. */}
            <div ref={plane} className="absolute left-1/2 top-0 z-[4] w-[112px] will-change-transform lg:w-[262px]" style={{ transform: `translate3d(-50%, ${TOP}px, 0)` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- decorative, pre-sized webp */}
              <img src="/plane/b737-shadow.webp" alt="" aria-hidden width={700} height={812} className="absolute -left-[24%] top-[30%] w-full opacity-[0.55]" />
              {/* eslint-disable-next-line @next/next/no-img-element -- decorative, pre-sized webp */}
              <img src="/plane/b737.webp" alt="" aria-hidden width={1400} height={1624} className="relative w-full" />
            </div>
          </div>

          {ZONES.map((z, i) => {
            const reached = i <= active;
            const left = i % 2 === 1;
            const here = apps.filter((a) => a.grade === z.g);
            return (
              <div
                key={z.g}
                ref={(el) => {
                  stations.current[i] = el;
                  if (el && runway.current) runway.current.style.setProperty(`--st-${i}`, `${el.offsetTop + el.offsetHeight / 2}px`);
                }}
                className={`relative z-10 col-start-2 flex items-center ${left ? "lg:col-start-1 lg:justify-end lg:pr-20" : "lg:col-start-3 lg:pl-20"} ${z.g === "E" ? "self-start -mt-16 lg:-mt-6" : ""}`}
                style={{ gridRow: i + 2 }}
              >
                {/* Leader line from the runway's edge to the annotation. */}
                <span aria-hidden className={`absolute top-1/2 hidden h-px w-16 bg-white/75 lg:block ${left ? "right-0" : "left-0"} ${z.g === "E" ? "!hidden" : ""}`}>
                  <span className={`absolute top-1/2 h-[7px] w-[7px] -translate-y-1/2 rounded-full border border-white bg-white/30 ${left ? "-right-1" : "-left-1"}`} />
                </span>

                {/* Frosted glass, as on macOS: the field blurs and saturates behind a dark, translucent pane with a lit top edge. */}
                <div className={`relative max-w-[400px] rounded-[22px] border border-white/[0.18] bg-[rgb(34_36_32/0.42)] bg-[image:linear-gradient(160deg,rgb(255_255_255/0.14),rgb(255_255_255/0.03)_45%)] p-6 shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_30px_60px_-24px_rgb(0_0_0/0.6)] backdrop-blur-[28px] backdrop-saturate-[1.15] transition-opacity duration-500 ease-out ${reached ? "opacity-100" : "opacity-60"} ${left ? "lg:text-right" : ""}`}>
                  <div className={`flex items-end gap-4 ${left ? "lg:flex-row-reverse" : ""}`}>
                    <span className="font-serif text-[72px] leading-[0.8] tracking-[-0.04em] text-white">{z.g}</span>
                    <div className="pb-1">
                      <div className={`flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-white/70 ${left ? "lg:justify-end" : ""}`}>
                        <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: z.tone }} />
                        Grade {z.g} · {i + 1} of {ZONES.length}
                      </div>
                      <h3 className="mt-1.5 font-serif text-[28px] leading-[1.05] tracking-[-0.02em] text-white">{z.label}</h3>
                    </div>
                  </div>
                  <p className="mt-4 text-body text-white/85 [text-shadow:0_1px_10px_rgb(0_0_0/0.45)]">{z.note}</p>
                  <ul className={`mt-4 flex flex-wrap gap-2 ${left ? "lg:justify-end" : ""}`} aria-label={`Apps graded ${z.g}`}>
                    {here.length === 0 ? (
                      <li className="font-mono text-[11px] text-white/60">No guide has this grade yet</li>
                    ) : (
                      here.map((a) => (
                        <li key={a.slug}>
                          <Link href={`/guides/${a.slug}`} className={`inline-flex h-8 items-center gap-2 rounded-full bg-white/90 pl-1 pr-3 text-caption font-medium text-label shadow-[0_6px_16px_-8px_rgb(0_0_0/0.5)] transition duration-150 ease-out hover:bg-white`}>
                            <AppLogo slug={a.slug} homepage={a.homepage} size={22} className="ring-0" />
                            {a.name.replace(/ \(.*\)$/, "")}
                          </Link>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cloud shadows drifting slowly over everything, plane included. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
        {[
          { top: "18%", w: 760, h: 420, d: "150s", delay: "-40s", o: 0.2 },
          { top: "47%", w: 980, h: 520, d: "190s", delay: "-120s", o: 0.16 },
          { top: "74%", w: 680, h: 380, d: "170s", delay: "-75s", o: 0.18 },
        ].map((c) => (
          <span key={c.top} className="cloud-shadow absolute left-0 rounded-[50%] bg-[#141a0c] blur-[60px] will-change-transform" style={{ top: c.top, width: c.w, height: c.h, opacity: c.o, "--drift": c.d, "--delay": c.delay } as CSSProperties} />
        ))}
      </div>
      {/* Photographic grade over the scene: warm low sun from the upper right, vignette, grain. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] bg-[radial-gradient(70%_40%_at_85%_10%,rgb(255_214_150/0.16),transparent_70%)] mix-blend-soft-light" />
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] bg-[radial-gradient(120%_60%_at_50%_50%,transparent_55%,rgb(20_16_8/0.35))]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] bg-[url(/runway/grain.webp)] bg-[length:256px] opacity-[0.22] mix-blend-overlay" />
      {/* The page fades into the photograph above and out of it below. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[6] h-[640px] bg-[linear-gradient(#f6f5f1_0%,#f6f5f1_42%,rgb(246_245_241/0.7)_64%,rgb(246_245_241/0))]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[6] h-[320px] bg-[linear-gradient(rgb(246_245_241/0),rgb(246_245_241/0.8)_60%,#f6f5f1)]" />
    </section>
  );
}
