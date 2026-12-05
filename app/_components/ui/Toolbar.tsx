"use client";
/** Translucent window toolbar: app name, search (GET /run, works without JS) and Library / Report / Ops. */
import { Activity, ClipboardCheck, LayoutGrid, PlaneTakeoff, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ICON } from "./Button";

const NAV = [
  { href: "/", label: "Library", icon: LayoutGrid, match: (p: string) => p === "/" || p.startsWith("/guides") },
  { href: "/report", label: "Report", icon: ClipboardCheck, match: (p: string) => p.startsWith("/report") },
  { href: "/ops", label: "Ops", icon: Activity, match: (p: string) => p.startsWith("/ops") },
] as const;

export function SearchField({ size = "sm", autoFocus = false, defaultValue }: { size?: "sm" | "lg"; autoFocus?: boolean; defaultValue?: string }) {
  const lg = size === "lg";
  return (
    <form action="/run" method="get" role="search" className="relative w-full">
      <Search size={lg ? 18 : 16} strokeWidth={1.5} aria-hidden className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-label-2 ${lg ? "left-3.5" : "left-2.5"}`} />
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
        className={`w-full rounded-[8px] border border-hairline text-label outline-none transition duration-150 ease-out placeholder:text-label-2 focus-visible:border-accent focus-visible:outline-[3px] focus-visible:outline-offset-0 ${
          lg ? "h-12 bg-card pl-11 pr-24 text-h3 shadow-control" : "h-7 bg-fill pl-8 pr-2.5 text-body focus-visible:bg-card"
        }`}
      />
      {lg && (
        <button type="submit" className="absolute right-1.5 top-1/2 inline-flex h-9 -translate-y-1/2 items-center rounded-[6px] bg-accent-strong px-3.5 text-body font-medium text-white shadow-control transition duration-150 ease-out hover:brightness-110">
          Look up
        </button>
      )}
    </form>
  );
}

export function Toolbar() {
  const path = usePathname() ?? "/";
  const showSearch = path !== "/";
  return (
    <header className="glass-toolbar sticky top-0 z-30 border-b border-hairline">
      <div className="flex h-[52px] items-center gap-3 px-3 sm:px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2 rounded-[6px] pr-1 text-body font-semibold text-label">
          <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[6px] bg-accent text-white">
            <PlaneTakeoff size={14} strokeWidth={1.75} aria-hidden />
          </span>
          OAuth Runway
        </Link>
        <div className="hidden flex-1 justify-center sm:flex">
          {showSearch && <div className="w-full max-w-[320px]"><SearchField /></div>}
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
                className={`inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-body font-medium transition duration-150 ease-out ${on ? "bg-fill-2 text-label" : "text-label-2 hover:bg-fill hover:text-label"}`}
              >
                <Icon {...ICON} />
                <span className="hidden min-[480px]:inline">{n.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      {showSearch && <div className="px-3 pb-2.5 sm:hidden"><SearchField /></div>}
    </header>
  );
}
