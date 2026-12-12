"use client";
/** Sticky top bar: the mark, search (GET /run, works without JS) and Library / Report / Ops. */
import { Activity, ArrowRight, ClipboardCheck, LayoutGrid, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ICON } from "./Button";
import { LogoMark } from "./Logo";

const NAV = [
  { href: "/", label: "Library", icon: LayoutGrid, match: (p: string) => p === "/" || p.startsWith("/guides") },
  { href: "/report", label: "Report", icon: ClipboardCheck, match: (p: string) => p.startsWith("/report") },
  { href: "/ops", label: "Ops", icon: Activity, match: (p: string) => p.startsWith("/ops") },
] as const;

export function SearchField({ size = "sm", autoFocus = false, defaultValue }: { size?: "sm" | "lg"; autoFocus?: boolean; defaultValue?: string }) {
  const lg = size === "lg";
  return (
    <form action="/run" method="get" role="search" className={`group relative w-full ${lg ? "rounded-full bg-card p-1.5 shadow-window ring-1 ring-hairline transition duration-150 ease-out focus-within:ring-2 focus-within:ring-accent" : ""}`}>
      <Search size={lg ? 18 : 15} strokeWidth={1.5} aria-hidden className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-label-2 ${lg ? "left-5" : "left-2.5"}`} />
      <input
        name="q"
        type="search"
        required
        minLength={2}
        maxLength={80}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        defaultValue={defaultValue}
        aria-label="Look up an app by name or website"
        placeholder={lg ? "Slack, Gmail, notion.so…" : "Look up an app"}
        className={`w-full text-label outline-none transition duration-150 ease-out placeholder:text-label-3 ${
          lg
            ? "h-11 rounded-full bg-transparent pl-11 pr-32 text-h3 focus-visible:outline-none"
            : "h-8 rounded-[8px] border border-hairline bg-fill pl-8 pr-2.5 text-body focus-visible:border-accent focus-visible:bg-card focus-visible:outline-[3px] focus-visible:outline-offset-0"
        }`}
      />
      {lg && (
        <button type="submit" className="absolute right-1.5 top-1/2 inline-flex h-10 -translate-y-1/2 items-center gap-1.5 rounded-full bg-ink px-5 text-body font-medium text-on-ink transition duration-150 ease-out hover:opacity-90">
          Look up <ArrowRight size={15} strokeWidth={1.75} aria-hidden className="transition-transform duration-150 ease-out group-focus-within:translate-x-0.5" />
        </button>
      )}
    </form>
  );
}

export function Toolbar() {
  const path = usePathname() ?? "/";
  const home = path === "/";
  const showSearch = !home;
  // On the landing page the bar sits on the hero's sky (always light) until the page scrolls.
  const [top, setTop] = useState(true);
  useEffect(() => {
    if (!home) return;
    const on = () => setTop(window.scrollY < 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [home]);
  const clear = home && top;
  return (
    <header className={`sticky top-0 z-30 border-b transition-colors duration-200 ease-out ${clear ? "scheme-light border-transparent" : "glass-toolbar border-hairline"}`}>
      <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-4 px-4 sm:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-[6px] pr-1 text-h3 font-semibold tracking-[-0.02em] text-label">
          <LogoMark />
          <span>OAuth Runway</span>
          <span className="hidden rounded-full border border-hairline px-1.5 font-mono text-[10px] font-medium uppercase leading-[16px] tracking-[0.06em] text-label-2 md:inline">beta</span>
        </Link>
        <div className="hidden flex-1 justify-center sm:flex">
          {showSearch && <div className="w-full max-w-[340px]"><SearchField /></div>}
        </div>
        <nav aria-label="Main" className="ml-auto flex items-center gap-0.5 sm:ml-0">
          {NAV.map((n) => {
            const on = n.match(path);
            const Icon = n.icon;
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={on ? "page" : undefined}
                aria-label={n.label}
                className={`relative inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-body font-medium transition duration-150 ease-out ${on ? "text-label" : "text-label-2 hover:bg-fill hover:text-label"}`}
              >
                <Icon {...ICON} className="min-[480px]:hidden" />
                <span className="hidden min-[480px]:inline">{n.label}</span>
                {on && <span aria-hidden className="absolute inset-x-2.5 -bottom-[13px] h-[2px] rounded-full bg-accent" />}
              </Link>
            );
          })}
        </nav>
      </div>
      {showSearch && <div className="px-4 pb-2.5 sm:hidden"><SearchField /></div>}
    </header>
  );
}
