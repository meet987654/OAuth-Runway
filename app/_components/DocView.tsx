import { Info, TriangleAlert } from "lucide-react";
import type { Block, Doc } from "@/lib/report/doc";
import type { Tile } from "@/lib/report/tiles";
import { Banner, Card, Eyebrow, LogoMark, PAGE_TITLE, SECTION_TITLE, StatGrid, Table } from "./ui";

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

/** A figure on the green field tile the home page's guides use: big white sans value, a serif line under it. */
function FieldStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-[20px] bg-[#4f8f4d] px-4 pb-4 pt-3.5 shadow-[0_1px_0_rgb(0_0_0/0.06),0_24px_48px_-30px_rgb(20_50_20/0.6)] sm:px-5">
      <span aria-hidden className="absolute inset-0 bg-[url(/runway/field.webp)] bg-[length:300px] opacity-40 mix-blend-luminosity" />
      <span aria-hidden className="absolute inset-0 bg-[url(/runway/grain.webp)] bg-[length:220px] opacity-30 mix-blend-overlay" />
      <div className="relative">
        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/75">{label}</div>
        <div className="mt-3 font-sans text-[clamp(26px,2.6vw,34px)] font-semibold leading-none tracking-[-0.04em] tabular-nums text-white [overflow-wrap:anywhere]">{value}</div>
        {sub && <div className="mt-2 font-serif text-[12px] leading-[1.35] text-white/85">{sub}</div>}
      </div>
    </div>
  );
}

export function DocView({ doc, tiles }: { doc: Doc; tiles?: Tile[] }) {
  // The first intro note is the page's key caveat (e.g. "AI-assisted check, not verified by a person"): show it as a banner.
  const [lead, ...intro] = doc.intro[0]?.kind === "note" ? doc.intro : [undefined, ...doc.intro];
  return (
    <main id="main" className="pb-24">
      {/* Header: a wide campaign tile, as the home page's guide tiles: grainy green field, one runway cut into it,
          the orange ball at its threshold, the title in large white sans, small serif text and the white mark. */}
      <div className="mx-auto max-w-[1040px] px-4 pt-6 sm:px-8 sm:pt-8">
        <header className="relative h-[clamp(260px,30vw,340px)] overflow-hidden rounded-[22px] bg-[#5b9d57]">
          <span aria-hidden className="absolute inset-0 bg-[url(/runway/field.webp)] bg-[length:260px] opacity-30 mix-blend-luminosity" />
          <span aria-hidden className="absolute inset-0 bg-[url(/runway/grain.webp)] bg-[length:200px] opacity-35 mix-blend-overlay" />
          <span aria-hidden className="absolute inset-0 bg-[radial-gradient(70%_80%_at_20%_0%,rgb(255_255_235/0.10),transparent_70%)]" />
          {/* The runway, cut into the field on a long diagonal, the ball at its threshold. */}
          <span aria-hidden className="absolute left-[84%] top-[46%] h-[120%] w-[56px] -translate-x-1/2 -translate-y-1/2 rotate-[38deg]">
            <span className="absolute inset-0 translate-x-[9%] rounded-[2px] bg-[#245a2b] [filter:blur(1px)]" />
            <span className="absolute inset-0 overflow-hidden rounded-[2px] bg-[#3e423c] bg-[url(/runway/asphalt.webp)] bg-[length:140px] shadow-[inset_0_0_0_1.5px_rgb(160_160_150/0.7)]">
              <span className="absolute bottom-[8%] left-1/2 top-0 w-[2px] -translate-x-1/2 bg-[repeating-linear-gradient(180deg,#e9e8e3_0_12px,transparent_12px_26px)] opacity-70" />
            </span>
          </span>
          <span aria-hidden className="absolute right-[25%] top-[86%] h-[16px] w-[16px] rounded-full bg-[radial-gradient(circle_at_35%_30%,#ff8a55,#e8471c_60%,#b8320f)] shadow-[3px_3px_4px_rgb(31_74_34/0.4)]" />

          <p className="absolute left-6 top-6 max-w-[30ch] font-serif text-[12px] leading-[1.35] text-white/90 sm:left-8 sm:top-8">
            Runway / {doc.title.split(/[:·]/)[0]!.trim()}. {lead?.kind === "note" ? "An AI-assisted check, not verified by a person." : "Measured from stored runs and guides."}
          </p>
          <span aria-hidden className="absolute right-6 top-6 flex items-center gap-1.5 text-[19px] font-medium leading-none tracking-[-0.035em] text-white sm:right-8 sm:top-8">
            <LogoMark white size={18} />
            runway
          </span>
          <h1 className="absolute bottom-6 left-6 max-w-[16ch] font-sans text-[clamp(36px,5.2vw,64px)] font-medium leading-[0.95] tracking-[-0.035em] text-white sm:bottom-8 sm:left-8">{doc.title}</h1>
        </header>
      </div>

      <div className="relative mx-auto mt-5 max-w-[1040px] px-4 sm:px-8">
      <div className="space-y-4">
        {tiles && tiles.length > 0 && (
          <StatGrid cols={4}>
            {tiles.map((t) => <FieldStat key={t.label} label={t.label} value={t.value} sub={t.sub} />)}
          </StatGrid>
        )}
        {lead?.kind === "note" && <Banner tone="amber" icon={TriangleAlert}>{lead.text}</Banner>}
        {intro.length > 0 && (
          <Card>{intro.map((b, k) => b && <BlockView key={k} b={b} first={k === 0} last={k === intro.length - 1} />)}</Card>
        )}
      </div>
      <div className="mt-12 space-y-12">
        {doc.sections.map((s) => (
          <section key={s.title} aria-label={s.title}>
            <div aria-hidden className="mb-4"><Eyebrow code={String(doc.sections.indexOf(s) + 1).padStart(2, "0")} /></div>
            <h2 className={`mb-4 px-0.5 ${SECTION_TITLE}`}>{s.title}</h2>
            <Card className="overflow-hidden">
              {s.blocks.map((b, k) => <BlockView key={k} b={b} first={k === 0} last={k === s.blocks.length - 1} />)}
            </Card>
          </section>
        ))}
      </div>
      </div>
    </main>
  );
}

export function DocError({ title, error }: { title: string; error: string }) {
  return (
    <main id="main" className="mx-auto max-w-[640px] px-4 pt-10">
      <h1 className={PAGE_TITLE}>{title}</h1>
      <div className="mt-4">
        <Banner tone="red" icon={Info} title="Couldn't build this page" role="alert">
          <pre className="mt-1 whitespace-pre-wrap font-mono text-caption">{error}</pre>
        </Banner>
      </div>
    </main>
  );
}
