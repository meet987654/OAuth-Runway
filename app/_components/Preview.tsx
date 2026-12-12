/**
 * A small, static picture of the guide page for the landing hero, filled from real library guides. Decorative: the
 * real pages are one click away, so it is aria-hidden and not interactive.
 */
import { Search } from "lucide-react";
import type { Guide } from "@/lib/schema";
import { guideState } from "@/lib/ui/view";
import { AppLogo, Avatar, Badge, GradeBadge, LogoMark } from "./ui";

export function Preview({ apps, focus }: { apps: Guide[]; focus: Guide }) {
  const s = guideState(focus);
  const r = s.kind === "grade" ? s.grade : null;
  return (
    <div aria-hidden className="pointer-events-none select-none overflow-hidden rounded-[14px] border border-hairline bg-card text-left shadow-window">
      <div className="flex h-11 items-center gap-3 border-b border-separator px-4">
        <LogoMark size={18} />
        <span className="text-body font-semibold tracking-[-0.02em] text-label">OAuth Runway</span>
        <span className="ml-4 hidden h-7 w-56 items-center gap-2 rounded-[8px] border border-hairline bg-fill px-2.5 text-caption text-label-3 sm:flex">
          <Search size={13} strokeWidth={1.5} /> Look up an app
        </span>
        <span className="ml-auto text-caption text-label-2">Library</span>
        <span className="text-caption text-label-3">Report</span>
        <span className="ml-2 hidden items-center gap-2 border-l border-separator pl-3 sm:flex">
          <Avatar seed="Felix" size={24} />
          <span className="text-caption text-label-2">You</span>
        </span>
      </div>
      <div className="grid sm:grid-cols-[190px_1fr]">
        <ul className="hidden space-y-0.5 border-r border-separator p-2 sm:block">
          <li className="px-2 pb-1 pt-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-label-3">Apps</li>
          {apps.slice(0, 6).map((g) => {
            const gs = guideState(g);
            return (
              <li key={g.slug} className={`flex items-center gap-2 rounded-[7px] px-2 py-1.5 text-caption ${g.slug === focus.slug ? "bg-fill-2 text-label" : "text-label-2"}`}>
                <AppLogo slug={g.slug} homepage={g.homepage} size={18} />
                <span className="min-w-0 flex-1 truncate">{g.app_name}</span>
                <GradeBadge size="sm" grade={gs.kind === "grade" ? gs.grade.grade : undefined} range={gs.kind === "range" ? gs.range : undefined} />
              </li>
            );
          })}
        </ul>
        <div className="p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <AppLogo slug={focus.slug} homepage={focus.homepage} size={44} className="shadow-card" />
              <div className="min-w-0">
              <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-label-3">Guide</div>
              <div className="mt-1 text-[22px] font-semibold leading-[28px] tracking-[-0.025em] text-label">{focus.app_name}</div>
              {r && <p className="mt-1 line-clamp-2 max-w-[52ch] text-caption text-label-2">{r.reason}</p>}
              </div>
            </div>
            <GradeBadge grade={r?.grade} />
          </div>
          {r && (
            <div className="mt-5 grid grid-cols-2 gap-3">
              {[
                ["First connection", r.time_to_first_connection.label],
                ["Production", r.time_to_production.label],
              ].map(([k, v]) => (
                <div key={k} className="rounded-[10px] border border-hairline bg-window p-3">
                  <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-label-3">{k}</div>
                  <div className="mt-1 text-[20px] font-semibold tracking-[-0.02em] tabular-nums text-label">{v}</div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone="green">Tested</Badge>
            <Badge tone="blue">Sourced</Badge>
            <Badge tone="amber">Uncertain</Badge>
          </div>
          <div className="mt-4 space-y-2">
            <div className="h-2.5 w-11/12 rounded-full bg-fill-2" />
            <div className="h-2.5 w-3/4 rounded-full bg-fill-2" />
            <div className="h-2.5 w-5/6 rounded-full bg-fill-2" />
          </div>
        </div>
      </div>
    </div>
  );
}
