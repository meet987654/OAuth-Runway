import Link from "next/link";
import { redirect } from "next/navigation";
import { LiveRun } from "@/app/_components/LiveRun";
import { libraryGuides } from "@/lib/guides";

export const dynamic = "force-dynamic";

const norm = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[^a-z0-9]+/g, "");

export default async function RunPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  if (q.length < 2) redirect("/");
  // A library app opens its hand-checked guide instead of running the agent.
  const lib = (await libraryGuides()).find((g) => [g.slug, g.app_name, g.app_name.replace(/\s*\(.*\)$/, ""), g.homepage].some((x) => norm(x) === norm(q) || norm(x).startsWith(norm(q) + "com")));
  if (lib) redirect(`/guides/${lib.slug}`);
  return (
    <main className="mx-auto max-w-2xl px-4 pb-24 pt-6 sm:px-6">
      <nav className="mb-6 text-sm">
        <Link href="/" className="text-zinc-500 hover:text-zinc-900">← OAuth Runway</Link>
      </nav>
      <LiveRun query={q} />
    </main>
  );
}
