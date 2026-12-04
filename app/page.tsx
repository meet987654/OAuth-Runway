import Link from "next/link";
import { GradeTile } from "@/app/_components/ui";
import { libraryGuides, recentGenerated } from "@/lib/guides";
import { guideState } from "@/lib/ui/view";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [library, recent] = await Promise.all([libraryGuides(), recentGenerated(8)]);
  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-10 sm:px-6">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900">OAuth Runway</h1>
        <p className="mt-2 text-zinc-600">
          How long until your agent&apos;s users can connect an app: time to your first connection, time until <i>any</i> user can, and what blocks you. Every claim is tested,
          sourced with a quote, or marked uncertain.
        </p>
      </header>

      {/* GET form: works without JavaScript; the run screen streams the agent's steps. */}
      <form action="/run" method="get" className="mt-6 flex max-w-2xl gap-2">
        <input
          name="q"
          required
          minLength={2}
          maxLength={80}
          autoComplete="off"
          placeholder="Look up an app by name or website"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm shadow-sm outline-none placeholder:text-zinc-400 focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
        />
        <button className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700">Look up</button>
      </form>
      <p className="mt-2 text-xs text-zinc-500">Apps in the library open instantly. Anything else runs the agent live (about 1–2 minutes).</p>

      <section className="mt-10">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Library · hand-checked</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {library.map((g) => {
            const s = guideState(g);
            const r = s.kind === "grade" ? s.grade : null;
            return (
              <Link key={g.slug} href={`/guides/${g.slug}`} className="group rounded-xl border border-zinc-200 bg-white p-4 transition hover:border-zinc-400 hover:shadow-sm">
                <div className="flex items-start gap-3">
                  <GradeTile grade={r?.grade} size="sm" />
                  <div className="min-w-0">
                    <div className="font-semibold text-zinc-900 group-hover:underline">{g.app_name}</div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-zinc-600">{r?.reason}</div>
                  </div>
                </div>
                {r && (
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div><dt className="text-zinc-400">First connection</dt><dd className="font-medium text-zinc-800">{r.time_to_first_connection.label}</dd></div>
                    <div><dt className="text-zinc-400">Production</dt><dd className="font-medium text-zinc-800">{r.time_to_production.label}</dd></div>
                  </dl>
                )}
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Recent live runs</h2>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">None yet. Look up an app above.</p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white">
            {recent.map(({ guide: g, slug, created_at }) => {
              const s = guideState(g);
              return (
                <li key={slug}>
                  <Link href={`/guides/${slug}`} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50">
                    <GradeTile size="sm" grade={s.kind === "grade" ? s.grade.grade : undefined} range={s.kind === "range" ? s.range : undefined} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-zinc-900">{g.app_name}</div>
                      <div className="truncate text-xs text-zinc-500">
                        {s.kind === "grade" ? s.grade.reason : s.kind === "range" ? s.range.label : s.message}
                        {s.partial ? " · partial" : ""}
                      </div>
                    </div>
                    <time className="shrink-0 text-xs text-zinc-400">{new Date(created_at).toISOString().slice(0, 10)}</time>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
