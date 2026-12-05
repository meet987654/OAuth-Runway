import type { Block, Doc } from "@/lib/report/doc";

/** Renders the shared report document model: plain tables, server-rendered. */
function BlockView({ b }: { b: Block }) {
  switch (b.kind) {
    case "p": return <p className="mt-3 text-sm leading-relaxed text-zinc-700">{b.text}</p>;
    case "note": return <p className="mt-3 border-l-2 border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950">{b.text}</p>;
    case "link": return <p className="mt-3 text-sm"><a className="text-blue-700 underline" href={b.href}>{b.text}</a></p>;
    case "list": return <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-zinc-700">{b.items.map((i, k) => <li key={k} className="[overflow-wrap:anywhere]">{i}</li>)}</ul>;
    case "table":
      return (
        <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500"><tr>{b.head.map((h, k) => <th key={k} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="max-w-md px-3 py-2 align-top text-zinc-800 [overflow-wrap:anywhere]">{c}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      );
  }
}

export function DocView({ doc }: { doc: Doc }) {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-10 sm:px-6">
      <a href="/" className="text-sm text-zinc-500 hover:text-zinc-900">← OAuth Runway</a>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-zinc-900">{doc.title}</h1>
      {doc.intro.map((b, k) => <BlockView key={k} b={b} />)}
      {doc.sections.map((s) => (
        <section key={s.title} className="mt-10">
          <h2 className="text-lg font-semibold text-zinc-900">{s.title}</h2>
          {s.blocks.map((b, k) => <BlockView key={k} b={b} />)}
        </section>
      ))}
    </main>
  );
}

export function DocError({ title, error }: { title: string; error: string }) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-10">
      <h1 className="text-2xl font-bold text-zinc-900">{title}</h1>
      <pre className="mt-4 whitespace-pre-wrap rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">{error}</pre>
    </main>
  );
}
