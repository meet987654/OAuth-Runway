"use client";
/** Live run screen: streams the agent's steps as a checklist with times, then shows one of the result states. */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FinalEvent } from "@/lib/ui/result";
import { resultHeadline } from "@/lib/ui/result";
import { streamRun } from "@/lib/ui/sse";
import { applyEvent, closeOut, initialItems, seconds, type Item } from "@/lib/ui/steps";
import { GradeTile } from "./ui";

const ICON: Record<Item["status"], React.ReactNode> = {
  pending: <span className="h-4 w-4 rounded-full border-2 border-zinc-200" />,
  running: <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900" />,
  done: <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-[10px] text-white">✓</span>,
  warn: <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] text-white">!</span>,
  error: <span className="flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] text-white">✕</span>,
  skip: <span className="flex h-4 w-4 items-center justify-center rounded-full bg-zinc-200 text-[10px] text-zinc-500">–</span>,
};

export function LiveRun({ query }: { query: string }) {
  const [items, setItems] = useState<Item[]>(initialItems);
  const [final, setFinal] = useState<FinalEvent | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [resolveNote, setResolveNote] = useState("");
  const started = useRef(false);
  const t0 = useRef(Date.now());

  useEffect(() => {
    if (started.current) return; // React dev mode mounts twice; run once
    started.current = true;
    const tick = setInterval(() => setNow(Date.now()), 250);
    streamRun(query, {
      onStep: (e) => {
        if (e.step === "resolve") setResolveNote(e.detail);
        setItems((cur) => applyEvent(cur, e, Date.now()));
      },
    })
      .catch((e: Error) => ({ error: e.message }) as FinalEvent)
      .then((f) => {
        const outcome = "slug" in f ? "guide" : "error" in f && f.not_found ? "not_found" : "failed"; // busy: nothing ran
        setItems((cur) => closeOut(cur, Date.now(), outcome));
        setFinal(f);
        clearInterval(tick);
        setNow(Date.now());
      });
    return () => clearInterval(tick);
  }, [query]);

  const total = ((now - t0.current) / 1000).toFixed(0);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold text-zinc-900">“{query}”</h1>
        <span className="text-sm tabular-nums text-zinc-500">{final ? `finished in ${total} s` : `${total} s`}</span>
      </div>
      <p className="mt-1 text-sm text-zinc-500">
        The agent reads only official pages, probes OAuth endpoints with a dummy client, and never logs in or submits anything.
      </p>

      {final && <Result final={final} resolveNote={resolveNote} query={query} />}

      <ol className="mt-6 divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white">
        {items.map((it) => {
          const s = seconds(it, now);
          return (
            <li key={it.id} className={`flex gap-3 px-4 py-2.5 ${it.status === "pending" ? "text-zinc-400" : "text-zinc-900"}`}>
              <span className="mt-0.5 flex shrink-0">{ICON[it.status]}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{it.label}</span>
                  {s !== null && <span className="shrink-0 text-xs tabular-nums text-zinc-500">{s.toFixed(1)} s</span>}
                </div>
                {it.detail && <div className="mt-0.5 break-words text-xs text-zinc-500">{it.detail}</div>}
                {it.notes.filter((n) => n.startsWith("⚠") && n !== `⚠ ${it.detail}`).map((n, i) => (
                  <div key={i} className="mt-0.5 break-words text-xs text-amber-700">{n}</div>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Result states on the run screen. 1–4 link to the guide page (which shows unknowns and the email); 5 is "couldn't identify". */
function Result({ final, resolveNote, query }: { final: FinalEvent; resolveNote: string; query: string }) {
  if ("slug" in final) {
    const range = final.grade_range?.match(/^([A-E])(?:–([A-E]))?/);
    return (
      <div className="mt-6 flex flex-wrap items-center gap-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
        <GradeTile grade={final.grade} range={range ? { min: range[1]!, max: range[2] ?? range[1]! } : undefined} />
        <div className="min-w-0 flex-1">
          <div className="text-lg font-semibold text-zinc-900">{resultHeadline(final)}</div>
          <div className="text-sm text-zinc-600">
            {final.cached ? "Served from a guide made in the last 24 hours." : final.grade_range || final.not_graded ? "The guide lists what's unknown and has an email to the provider." : "Every claim is tagged with its evidence."}
            {final.partial ? " Partial: some parts are missing, not guessed." : ""}
          </div>
        </div>
        <Link href={`/guides/${final.slug}`} className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">Open the guide →</Link>
      </div>
    );
  }
  if ("busy" in final) {
    return (
      <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="text-lg font-semibold text-zinc-900">{final.message}</div>
        <p className="mt-1 text-sm text-zinc-600">
          This demo runs on free model and search tiers. Starting now would fail halfway, so nothing was run and nothing was saved.
        </p>
        {final.guides.length > 0 && (
          <>
            <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Meanwhile, existing guides</div>
            <ul className="mt-2 flex flex-wrap gap-2">
              {final.guides.map((g) => (
                <li key={g.slug}><Link href={`/guides/${g.slug}`} className="inline-block rounded-md border border-zinc-300 px-2.5 py-1 text-sm hover:bg-zinc-50">{g.app_name}</Link></li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }
  if ("error" in final && final.not_found) {
    return (
      <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="text-lg font-semibold text-zinc-900">Couldn&apos;t identify this app</div>
        <p className="mt-1 text-sm text-zinc-600">
          We couldn&apos;t match “{query}” to a real product with an official website, so the agent stopped before searching. Nothing was guessed.
        </p>
        {resolveNote && <p className="mt-2 rounded-md bg-zinc-50 p-2 text-xs text-zinc-500">Agent: {resolveNote}</p>}
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-zinc-700">
          <li>Check the spelling, or use the product&apos;s full name.</li>
          <li>Try its website instead, e.g. <code className="rounded bg-zinc-100 px-1">pipedrive.com</code>.</li>
          <li>Or browse the <Link href="/" className="underline">hand-checked library</Link>.</li>
        </ul>
      </div>
    );
  }
  const msg = "failed" in final ? `${final.message}${final.reason ? `: ${final.reason}` : ""}` : final.error;
  return (
    <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
      <div className="font-semibold">{resultHeadline(final)}</div>
      <p className="mt-1 break-words">{msg}</p>
    </div>
  );
}
