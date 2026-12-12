"use client";
/** Live run screen: streams the agent's steps as a slim progress list with elapsed times, then one of the result states. */
import { ArrowRight, Circle, CircleCheck, CircleMinus, CircleX, Clock, LoaderCircle, SearchX, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FinalEvent } from "@/lib/ui/result";
import { resultHeadline } from "@/lib/ui/result";
import { streamRun } from "@/lib/ui/sse";
import { applyEvent, closeOut, initialItems, seconds, type Item } from "@/lib/ui/steps";
import { Banner, ButtonLink, Card, Chip, Dither, GradeBadge, ICON, PAGE_TITLE } from "./ui";

const STATUS: Record<Item["status"], { icon: ReactNode; text: string }> = {
  pending: { icon: <Circle {...ICON} className="text-label-3" />, text: "Waiting" },
  running: { icon: <LoaderCircle {...ICON} className="animate-spin text-accent" />, text: "Running" },
  done: { icon: <CircleCheck {...ICON} className="text-green" />, text: "Done" },
  warn: { icon: <TriangleAlert {...ICON} className="text-amber" />, text: "Done with warnings" },
  error: { icon: <CircleX {...ICON} className="text-red" />, text: "Failed" },
  skip: { icon: <CircleMinus {...ICON} className="text-label-3" />, text: "Skipped" },
};

/** The marker lib/ui/steps.ts puts on warning notes (not displayed: the warning icon is). */
const WARN = "\u26a0";

const ms = (s: number) => `${Math.round(s * 1000).toLocaleString("en-US")} ms`;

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
      {/* Wave art moves while the agent works and settles when it finishes. */}
      <div className="ticks mb-6 p-1.5">
        <div className="relative h-28 overflow-hidden rounded-[20px] border border-hairline bg-card shadow-card">
          <Dither variant="wave" animate={!final} cell={3} tone={final ? "quiet" : "accent"} className="absolute inset-0" />
          <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 py-2.5">
            <span className="rounded-full bg-card/85 px-2.5 py-0.5 font-mono text-[11px] text-label-2 shadow-card backdrop-blur">{!final ? "Agent running" : "slug" in final ? "Run complete" : "busy" in final ? "Nothing run" : "Stopped"}</span>
            <span className="rounded-full bg-card/85 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-label-2 shadow-card backdrop-blur" aria-live="off">{final ? `finished in ${total} s` : `t+${total} s`}</span>
          </div>
        </div>
      </div>
      <Chip>Live lookup</Chip>
      <h1 className={`mt-4 min-w-0 [overflow-wrap:anywhere] ${PAGE_TITLE}`}>“{query}”</h1>
      <p className="mt-2 text-body text-label-2">
        The agent reads only official pages, probes OAuth endpoints with a dummy client, and never logs in or submits anything.
      </p>

      {final && <div className="mt-6"><Result final={final} resolveNote={resolveNote} query={query} /></div>}

      <Card className="mt-6">
        <ol aria-label="Agent steps" className="divide-y divide-separator">
          {items.map((it) => {
            const s = seconds(it, now);
            const sub = it.id.startsWith("extract:");
            const warnings = it.notes.filter((n) => n.startsWith(WARN) && n !== `${WARN} ${it.detail}`).map((n) => n.slice(WARN.length).trim());
            return (
              <li key={it.id} className={`flex gap-3 py-2.5 pr-4 ${sub ? "pl-10" : "pl-4"}`}>
                <span className="mt-px flex shrink-0" role="img" aria-label={STATUS[it.status].text}>{STATUS[it.status].icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className={`text-body ${it.status === "pending" ? "text-label-2" : "font-medium text-label"}`}>{it.label}</span>
                    {s !== null && <span className="shrink-0 font-mono text-caption tabular-nums text-label-2">{ms(s)}</span>}
                  </div>
                  {it.detail && <div className="mt-0.5 text-caption text-label-2 [overflow-wrap:anywhere]">{it.detail}</div>}
                  {warnings.map((n, i) => (
                    <div key={i} className="mt-0.5 flex gap-1 text-caption text-amber [overflow-wrap:anywhere]">{n}</div>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}

/** Result states on the run screen. Guide results link to the guide page (which shows unknowns and the email). */
function Result({ final, resolveNote, query }: { final: FinalEvent; resolveNote: string; query: string }) {
  if ("slug" in final) {
    const range = final.grade_range?.match(/^([A-E])(?:–([A-E]))?/);
    return (
      <Card className="flex flex-wrap items-center gap-4 p-4">
        <GradeBadge grade={final.grade} range={range ? { min: range[1]!, max: range[2] ?? range[1]! } : undefined} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="text-h2 font-semibold text-label">{resultHeadline(final)}</div>
          <p className="mt-1 text-body text-label-2">
            {final.cached ? "Served from a guide made in the last 24 hours." : final.grade_range || final.not_graded ? "The guide lists what's unknown and has an email to the provider." : "Every claim is tagged with its evidence."}
            {final.partial ? " Partial: some parts are missing, not guessed." : ""}
          </p>
        </div>
        <ButtonLink href={`/guides/${final.slug}`} variant="primary" size="md">Open the guide <ArrowRight {...ICON} /></ButtonLink>
      </Card>
    );
  }
  if ("busy" in final) {
    return (
      <Banner
        tone="red"
        icon={Clock}
        title={final.message}
        role="status"
        actions={final.guides.length > 0 ? final.guides.map((g) => <ButtonLink key={g.slug} href={`/guides/${g.slug}`}>{g.app_name}</ButtonLink>) : undefined}
      >
        <p className="text-label-2">This demo runs on free model and search tiers. Starting now would fail halfway, so nothing was run and nothing was saved.{final.guides.length > 0 ? " Meanwhile, existing guides:" : ""}</p>
      </Banner>
    );
  }
  if ("error" in final && final.not_found) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2">
          <SearchX {...ICON} className="text-label-2" />
          <h2 className="text-h3 font-semibold text-label">Couldn&apos;t identify this app</h2>
        </div>
        <p className="mt-1.5 text-body text-label-2">
          We couldn&apos;t match “{query}” to a real product with an official website, so the agent stopped before searching. Nothing was guessed.
        </p>
        {resolveNote && <p className="mt-3 rounded-[8px] bg-fill px-3 py-2 font-mono text-caption text-label-2 [overflow-wrap:anywhere]">Agent: {resolveNote}</p>}
        <ul className="mt-3 list-disc space-y-1 pl-5 text-body text-label marker:text-label-3">
          <li>Check the spelling, or use the product&apos;s full name.</li>
          <li>Try its website instead, e.g. <code className="rounded-[4px] bg-fill px-1 font-mono">pipedrive.com</code>.</li>
          <li>Or browse the <Link href="/" className="text-link hover:underline">library</Link> (AI-assisted check).</li>
        </ul>
      </Card>
    );
  }
  const msg = "failed" in final ? `${final.message}${final.reason ? `: ${final.reason}` : ""}` : final.error;
  return (
    <Banner tone="red" icon={CircleX} title={resultHeadline(final)} role="alert">
      <p className="font-mono text-caption">{msg}</p>
    </Banner>
  );
}
