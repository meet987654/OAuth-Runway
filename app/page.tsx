import { ArrowUpRight, ChevronRight, Plane } from "lucide-react";
import Link from "next/link";
import { HowItWorks } from "@/app/_components/HowItWorks";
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

export default async function Home() {
  const [library, recent] = await Promise.all([libraryGuides(), recentGenerated(24)]);
  return (
    <main id="main">
      {/* Hero: one image (sky, mountains, the Runway screen and the hills in front of it, public/hero/hero.webp).
          From sm up the headline and search sit in its sky and the image covers the section, anchored at the bottom
          so the screen and hills always show; on phones the text sits above it on the sky's colour and the image
          follows at its own aspect, so the screen is never cropped. The search is a GET form: works without JS. */}
      <section className="relative -mt-14 flex flex-col overflow-hidden bg-[linear-gradient(to_right,#64bcde,#6dc1e0_25%,#81c9e5_50%,#9cd6e9_75%,#b2e0ee)] pt-14 sm:block sm:h-[max(920px,60vw)] sm:bg-none">
        {/* Phones: blend the flat sky above into the top edge of the image. */}
        <div aria-hidden className="pointer-events-none relative order-2 -mb-24 h-24 bg-[linear-gradient(to_right,#64bcde,#6dc1e0_25%,#81c9e5_50%,#9cd6e9_75%,#b2e0ee)] [mask-image:linear-gradient(#000,transparent)] sm:hidden" style={{ zIndex: 1 }} />
        {/* eslint-disable-next-line @next/next/no-img-element -- a single decorative hero image */}
        <img
          src="/hero/hero.webp"
          alt=""
          aria-hidden
          width={3200}
          height={1801}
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
          <p className="text-body text-white/90 [text-shadow:0_1px_8px_rgb(0_0_0/0.25)]">Guides ready for:</p>
          <ul className="mx-auto mt-5 flex max-w-[960px] flex-wrap items-center justify-center gap-x-12 gap-y-4">
            {library.map((g) => (
              <li key={g.slug}>
                {/* White marks (public/logos/white, made from the official icons) with the name, as one wordmark. */}
                <Link href={`/guides/${g.slug}`} className="inline-flex items-center gap-2 text-[22px] font-semibold tracking-[-0.035em] text-white opacity-95 [filter:drop-shadow(0_1px_6px_rgb(0_0_0/0.18))] transition duration-150 ease-out hover:opacity-100">
                  {/* eslint-disable-next-line @next/next/no-img-element -- small static white logo */}
                  <img src={`/logos/white/${g.slug}.png`} alt="" aria-hidden className="h-6 w-auto" />
                  {g.app_name.replace(/ \(.*\)$/, "")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it works: three steps; hover a card or pick it in the bar to bring it forward (app/_components/HowItWorks.tsx). */}
      <section aria-labelledby="how-title" className="mx-auto max-w-[1200px] px-4 pb-8 pt-24 text-center sm:px-8 sm:pt-28">
        <p className="inline-flex items-center gap-2 rounded-full border border-hairline bg-card py-1 pl-1 pr-3 text-caption text-label-2 shadow-card">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-on-ink"><Plane size={11} strokeWidth={2} aria-hidden /></span>
          Built for teams shipping agent integrations
        </p>
        <h2 id="how-title" className="mx-auto mt-5 max-w-[20ch] font-serif text-[clamp(34px,4.6vw,54px)] font-normal leading-[1.08] tracking-[-0.03em] text-label">
          Runway turns scattered OAuth docs into <span className="text-label-3">cited</span> answers
        </h2>
        <HowItWorks apps={library.map((g) => ({ slug: g.slug, homepage: g.homepage }))} />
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
