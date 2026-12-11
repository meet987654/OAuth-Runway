import { Braces, ChevronRight, FileText, KeyRound, ListChecks, ShieldCheck, Square, TriangleAlert, CircleHelp } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AtAGlance, ScopePicker, ScopeProvider } from "@/app/_components/GradePanel";
import { CopyButton } from "@/app/_components/CopyButton";
import { Recheck } from "@/app/_components/Recheck";
import { Badge, Banner, ButtonLink, Card, Dither, Empty, EvidencePill, FieldRow, Group, ICON, Rows, Sidebar, Table, type SidebarApp } from "@/app/_components/ui";
import { findGuide, libraryGuides, recentGenerated } from "@/lib/guides";
import type { Evidence, Guide } from "@/lib/schema";
import { composioSteps, evidenceCounts, fmtHours, fmtWait, guideState, hasScopeTiers, ledger, stateLabel, WHO } from "@/lib/ui/view";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ v?: string }> };
const versionOf = async (sp: Props["searchParams"]) => {
  const v = Number((await sp).v);
  return Number.isInteger(v) && v > 0 ? v : undefined;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const v = await versionOf(searchParams);
  const found = await findGuide((await params).slug, v ? { version: v } : {});
  if (!found) return { title: "Guide not found · OAuth Runway" };
  return { title: `${found.guide.app_name}: ${stateLabel(guideState(found.guide))} · OAuth Runway`, description: `How long until your agent's users can connect ${found.guide.app_name}, and what blocks you.` };
}

const host = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
};
const yn = (b: boolean | null) => (b === null ? "Unknown" : b ? "Yes" : "No");

const toSidebar = (g: Guide, slug = g.slug): SidebarApp => {
  const s = guideState(g);
  return { slug, name: g.app_name, grade: s.kind === "grade" ? s.grade.grade : undefined, range: s.kind === "range" ? s.range : undefined };
};

const linkCls = "text-link hover:underline";

function Claim({ children, e }: { children: React.ReactNode; e: Evidence }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{children}</span>
      <EvidencePill e={e} />
    </span>
  );
}

export default async function GuidePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const v = await versionOf(searchParams);
  const [found, library, recent] = await Promise.all([findGuide(slug, v ? { version: v } : {}), libraryGuides(), recentGenerated(8)]);
  if (!found) notFound();
  const g = found.guide;
  const counts = evidenceCounts(g);
  const state = guideState(g);
  const tiers = hasScopeTiers(g);
  const managed = g.composio.managed_oauth.value;

  const sections = [
    { id: "overview", title: "Overview" },
    ...(g.unknowns?.length ? [{ id: "unknowns", title: "Unknowns" }] : []),
    { id: "stages", title: "Setup stages" },
    { id: "review", title: "Review" },
    { id: "scopes", title: "Scopes" },
    { id: "requirements", title: "Requirements & gotchas" },
    { id: "blockers", title: "Blockers" },
    { id: "handoff", title: "Agent checked / You do" },
    { id: "composio", title: "Using it in Composio" },
    { id: "ledger", title: "Evidence ledger" },
  ];

  return (
    <div className="flex">
      <Sidebar library={library.map((x) => toSidebar(x))} generated={recent.map((r) => toSidebar(r.guide, r.slug))} current={slug} sections={sections} />
      <main id="main" className="min-w-0 flex-1 px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
        <div className="mx-auto max-w-[960px] space-y-10">
          <ScopeProvider guide={g}>
            {/* Header card: name, meta, actions; grade and the two clocks. */}
            <Card id="overview" className="scroll-mt-24 overflow-hidden">
              {/* Per-app dither banner: the same slug always draws the same field. */}
              <div className="relative h-28 border-b border-separator bg-fill sm:h-32">
                <Dither variant="field" seed={slug} cell={3} className="absolute inset-0 opacity-80 dark:opacity-45" />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between px-5 py-3 sm:px-6">
                  <span className="eyebrow rounded-[6px] bg-card/85 px-2 py-1 backdrop-blur">{found.source === "library" ? "Library" : "Agent run"} / {slug}</span>
                  {found.version && <span className="eyebrow rounded-[6px] bg-card/85 px-2 py-1 backdrop-blur">v{found.version}</span>}
                </div>
              </div>
              <div className="flex flex-wrap items-start justify-between gap-4 px-5 pb-5 sm:px-6">
                <div className="flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:items-end sm:gap-4">
                  <span aria-hidden className="-mt-9 inline-flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-[16px] border-4 border-card bg-ink text-[30px] font-semibold tracking-[-0.04em] text-on-ink shadow-pop">{g.app_name[0]}</span>
                  <div className="min-w-0 sm:pt-4">
                    <h1 className="text-h1 font-semibold text-label">{g.app_name}</h1>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-label-2">
                      {managed ? <Badge tone="green">Managed OAuth available</Badge> : <Badge>Bring your own app</Badge>}
                      <a className={`font-mono ${linkCls}`} href={g.homepage}>{host(g.homepage)}</a>
                      <a className={linkCls} href={g.docs_url}>Docs</a>
                      <span>
                        {found.source === "library" ? "Library guide, AI-assisted check" : `Generated by the agent${g.generated.model ? ` (${g.generated.model})` : ""}`}, <time dateTime={g.generated.at}>{g.generated.at.slice(0, 10)}</time>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 sm:pt-4">
                  <CopyButton label="Copy link" icon="link" />
                  <ButtonLink plain href={`/guides/${slug}.md`}><FileText {...ICON} />Markdown</ButtonLink>
                  <ButtonLink plain href={`/guides/${slug}/checklist.md`}><ListChecks {...ICON} />Checklist</ButtonLink>
                  <ButtonLink plain href={`/api/guides/${slug}.json`}><Braces {...ICON} />JSON for agents</ButtonLink>
                  <Recheck guide={g} />
                </div>
              </div>

              {found.versions && found.versions.length > 1 && (
                <nav aria-label="Versions" className="flex flex-wrap items-center gap-1.5 border-t border-separator px-5 py-2.5 sm:px-6">
                  <span className="mr-1 text-caption text-label-2">Version {found.version} of {found.versions.length}</span>
                  {found.versions.map((x) => (
                    x.version === found.version
                      ? <span key={x.version} aria-current="page" className="inline-flex h-6 items-center rounded-[6px] bg-fill-2 px-2 text-caption font-medium text-label">v{x.version}</span>
                      : <a key={x.version} href={`/guides/${slug}?v=${x.version}`} className="inline-flex h-6 items-center rounded-[6px] px-2 text-caption font-medium text-link transition duration-150 ease-out hover:bg-fill">v{x.version}</a>
                  ))}
                </nav>
              )}

              <div className="border-t border-separator px-5 py-5 sm:px-6">
                <AtAGlance />
              </div>

              <div className="border-t border-separator px-5 py-4 sm:px-6" aria-label="Evidence in this guide">
                <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-fill-2">
                  {([["bg-green", counts.tested], ["bg-blue", counts.sourced], ["bg-amber", counts.uncertain], ["bg-label-3", counts.estimate]] as const).map(([c, n]) => (
                    n > 0 ? <span key={c} className={`${c} h-full border-r-2 border-card last:border-r-0`} style={{ width: `${(n / Math.max(1, counts.total)) * 100}%` }} /> : null
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="eyebrow mr-1">{counts.total} claims</span>
                  <Badge tone="green">{counts.tested} tested</Badge>
                  <Badge tone="blue">{counts.sourced} sourced ({counts.verified} verified)</Badge>
                  <Badge tone="amber">{counts.uncertain} uncertain</Badge>
                  <Badge>{counts.estimate} our estimates</Badge>
                </div>
              </div>
            </Card>

            {state.partial && (
              <Banner tone="amber" icon={TriangleAlert} title="Partial guide" role="status">
                <p>The agent published what it could prove. Missing parts are listed, not guessed.</p>
                {g.sections_failed?.length ? (
                  <ul className="mt-2 space-y-1">
                    {g.sections_failed.map((f) => (
                      <li key={f.section} className="flex gap-2">
                        <span className="shrink-0 font-medium capitalize">{f.section.replace(/_/g, " ")}</span>
                        <span className="min-w-0 text-label-2 [overflow-wrap:anywhere]">{f.reason}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Banner>
            )}

            <Banner
              tone={managed ? "green" : "neutral"}
              icon={managed ? ShieldCheck : KeyRound}
              title={<span className="inline-flex flex-wrap items-center gap-2">{managed ? "You may not need your own app" : "You'll need your own OAuth app"}<EvidencePill e={g.composio.managed_oauth.evidence} /></span>}
            >
              <span className="text-label-2">
                {managed
                  ? "Composio has a managed OAuth app for this toolkit. You'd still want your own for your brand on the consent screen, custom scopes, or your own rate limits."
                  : "Composio has no managed OAuth app for this toolkit, so your users connect through an app you register. The path below is what that takes."}
              </span>
            </Banner>

            {g.unknowns?.length ? (
              <Group id="unknowns" index="Open questions" title="What we couldn't confirm" aside={g.provider_email_draft ? <CopyButton text={g.provider_email_draft} label="Copy email to provider" icon="mail" /> : undefined}>
                <Card>
                  <Rows>
                    {g.unknowns.map((u) => (
                      <div key={u.field} className="flex gap-3 px-4 py-3">
                        <CircleHelp {...ICON} className="mt-px shrink-0 text-amber" />
                        <div className="min-w-0">
                          <div className="text-label">{u.question}</div>
                          <div className="mt-0.5 text-caption text-label-2">Would be confirmed by {u.confirm_with}.</div>
                        </div>
                      </div>
                    ))}
                  </Rows>
                </Card>
              </Group>
            ) : null}

            {/* Setup stages */}
            <Group id="stages" index="01 / Path" title="Setup stages" caption="In order. Filled numbers count toward the first connection; the rest only toward production.">
              <Card>
                <ol className="divide-y divide-separator">
                  {g.stages.map((st, i) => (
                    <li key={st.id} className="relative flex gap-3 px-4 py-4">
                      {i < g.stages.length - 1 && <span aria-hidden className="absolute bottom-[-17px] left-[27px] top-[44px] w-px border-l border-dashed border-label-3" />}
                      <span aria-hidden className={`relative mt-px inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-caption font-semibold tabular-nums ${st.phase === "first_connection" ? "bg-ink text-on-ink" : "border border-hairline bg-card text-label-2"}`}>{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="mr-1 text-body font-semibold text-label">{st.title}</h3>
                          <Badge tone={st.who === "agent" ? "green" : st.who === "provider" ? "purple" : "neutral"}>{WHO[st.who]}</Badge>
                          <Badge>{st.phase === "first_connection" ? "First connection" : "Production"}</Badge>
                          {st.optional && <Badge>Optional</Badge>}
                          {st.only_for_tiers?.length ? <Badge tone="red">Only for {st.only_for_tiers.join(" / ")} scopes</Badge> : null}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-caption text-label-2">
                          <Claim e={st.active_hours.evidence}>Effort <span className="font-medium text-label">{fmtHours(st.active_hours.value)}</span></Claim>
                          <Claim e={st.wait_days.evidence}>Wait <span className="font-medium text-label">{fmtWait(st.wait_days.value)}</span></Claim>
                          {st.supersedes && <Claim e={st.supersedes.evidence}>Replaces {st.supersedes.stages.join(", ")}</Claim>}
                        </div>
                        {st.steps.length > 0 && (
                          <ol className="mt-2.5 space-y-1.5">
                            {st.steps.map((x, k) => (
                              <li key={k} className="flex gap-2 text-body text-label">
                                <span className="w-4 shrink-0 text-right tabular-nums text-label-2">{k + 1}.</span>
                                <span className="min-w-0 [overflow-wrap:anywhere]">
                                  {x.url ? <a className={linkCls} href={x.url}>{x.text}</a> : x.text} <EvidencePill e={x.evidence} />
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </Card>
            </Group>

            {/* Review */}
            <Group id="review" index="02 / Gate" title="Review" caption={g.review.applies_to === "listing" ? "The cited review covers the Marketplace listing; review for unlisted apps is unconfirmed." : undefined}>
              <Card>
                <Rows>
                  <FieldRow label="Required for production"><Claim e={g.review.required_for_production.evidence}>{yn(g.review.required_for_production.value)}</Claim></FieldRow>
                  <FieldRow label="Kind"><Claim e={g.review.kind.evidence}><span className="capitalize">{g.review.kind.value.replace(/_/g, " ")}</span></Claim></FieldRow>
                  <FieldRow label="Security assessment"><Claim e={g.review.security_assessment.evidence}>{yn(g.review.security_assessment.value)}</Claim></FieldRow>
                  <FieldRow label="Paid tier required"><Claim e={g.review.paid_tier_required.evidence}>{yn(g.review.paid_tier_required.value)}</Claim></FieldRow>
                  <FieldRow label="Test-mode user cap"><Claim e={g.review.test_mode_user_cap.evidence}>{g.review.test_mode_user_cap.value ?? "Not stated"}</Claim></FieldRow>
                </Rows>
              </Card>
            </Group>

            {/* Scopes (switches when tiers matter) */}
            <Group id="scopes" index="03 / Access" title={tiers ? "Scopes: pick what your agent needs" : "Scopes"}>
              <Card><ScopePicker /></Card>
            </Group>
          </ScopeProvider>

          {/* Requirements & gotchas */}
          <section id="requirements" aria-label="Requirements and gotchas" className="grid scroll-mt-24 gap-8 md:grid-cols-2">
            {([["Requirements", g.requirements, Square], ["Gotchas", g.gotchas, TriangleAlert]] as const).map(([title, list, Icon]) => (
              <Group key={title} index={title === "Requirements" ? "04 / Before you start" : "04 / Watch out"} title={title}>
                <Card>
                  {list.length === 0 ? <Empty>None listed.</Empty> : (
                    <ul className="divide-y divide-separator">
                      {list.map((x, i) => (
                        <li key={i} className="flex gap-2.5 px-4 py-3">
                          <Icon {...ICON} className="mt-px shrink-0 text-label-3" />
                          <span className="min-w-0 text-label [overflow-wrap:anywhere]">{x.value} <EvidencePill e={x.evidence} /></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </Group>
            ))}
          </section>

          {/* Blockers */}
          <Group id="blockers" index="05 / Fixes" title="Blockers → what to do" aside={g.provider_email_draft ? <CopyButton text={g.provider_email_draft} label="Copy email to provider" icon="mail" /> : undefined}>
            <Card>
              {g.blockers.length ? (
                <Rows>
                  {g.blockers.map((b, i) => (
                    <div key={i} className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-label">{b.symptom} <EvidencePill e={b.evidence} /></div>
                      <dl className="mt-1.5 grid grid-cols-[44px_1fr] gap-x-2 gap-y-1 text-body">
                        <dt className="text-label-2">Cause</dt><dd className="text-label [overflow-wrap:anywhere]">{b.cause}</dd>
                        <dt className="text-label-2">Fix</dt><dd className="text-label [overflow-wrap:anywhere]">{b.fix}</dd>
                      </dl>
                    </div>
                  ))}
                </Rows>
              ) : <Empty>No blockers found.</Empty>}
            </Card>
          </Group>

          {/* Agent checked / You do */}
          <section id="handoff" aria-label="Agent checked and you do" className="grid scroll-mt-24 gap-8 md:grid-cols-2">
            <Group index="06 / Done for you" title="The agent checked">
              <Card>
                {g.agent_checks.length === 0 ? <Empty>No checks recorded.</Empty> : (
                  <Rows>
                    {g.agent_checks.map((c, i) => (
                      <div key={i} className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2 font-medium text-label">{c.check} <EvidencePill e={c.evidence} /></div>
                        <div className="mt-0.5 font-mono text-caption text-label-2 [overflow-wrap:anywhere]">{c.result}</div>
                      </div>
                    ))}
                  </Rows>
                )}
              </Card>
            </Group>
            <Group index="06 / Your turn" title="You do">
              <Card>
                <ol className="divide-y divide-separator">
                  {g.you_do.map((y, i) => (
                    <li key={i} className="flex gap-2.5 px-4 py-3">
                      <span aria-hidden className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-strong font-mono text-[11px] font-semibold tabular-nums text-white">{i + 1}</span>
                      <span className="min-w-0 text-label [overflow-wrap:anywhere]">{y.url ? <a className={linkCls} href={y.url}>{y.step}</a> : y.step}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            </Group>
          </section>

          {/* Composio */}
          <Group id="composio" index="07 / Composio" title="Using it in Composio" caption="Bring your own OAuth app with a custom auth config.">
            <Card>
              <ol className="divide-y divide-separator">
                {composioSteps(g).map((x, i) => (
                  <li key={i} className="flex gap-2.5 px-4 py-3">
                    <span className="w-4 shrink-0 text-right tabular-nums text-label-2">{i + 1}.</span>
                    <span className="min-w-0 text-label [overflow-wrap:anywhere]">{x.url ? <a className={linkCls} href={x.url}>{x.text}</a> : x.text}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </Group>

          {/* Evidence ledger (collapsible) */}
          <section id="ledger" aria-labelledby="ledger-title" className="scroll-mt-24">
            <details className="expand group rounded-[12px] border border-hairline bg-card shadow-card">
              <summary className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-[12px] px-4 py-3 transition duration-150 ease-out hover:bg-fill">
                <span className="flex items-center gap-2">
                  <ChevronRight {...ICON} className="expand-chevron text-label-2 transition-transform duration-200 ease-out" />
                  <h2 id="ledger-title" className="text-h3 font-semibold text-label">Evidence ledger</h2>
                </span>
                <span className="text-caption text-label-2">{counts.total} claims, each with its tag, source and verify status</span>
              </summary>
              <div className="border-t border-separator">
                <Table
                  caption="Every claim in the guide with its evidence"
                  minWidth={760}
                  numeric={[false, false, false, false, false, false]}
                  head={["Claim", "Tag", "Source", "Quote / note", "Fetched", "Verified"]}
                  rows={ledger(g).map((r) => [
                    <div key="c"><div className="text-caption text-label-2">{r.section}</div><div className="text-label">{r.claim}</div></div>,
                    <EvidencePill key="t" e={r.evidence} />,
                    r.evidence.source_url ? <a key="s" href={r.evidence.source_url} className={`font-mono text-caption ${linkCls}`}>{host(r.evidence.source_url)}</a> : <span key="s" className="text-label-3">–</span>,
                    <span key="q" className="block max-w-[20rem] text-label-2">{r.evidence.quote ? `“${r.evidence.quote}”` : r.evidence.note}</span>,
                    <span key="f" className="whitespace-nowrap font-mono text-caption text-label-2">{r.evidence.fetched_at?.slice(0, 10) ?? "–"}</span>,
                    r.evidence.verified === true ? <span key="v" className="text-green">Yes</span> : r.evidence.verified === false ? <span key="v" className="text-amber">No</span> : <span key="v" className="text-label-3">–</span>,
                  ])}
                />
              </div>
            </details>
          </section>
        </div>
      </main>
    </div>
  );
}
