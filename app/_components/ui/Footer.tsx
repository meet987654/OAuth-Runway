import Link from "next/link";
import { LogoMark } from "./Logo";

/**
 * Site footer: brand and link columns on white, sitting just above the wordmark in the sky over the hills, with a giant white
 * "runway" set behind the front hills (public/footer/hills-front.webp is the same photo with the sky cut away,
 * layered over the word). No icons.
 */
const COLUMNS = [
  { title: "Product", links: [["Library", "/"], ["Look up an app", "/#lookup"], ["How it works", "/#how-title"], ["The grade", "/#scale-title"]] },
  { title: "Evidence", links: [["Verification report", "/report"], ["Ops", "/ops"], ["Service health", "/api/health"]] },
  { title: "For agents", links: [["Example guide JSON", "/api/guides/slack.json"], ["Source on GitHub", "https://github.com/meet987654/OAuth-Runway"]] },
] as const;

export function Footer() {
  return (
    <footer className="relative overflow-hidden bg-[linear-gradient(#f6f5f1,#fff_180px)]">
      <div className="relative z-10 mx-auto grid max-w-[1200px] gap-12 px-4 pt-16 sm:px-8 sm:pt-20 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <Link href="/" className="inline-flex items-center gap-2.5 text-[22px] font-medium tracking-[-0.03em] text-label">
            <LogoMark size={26} /> Runway
          </Link>
          <p className="mt-4 max-w-[34ch] text-body text-label-2">Built for teams who want to know how long the runway is before they build. Reads official pages only; never logs in.</p>
        </div>
        <div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {COLUMNS.map((c) => (
              <div key={c.title}>
                <h2 className="text-body font-medium text-label">{c.title}</h2>
                <ul className="mt-4 space-y-3">
                  {c.links.map(([label, href]) => {
                    const cls = "text-body text-label-2 transition duration-150 ease-out hover:text-label";
                    return (
                      <li key={label}>
                        {href.startsWith("http") || href.startsWith("/api") ? (
                          <a href={href} className={cls} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{label}</a>
                        ) : (
                          <Link href={href} className={cls}>{label}</Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
          <p className="mt-12 text-body font-medium text-label">&copy; {new Date().getFullYear()} Runway.</p>
          <p className="mt-1 text-caption text-label-3">
            Guides are AI-assisted checks of public docs, not legal advice. Plane drawing by{" "}
            <a href="https://commons.wikimedia.org/wiki/File:Boeing_737-800_v1.0.png" className="underline-offset-2 hover:underline">Julien.scavini</a>,{" "}
            <a href="https://creativecommons.org/licenses/by-sa/3.0/" className="underline-offset-2 hover:underline">CC BY-SA 3.0</a>.
          </p>
        </div>
      </div>

      {/* Sky and hills, the wordmark between them. */}
      {/* The picture's sky is white at the top, so it rises out of the footer with no edge. */}
      <div aria-hidden className="relative -mt-[26vw] aspect-[1672/941] min-h-[340px] w-full">
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative */}
        <img src="/footer/hills.webp" alt="" width={1672} height={941} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-bottom" />
        <span className="absolute inset-x-0 bottom-[17%] select-none text-center text-[clamp(110px,26vw,460px)] font-semibold leading-[0.8] tracking-[-0.065em] text-white [text-shadow:0_10px_60px_rgb(70_150_210/0.25)]">runway</span>
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative */}
        <img src="/footer/hills-front.webp" alt="" width={1672} height={941} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-bottom" />
      </div>
    </footer>
  );
}
