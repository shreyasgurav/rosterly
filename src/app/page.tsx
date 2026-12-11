import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { GenerateButton, RiskList } from "@/components/overview/client";
import { Badge, Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import {
  buildContext,
  checkFeasibility,
  completeEntries,
  formatDay,
  formatMonth,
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

  const podRows = ctx.pods.map((pod) => {
    const members = ctx.employees.filter((e) => e.podId === pod.id);
    const brandIds = new Set(members.flatMap((m) => (ctx.primaryProcsOf.get(m.id) ?? []).map((p) => ctx.process.get(p)!.brandId)));
    const podGaps = gaps.filter((g) => g.brandId && brandIds.has(g.brandId)).length;
    const podRisks = feasibility.risks.filter((r) => r.level === "CRITICAL" && brandIds.has(r.brandId)).length;
    return { pod, members: members.length, brands: brandIds.size, podGaps, podRisks, lead: pod.leadId ? ctx.employee.get(pod.leadId)?.name : null };
  });

  const critical = feasibility.risks.filter((r) => r.level === "CRITICAL");

  return (
    <div className="pb-12">
      <PageHeader
        title="Overview"
        subtitle={`${formatMonth(month)} · ${ctx.employees.length} people · ${ctx.brands.length} brands`}
        actions={
          roster ? (
            <Link href={`/roster?month=${month}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-neutral-900 px-4 text-sm font-medium text-white transition hover:bg-neutral-800">
              Open roster <ArrowRight className="size-4" strokeWidth={1.5} />
            </Link>
          ) : (
            <GenerateButton month={month} />
          )
        }
      />

      <div className="grid grid-cols-2 gap-4 px-8 lg:grid-cols-4">
        {stats ? (
          <>
            <Stat label="Coverage" value={`${stats.coveragePct}%`} hint={`${stats.coveredProcessDays} of ${stats.requiredProcessDays} process-days`} />
            <Stat label="Uncovered days" value={stats.gapDays} tone={stats.gapDays ? "red" : undefined} hint={stats.errors ? `${stats.errors} error${stats.errors === 1 ? "" : "s"} to review` : "Nothing to fix"} />
          </>
        ) : (
          <>
            <Stat label="Brands at risk" value={critical.length} tone={critical.length ? "red" : undefined} hint={critical.length ? "Cannot be fully covered" : "Every brand can be covered"} />
            <Stat label="Predicted gap days" value={feasibility.summary.expectedGapDays} hint="Before generating" />
          </>
        )}
        <Stat label="Pending leave" value={pendingLeaves.length} hint={pendingLeaves.length ? "Waiting for a decision" : "No open requests"} />
        <Stat
          label="Roster"
          value={roster ? (roster.status === "PUBLISHED" ? `Published v${roster.publishedVersion}` : "Draft") : "Not generated"}
          hint={roster ? (roster.hasUnpublishedChanges ? "Changed since publishing" : `Updated ${new Date(roster.generatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`) : "Generate when ready"}
        />
      </div>

      <div className="mt-6 grid items-start gap-6 px-8 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Readiness" subtitle="Brands that cannot be fully covered with the people assigned, checked before any roster exists." />
          <RiskList month={month} risks={feasibility.risks} />
        </Card>

        <div className="space-y-6">
          {gaps.length > 0 && (
            <Card>
              <CardHeader
                title="Uncovered days"
                actions={
                  <Link href={`/roster?month=${month}`} className="text-[13px] text-neutral-500 hover:text-neutral-900">
                    Review
                  </Link>
                }
              />
              <ul className="divide-y divide-neutral-100 border-t border-neutral-100 text-[13px]">
                {gaps.slice(0, 6).map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                    <span className="truncate text-neutral-900">{ctx.brand.get(g.brandId!)?.name}</span>
                    <span className="shrink-0 tabular-nums text-neutral-500">{formatDay(g.date!)}</span>
                  </li>
                ))}
                {gaps.length > 6 && <li className="px-5 py-2.5 text-neutral-400">and {gaps.length - 6} more</li>}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Pods" />
            <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
              {podRows.map((r) => {
                const bad = roster ? r.podGaps : r.podRisks;
                return (
                  <li key={r.pod.id}>
                    <Link href={`/roster?month=${month}&view=pod&id=${r.pod.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-neutral-50">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-neutral-900">{r.pod.name}</div>
                        <div className="truncate text-xs text-neutral-500">
                          {r.lead ?? "No lead"} · {r.members} people · {r.brands} brands
                        </div>
                      </div>
                      {bad ? (
                        <Badge tone="red">
                          {bad} {roster ? (bad === 1 ? "gap" : "gaps") : "at risk"}
                        </Badge>
                      ) : (
                        <Badge tone="green">{roster ? "Covered" : "Ready"}</Badge>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
