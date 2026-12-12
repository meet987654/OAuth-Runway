import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { LogoMark } from "./Logo";

/**
 * Site footer, in the landing page's language: a serif sign-off with the one promise the agent keeps, then link
 * columns, then the fine print. The hills' green appears once, as the status dot.
 */
const COLUMNS = [
  { title: "Product", links: [["Library", "/"], ["Look up an app", "/#lookup"], ["How it works", "/#how-title"]] },
  { title: "Evidence", links: [["Verification report", "/report"], ["Ops", "/ops"], ["Grade scale", "/#scale-title"]] },
  { title: "For agents", links: [["Example guide JSON", "/api/guides/slack.json"], ["Service health", "/api/health"], ["Source on GitHub", "https://github.com/meet987654/OAuth-Runway"]] },
] as const;

export function Footer() {
  return (
    <footer className="mt-8 border-t border-hairline bg-card">
      <div className="mx-auto max-w-[1200px] px-4 pb-10 pt-14 sm:px-8 sm:pt-16">
        <div className="grid gap-12 lg:grid-cols-[1.2fr_2fr]">
          <div>
            <Link href="/" className="inline-flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.02em] text-label">
              <LogoMark size={22} /> Runway
            </Link>
            <p className="mt-5 max-w-[22ch] font-serif text-[28px] leading-[1.12] tracking-[-0.025em] text-label">Know the runway. Then build.</p>
            <p className="mt-3 max-w-[40ch] text-body text-label-2">Reads official pages only. Never logs in, never submits a form, and every claim links to its source.</p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {COLUMNS.map((c) => (
              <div key={c.title}>
                <h2 className="text-caption font-medium text-label-3">{c.title}</h2>
                <ul className="mt-4 space-y-3">
                  {c.links.map(([label, href]) => {
                    const external = href.startsWith("http");
                    const cls = "inline-flex items-center gap-1 text-body text-label-2 transition duration-150 ease-out hover:text-label";
                    return (
                      <li key={label}>
                        {external || href.startsWith("/api") ? (
                          <a href={href} className={cls} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>{label}{external && <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden />}</a>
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
        </div>
        <div className="mt-14 flex flex-col gap-3 border-t border-separator pt-6 text-caption text-label-3 sm:flex-row sm:items-center sm:justify-between">
          <span>&copy; {new Date().getFullYear()} Runway. Guides are AI-assisted checks of public docs, not legal advice.</span>
          <a href="/api/health" className="inline-flex items-center gap-2 text-label-2 transition duration-150 ease-out hover:text-label">
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#4f8a1c] shadow-[0_0_0_3px_rgb(79_138_28/0.15)]" />Service status
          </a>
        </div>
      </div>
    </footer>
  );
}
