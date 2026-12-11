import { Info, TriangleAlert } from "lucide-react";
import type { Block, Doc } from "@/lib/report/doc";
import type { Tile } from "@/lib/report/tiles";
import { Banner, Card, Dither, StatGrid, StatTile, Table } from "./ui";

/** Renders the shared report document model (used by /report and /ops): server-rendered, same text as the Markdown. */
function BlockView({ b, first, last }: { b: Block; first: boolean; last: boolean }) {
  const pad = `px-4 ${first ? "pt-3" : "pt-2"} ${last ? "pb-3" : "pb-2"}`;
  switch (b.kind) {
    case "p": return <p className={`${pad} text-body text-label [overflow-wrap:anywhere]`}>{b.text}</p>;
    case "note": return <div className={pad}><p className="rounded-[8px] bg-fill px-3 py-2 text-body text-label-2 [overflow-wrap:anywhere]">{b.text}</p></div>;
    case "link": return <p className={`${pad} text-body`}><a className="text-link hover:underline" href={b.href}>{b.text}</a></p>;
    case "list":
      return (
        <ul className={`${pad} list-disc space-y-1 pl-8 text-body text-label marker:text-label-3`}>
          {b.items.map((i, k) => <li key={k} className="[overflow-wrap:anywhere]">{i}</li>)}
        </ul>
      );
    case "table":
      return <div className={`${first ? "" : "border-t border-separator"} ${last ? "" : "border-b border-separator"} my-1 first:mt-0 last:mb-0`}><Table head={b.head} rows={b.rows} /></div>;
  }
}

export function DocView({ doc, tiles }: { doc: Doc; tiles?: Tile[] }) {
  // The first intro note is the page's key caveat (e.g. "AI-assisted check, not verified by a person"): show it as a banner.
  const [lead, ...intro] = doc.intro[0]?.kind === "note" ? doc.intro : [undefined, ...doc.intro];
  return (
    <main id="main" className="mx-auto max-w-[960px] px-4 pb-24 pt-8 sm:px-8 sm:pt-10">
      <header className="relative overflow-hidden rounded-[16px] border border-hairline bg-card shadow-card">
        <Dither variant="field" seed={doc.title} cell={3} tone="quiet" className="absolute inset-0 opacity-60 [mask-image:linear-gradient(to_left,#000_10%,transparent_75%)]" />
        <div className="relative px-5 py-8 sm:px-7 sm:py-10">
          <div className="eyebrow">OAuth Runway / {doc.title.split(/[:·]/)[0]!.trim()}</div>
          <h1 className="mt-2 max-w-[24ch] text-h1 font-semibold text-label">{doc.title}</h1>
        </div>
      </header>
      <div className="mt-5 space-y-4">
        {lead?.kind === "note" && <Banner tone="amber" icon={TriangleAlert}>{lead.text}</Banner>}
        {tiles && tiles.length > 0 && (
          <StatGrid cols={4}>
            {tiles.map((t) => <StatTile key={t.label} label={t.label} value={t.value} sub={t.sub} />)}
          </StatGrid>
        )}
        {intro.length > 0 && (
          <Card>{intro.map((b, k) => b && <BlockView key={k} b={b} first={k === 0} last={k === intro.length - 1} />)}</Card>
        )}
      </div>
      <div className="mt-8 space-y-8">
        {doc.sections.map((s) => (
          <section key={s.title} aria-label={s.title}>
            <div aria-hidden className="eyebrow mb-1.5 px-0.5">{String(doc.sections.indexOf(s) + 1).padStart(2, "0")}</div>
            <h2 className="mb-3 px-0.5 text-h3 font-semibold text-label">{s.title}</h2>
            <Card className="overflow-hidden">
              {s.blocks.map((b, k) => <BlockView key={k} b={b} first={k === 0} last={k === s.blocks.length - 1} />)}
            </Card>
          </section>
        ))}
      </div>
    </main>
  );
}

export function DocError({ title, error }: { title: string; error: string }) {
  return (
    <main id="main" className="mx-auto max-w-[640px] px-4 pt-10">
      <h1 className="text-h1 font-semibold text-label">{title}</h1>
      <div className="mt-4">
        <Banner tone="red" icon={Info} title="Couldn't build this page" role="alert">
          <pre className="mt-1 whitespace-pre-wrap font-mono text-caption">{error}</pre>
        </Banner>
      </div>
    </main>
  );
}
