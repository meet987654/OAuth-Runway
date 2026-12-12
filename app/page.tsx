import { ArrowRight, ArrowUpRight, ChevronRight, Diamond, Gauge, Globe, Plane, ScanSearch } from "lucide-react";
import Link from "next/link";
import { AppLogo, Badge, Card, Dither, Empty, GradeBadge, Group, ICON, SearchField } from "@/app/_components/ui";
import { libraryGuides, recentGenerated } from "@/lib/guides";
import { guideState } from "@/lib/ui/view";

export const dynamic = "force-dynamic";

/** What each grade level means, in the words lib/grade.ts uses for its reasons. */
const SCALE = [
  { g: "A", label: "Self-serve", note: "No review step" },
  { g: "B", label: "Light gate", note: "Admin consent or optional review" },
  { g: "C", label: "Review", note: "Provider review before production" },
  { g: "D", label: "Heavy review", note: "Security assessment, partner or paid tier" },
  { g: "E", label: "Closed", note: "No public OAuth" },
] as const;

const HOW = [
  { n: "01", icon: Globe, title: "Resolve", text: "The app name becomes its official domains, docs hosts and console. Unknown apps stop here: nothing is guessed.", points: ["Official domains only", "No guess for unknown apps"] },
  { n: "02", icon: ScanSearch, title: "Read and probe", text: "Only official pages are read. OAuth endpoints are probed with a dummy client; that is the only tested evidence.", points: [] },
  { n: "03", icon: Gauge, title: "Grade", text: "Deterministic code turns cited fields into A–E and two clocks. The model never writes the grade.", points: ["A–E from cited fields", "First connection and production"] },
] as const;

export default async function Home() {
  const [library, recent] = await Promise.all([libraryGuides(), recentGenerated(24)]);
  return (
    <main id="main">
      {/* Hero: one image (sky, mountains, the Runway screen and the hills in front of it, public/hero/hero.webp).
          From sm up the headline and search sit in its sky and the image covers the section, anchored at the bottom
          so the screen and hills always show; on phones the text sits above it on the sky's colour and the image
          follows at its own aspect, so the screen is never cropped. The search is a GET form: works without JS. */}
      <section className="relative -mt-14 flex flex-col overflow-hidden bg-[#52b9f6] pt-14 sm:block sm:h-[max(880px,60vw)] sm:bg-transparent">
        {/* Phones: blend the flat sky above into the top edge of the image. */}
        <div aria-hidden className="pointer-events-none relative order-2 -mb-24 h-24 bg-[linear-gradient(#52b9f6,rgb(82_185_246/0))] sm:hidden" style={{ zIndex: 1 }} />
        {/* eslint-disable-next-line @next/next/no-img-element -- a single decorative hero image */}
        <img
          src="/hero/hero.webp"
          alt=""
          aria-hidden
          width={2560}
          height={1441}
          fetchPriority="high"
          className="relative order-2 block w-full sm:absolute sm:inset-0 sm:h-full sm:object-cover sm:object-bottom"
        />
        <div className="relative z-10 order-1 mx-auto flex w-full max-w-[1200px] flex-col items-center px-4 pb-8 pt-8 text-center sm:px-8 sm:pb-0 sm:pt-10">
          <p className="inline-flex items-center gap-2 rounded-full bg-card/85 p-1 pr-3 text-caption text-label-2 shadow-card ring-1 ring-hairline backdrop-blur">
            <span className="rounded-full bg-ink px-2.5 py-0.5 font-medium text-on-ink">For AI agents</span>
            <span className="font-mono text-[11px] tracking-[0.02em]">OAuth readiness, with evidence</span>
          </p>
          <h1 className="mt-5 font-serif text-[clamp(42px,5.4vw,72px)] font-normal leading-[1] tracking-[-0.035em] text-label">
            Know the runway.<br />Then build.
          </h1>
          <p className="mt-4 max-w-[48ch] text-[15px] leading-[22px] text-label">
            Name an app. See how long until your agent&apos;s users can connect it, what blocks them, and the source behind every claim.
          </p>
          <div className="mt-6 w-full max-w-[440px] text-left">
            <SearchField size="lg" />
          </div>
        </div>

        <div className="relative z-30 order-3 bg-[#4f8a1c] px-4 py-6 text-center sm:absolute sm:inset-x-0 sm:bottom-[4%] sm:bg-transparent sm:py-0">
          <p className="text-body text-white/90 [text-shadow:0_1px_8px_rgb(0_0_0/0.3)]">Guides ready for</p>
          <ul className="mx-auto mt-4 flex max-w-[900px] flex-wrap items-center justify-center gap-x-10 gap-y-3">
            {library.map((g) => (
              <li key={g.slug}>
                <Link href={`/guides/${g.slug}`} className="inline-flex items-center gap-2.5 text-[20px] font-semibold tracking-[-0.03em] text-white [text-shadow:0_1px_10px_rgb(0_0_0/0.3)] transition duration-150 ease-out hover:opacity-80">
                  <AppLogo slug={g.slug} homepage={g.homepage} size={28} className="shadow-pop ring-0" />
                  {g.app_name.replace(/ \(.*\)$/, "")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it works: three steps, the middle one (where the evidence comes from) in ink. */}
      <section aria-labelledby="how-title" className="mx-auto max-w-[1200px] px-4 pb-8 pt-24 text-center sm:px-8 sm:pt-28">
        <p className="inline-flex items-center gap-2 rounded-full border border-hairline bg-card py-1 pl-1 pr-3 text-caption text-label-2 shadow-card">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-on-ink"><Plane size={11} strokeWidth={2} aria-hidden /></span>
          Built for teams shipping agent integrations
        </p>
        <h2 id="how-title" className="mx-auto mt-5 max-w-[20ch] font-serif text-[clamp(34px,4.6vw,54px)] font-normal leading-[1.08] tracking-[-0.03em] text-label">
          Runway turns scattered OAuth docs into <span className="text-label-3">cited</span> answers
        </h2>
        <nav aria-label="Steps" className="mt-7 inline-flex flex-wrap justify-center gap-1 rounded-[12px] border border-hairline bg-card p-1 shadow-card">
          {HOW.map((h, i) => (
            <a key={h.n} href={`#step-${h.n}`} className={`inline-flex h-8 items-center gap-2 rounded-[9px] pl-1 pr-3 text-caption font-medium transition duration-150 ease-out ${i === 1 ? "bg-ink text-on-ink" : "text-label-2 hover:bg-fill hover:text-label"}`}>
              <span className={`grid h-6 w-6 place-items-center rounded-[7px] ${i === 1 ? "bg-on-ink/15" : "bg-fill-2"}`}><h.icon size={13} strokeWidth={1.75} aria-hidden /></span>
              {h.title}
            </a>
          ))}
        </nav>

        <ol className="mt-10 grid items-start gap-5 text-left lg:grid-cols-[1fr_1.3fr_1fr]">
          {HOW.map((h, i) =>
            i === 1 ? (
              <li key={h.n} id={`step-${h.n}`} className="scroll-mt-24 rounded-[20px] border border-hairline bg-card p-2 shadow-window">
                <div className="flex min-h-[260px] flex-col rounded-[14px] bg-ink p-7 text-on-ink">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-on-ink text-ink shadow-pop"><h.icon size={18} strokeWidth={1.75} aria-hidden /></span>
                  <h3 className="mt-auto pt-10 text-[24px] font-medium leading-[30px] tracking-[-0.02em]">{h.title}</h3>
                  <p className="mt-3 max-w-[44ch] text-body opacity-75">{h.text}</p>
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-3 text-caption">
                  <span className="inline-flex items-center gap-2.5 text-label-2">
                    <span className="flex -space-x-1.5">{library.map((g) => <AppLogo key={g.slug} slug={g.slug} homepage={g.homepage} size={22} className="ring-2 ring-card" />)}</span>
                    {library.length} library guides, every field cited
                  </span>
                  <Link href="/report" className="inline-flex items-center gap-1 font-medium text-label hover:text-link">Learn more <ArrowRight size={14} strokeWidth={1.75} aria-hidden /></Link>
                </div>
              </li>
            ) : (
              <li key={h.n} id={`step-${h.n}`} className="flex scroll-mt-24 flex-col rounded-[20px] border border-hairline bg-card p-6 shadow-card lg:mt-6">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-card text-label shadow-pop ring-1 ring-hairline"><h.icon size={18} strokeWidth={1.75} aria-hidden /></span>
                <h3 className="mt-8 text-[22px] font-medium leading-[28px] tracking-[-0.02em] text-label">{h.title}</h3>
                <p className="mt-3 text-body text-label-2">{h.text}</p>
                <ul className="mt-5 space-y-2">
                  {h.points.map((p) => (
                    <li key={p} className="flex items-center gap-2 text-body text-label"><Diamond size={12} strokeWidth={2} aria-hidden className="text-accent" />{p}</li>
                  ))}
                </ul>
                <Link href="/report" className="mt-6 inline-flex items-center gap-1 self-end text-caption font-medium text-label hover:text-link">Learn more <ArrowRight size={14} strokeWidth={1.75} aria-hidden /></Link>
              </li>
            ),
          )}
        </ol>
      </section>

      <div className="mx-auto max-w-[1200px] space-y-16 px-4 py-16 sm:px-8">
        <section aria-labelledby="scale-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="eyebrow">The grade</div>
              <h2 id="scale-title" className="mt-1.5 text-h2 font-semibold text-label">From self-serve to closed</h2>
            </div>
            <p className="max-w-[46ch] text-caption text-label-2">The highest blocker wins. An uncited review gate gives a range, or no grade at all, never a guess.</p>
          </div>
          <ol className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-hairline bg-hairline sm:grid-cols-5">
            {SCALE.map((s) => (
              <li key={s.g} className="flex flex-col items-start gap-3 bg-card p-4">
                <GradeBadge grade={s.g} />
                <div>
                  <div className="text-body font-medium text-label">{s.label}</div>
                  <div className="mt-0.5 text-caption text-label-2">{s.note}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <Group id="library" index="Library" title="Ready to read" caption="Library guides, AI-assisted check">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {library.map((g) => {
              const s = guideState(g);
              const r = s.kind === "grade" ? s.grade : null;
              return (
                <li key={g.slug}>
                  <Link
                    href={`/guides/${g.slug}`}
                    className="group relative flex h-full flex-col overflow-hidden rounded-[14px] border border-hairline bg-card p-5 shadow-card transition duration-200 ease-out hover:-translate-y-0.5 hover:border-label-3 hover:shadow-pop"
                  >
                    <Dither variant="field" seed={g.slug} cell={3} tone="quiet" className="pointer-events-none absolute inset-x-0 top-0 h-16 opacity-30 [mask-image:linear-gradient(to_bottom,#000,transparent)] transition-opacity duration-200 group-hover:opacity-60" />
                    <div className="relative flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <AppLogo slug={g.slug} homepage={g.homepage} size={36} className="mb-3 shadow-card" />
                        <div className="text-h3 font-semibold text-label">{g.app_name}</div>
                        <p className="mt-1.5 line-clamp-2 min-h-[32px] text-caption text-label-2">{r?.reason}</p>
                      </div>
                      <GradeBadge grade={r?.grade} />
                    </div>
                    {r && (
                      <dl className="relative mt-5 grid grid-cols-2 gap-3 border-t border-dashed border-hairline pt-4">
                        <div>
                          <dt className="eyebrow">First connection</dt>
                          <dd className="mt-1 text-body font-medium tabular-nums text-label">{r.time_to_first_connection.label}</dd>
                        </div>
                        <div>
                          <dt className="eyebrow">Production</dt>
                          <dd className="mt-1 text-body font-medium tabular-nums text-label">{r.time_to_production.label}</dd>
                        </div>
                      </dl>
                    )}
                    <ArrowUpRight {...ICON} className="absolute bottom-5 right-5 text-label-3 opacity-0 transition duration-200 ease-out group-hover:opacity-100" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Group>

        <Group id="generated" index="Agent runs" title="Generated by the agent" caption="Latest version of each guide">
          <Card>
            {recent.length === 0 ? (
              <Empty>None yet. Look up an app above.</Empty>
            ) : (
              <ul className="divide-y divide-separator">
                {recent.map(({ guide: g, slug, created_at }) => {
                  const s = guideState(g);
                  return (
                    <li key={slug}>
                      <Link href={`/guides/${slug}`} className="flex items-center gap-3 px-4 py-3 transition duration-150 ease-out first:rounded-t-[12px] last:rounded-b-[12px] hover:bg-fill">
                        <AppLogo slug={slug} homepage={g.homepage} size={28} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-label">{g.app_name}</span>
                            {s.partial && <Badge tone="amber">Partial</Badge>}
                          </div>
                          <div className="truncate text-caption text-label-2">
                            {s.kind === "grade" ? s.grade.reason : s.kind === "range" ? s.range.label : s.message}
                          </div>
                        </div>
                        <GradeBadge size="sm" grade={s.kind === "grade" ? s.grade.grade : undefined} range={s.kind === "range" ? s.range : undefined} />
                        <time dateTime={new Date(created_at).toISOString()} className="hidden shrink-0 font-mono text-caption text-label-3 min-[420px]:block">
                          {new Date(created_at).toISOString().slice(0, 10)}
                        </time>
                        <ChevronRight {...ICON} className="shrink-0 text-label-3" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </Group>
      </div>
    </main>
  );
}
