import { ArrowRight, CalendarCheck2, CalendarX2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { GenerateButton, RiskList } from "@/components/overview/client";
import { Badge, Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import {
  buildContext,
  checkFeasibility,
  completeEntries,
  formatDay,
  formatMonth,
  isFloater,
  summarize,
  toEntryMap,
  validate,
} from "@/engine";
import { monthParam } from "@/lib/month";
import { loadPlanningInput, loadRoster } from "@/lib/repo";

export const dynamic = "force-dynamic";

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const month = monthParam((await searchParams).month);
  const [input, roster] = await Promise.all([loadPlanningInput(month), loadRoster(month)]);
  const ctx = buildContext(input);
  const feasibility = checkFeasibility(input);
  const entries = roster ? toEntryMap(completeEntries(ctx, roster.entries).entries) : null;
  const issues = entries ? validate(ctx, entries) : [];
  const stats = entries ? summarize(ctx, entries, issues) : null;
  const gaps = issues.filter((i) => i.rule === "COVERAGE_GAP");

  const pendingLeaves = input.allLeaves.filter((l) => l.status === "PENDING");
  const teamBrands = ctx.brands.length - feasibility.summary.singleResourceBrands;

  const podRows = ctx.pods.map((pod) => {
    const members = ctx.employees.filter((e) => e.podId === pod.id);
    const brandIds = new Set(members.flatMap((m) => (ctx.primaryProcsOf.get(m.id) ?? []).map((p) => ctx.process.get(p)!.brandId)));
    const podGaps = gaps.filter((g) => g.brandId && brandIds.has(g.brandId)).length;
    const podRisks = feasibility.risks.filter((r) => r.level === "CRITICAL" && brandIds.has(r.brandId)).length;
    return { pod, members: members.length, brands: brandIds.size, podGaps, podRisks, lead: pod.leadId ? ctx.employee.get(pod.leadId)?.name : null };
  });

  return (
    <div className="pb-12">
      <PageHeader
        title={`${formatMonth(month)} overview`}
        subtitle="Check whether the month can be covered before you generate, then track roster health."
        actions={
          roster ? (
            <Link href={`/roster?month=${month}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-sm font-medium text-white shadow-sm hover:bg-indigo-500">
              Open roster <ArrowRight className="size-4" />
            </Link>
          ) : (
            <GenerateButton month={month} />
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 px-8 lg:grid-cols-4">
        <Stat label="People" value={ctx.employees.length} hint={`${ctx.pods.length} pods, ${ctx.employees.filter((e) => isFloater(ctx, e.id)).length} leads or floaters without a brand`} />
        <Stat label="Brands" value={ctx.brands.length} hint={`${feasibility.summary.singleResourceBrands} single-person, ${teamBrands} team brands`} />
        <Stat
          label="Structural risks"
          value={feasibility.summary.critical}
          tone={feasibility.summary.critical ? "red" : "green"}
          hint={feasibility.summary.critical ? `at least ${feasibility.summary.expectedGapDays} gap days predicted` : "every brand can be covered"}
        />
        {stats ? (
          <Stat
            label={roster!.status === "PUBLISHED" ? `Published v${roster!.publishedVersion}` : "Draft roster"}
            value={`${stats.coveragePct}%`}
            tone={stats.errors ? "amber" : "green"}
            hint={`${stats.errors} errors, ${stats.warnings} warnings`}
          />
        ) : (
          <Stat label="Roster" value="Not generated" hint="Run the readiness check first" />
        )}
      </div>

      <div className="mt-6 grid gap-6 px-8 xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className="size-4 text-indigo-600" /> Readiness check
              </span>
            }
            subtitle="Runs before any roster exists. It counts whether each brand can be covered at all with the people assigned, after weekly offs and approved leave."
          />
          <RiskList month={month} risks={feasibility.risks} />
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Roster health" subtitle={roster ? `Last generated ${new Date(roster.generatedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : "No roster for this month yet"} />
            {stats ? (
              <div className="space-y-4 px-5 py-4">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <Metric label="Process-days covered" value={`${stats.coveredProcessDays} / ${stats.requiredProcessDays}`} />
                  <Metric label="Gap days" value={stats.gapDays} bad={stats.gapDays > 0} />
                  <Metric label="Backup cover days" value={stats.backupCoverDays} />
                  <Metric label="Preferred offs honoured" value={`${stats.preferenceHonouredPct}%`} />
                  <Metric label="Comp-offs earned" value={stats.compOffsEarned} />
                  <Metric label="Pending leave requests" value={pendingLeaves.length} />
                </div>
                {gaps.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-xs font-medium text-zinc-500">Uncovered days</div>
                    <ul className="space-y-1 text-[13px]">
                      {gaps.slice(0, 6).map((g) => (
                        <li key={g.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            <CalendarX2 className="mr-1.5 inline size-3.5 text-red-500" />
                            {ctx.brand.get(g.brandId!)?.name}
                          </span>
                          <span className="shrink-0 text-zinc-500">{formatDay(g.date!)}</span>
                        </li>
                      ))}
                      {gaps.length > 6 && <li className="text-xs text-zinc-500">and {gaps.length - 6} more</li>}
                    </ul>
                  </div>
                )}
                <Link href={`/roster?month=${month}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-indigo-600 hover:text-indigo-500">
                  Review and fix in the roster <ArrowRight className="size-3.5" />
                </Link>
              </div>
            ) : (
              <div className="flex flex-col items-start gap-3 px-5 py-5 text-[13px] text-zinc-600">
                <CalendarCheck2 className="size-5 text-zinc-400" />
                Generating takes under a second. Same input always gives the same roster, and locked cells are never changed.
                <GenerateButton month={month} />
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Pods" />
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-xs text-zinc-500">
                  <th className="px-5 py-2 font-medium">Pod</th>
                  <th className="py-2 font-medium">People</th>
                  <th className="py-2 font-medium">Brands</th>
                  <th className="px-5 py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {podRows.map((r) => (
                  <tr key={r.pod.id}>
                    <td className="px-5 py-2.5">
                      <Link href={`/roster?month=${month}&view=pod&id=${r.pod.id}`} className="font-medium hover:text-indigo-600">
                        {r.pod.name}
                      </Link>
                      <div className="text-xs text-zinc-500">{r.lead ? `Lead: ${r.lead}` : "No lead"}</div>
                    </td>
                    <td className="tabular-nums">{r.members}</td>
                    <td className="tabular-nums">{r.brands}</td>
                    <td className="px-5 text-right">
                      {roster ? (
                        r.podGaps ? <Badge tone="red">{r.podGaps} gaps</Badge> : <Badge tone="green">Covered</Badge>
                      ) : r.podRisks ? (
                        <Badge tone="red">{r.podRisks} at risk</Badge>
                      ) : (
                        <Badge tone="green">Ready</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, bad }: { label: string; value: React.ReactNode; bad?: boolean }) {
  return (
    <div className="rounded-lg bg-zinc-50 px-3 py-2">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className={`text-base font-semibold tabular-nums ${bad ? "text-red-600" : ""}`}>{value}</div>
    </div>
  );
}
