import { ArrowUpRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Dither, Empty, GradeBadge, Group, ICON, SearchField } from "@/app/_components/ui";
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
  { n: "01", title: "Resolve", text: "The app name becomes its official domains, docs hosts and console. Unknown apps stop here: nothing is guessed." },
  { n: "02", title: "Read and probe", text: "Only official pages are read. OAuth endpoints are probed with a dummy client; that is the only tested evidence." },
  { n: "03", title: "Grade", text: "Deterministic code turns cited fields into A–E and two clocks. The model never writes the grade." },
] as const;

export default async function Home() {
  const [library, recent] = await Promise.all([libraryGuides(), recentGenerated(24)]);
  return (
    <main id="main">
      {/* Hero: the pitch and a Spotlight-style search (a GET form: works without JavaScript), with the runway art. */}
      <section className="relative overflow-hidden border-b border-hairline">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-16 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-24 lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-hairline bg-card py-1 pl-2 pr-3 text-caption text-label-2 shadow-card">
              <span aria-hidden className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
              </span>
              OAuth readiness for AI agents
            </p>
            <h1 className="mt-6 max-w-[14ch] text-display font-semibold text-label">
              Know the runway before you build.
            </h1>
            <p className="mt-6 max-w-[52ch] text-[17px] leading-[26px] text-label-2">
              Name an app. See how long until your agent&apos;s users can connect it over OAuth, what blocks them, and the evidence behind every claim.
            </p>
            <div className="mt-8 max-w-[560px]">
              <SearchField size="lg" />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2">
              <span className="eyebrow mr-1">Try</span>
              {library.slice(0, 5).map((g) => (
                <Link key={g.slug} href={`/guides/${g.slug}`} className="inline-flex h-7 items-center rounded-full border border-hairline bg-card px-3 text-caption font-medium text-label-2 transition duration-150 ease-out hover:border-label-3 hover:text-label">
                  {g.app_name}
                </Link>
              ))}
            </div>
            <p className="mt-4 text-caption text-label-3">Library apps open instantly. Anything else runs the agent live, in about 1–2 minutes.</p>
          </div>

          <figure>
            <div className="ticks p-2">
            <div className="relative aspect-[5/4] overflow-hidden rounded-[14px] border border-hairline bg-card shadow-window">
              <Dither variant="runway" animate cell={3} className="absolute inset-0" />
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-4">
                <span className="eyebrow rounded-[6px] bg-card/80 px-2 py-1 backdrop-blur">Fig. 01 / Approach</span>
                <span className="eyebrow rounded-[6px] bg-card/80 px-2 py-1 backdrop-blur">8×8 Bayer</span>
              </div>
            </div>
            </div>
            <figcaption className="mt-2 flex items-center justify-between gap-3 px-3">
              <span className="eyebrow">Time to first connection → time to production</span>
              <span className="eyebrow text-accent">Live</span>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* How it works + the grade scale */}
      <section aria-label="How it works" className="border-b border-hairline">
        <div className="mx-auto grid max-w-[1200px] sm:grid-cols-3">
          {HOW.map((h, i) => (
            <div key={h.n} className={`px-4 py-10 sm:px-8 ${i > 0 ? "border-t border-hairline sm:border-l sm:border-t-0" : ""}`}>
              <div className="eyebrow text-accent">{h.n}</div>
              <h2 className="mt-3 text-h3 font-semibold text-label">{h.title}</h2>
              <p className="mt-2 text-body text-label-2">{h.text}</p>
            </div>
          ))}
        </div>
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
                        <GradeBadge size="sm" grade={s.kind === "grade" ? s.grade.grade : undefined} range={s.kind === "range" ? s.range : undefined} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-label">{g.app_name}</span>
                            {s.partial && <Badge tone="amber">Partial</Badge>}
                          </div>
                          <div className="truncate text-caption text-label-2">
                            {s.kind === "grade" ? s.grade.reason : s.kind === "range" ? s.range.label : s.message}
                          </div>
                        </div>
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
