import { CalendarPlus } from "lucide-react";
import { GenerateButton } from "@/components/overview/client";
import { RosterWorkspace } from "@/components/roster/workspace";
import { Card, Empty, PageHeader } from "@/components/ui";
import { checkFeasibility, formatMonth } from "@/engine";
import { monthParam } from "@/lib/month";
import { loadPlanningInput, loadRoster } from "@/lib/repo";

export const dynamic = "force-dynamic";

export default async function RosterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const month = monthParam((await searchParams).month);
  const [{ allLeaves, ...input }, roster] = await Promise.all([loadPlanningInput(month), loadRoster(month)]);

  if (!roster) {
    const report = checkFeasibility(input);
    return (
      <div>
        <PageHeader title="Roster" subtitle={`${formatMonth(month)} · not generated yet`} />
        <div className="px-8">
          <Card>
            <Empty
              icon={<CalendarPlus className="size-5" strokeWidth={1.5} />}
              title="Generate this month's roster"
              action={<GenerateButton month={month} />}
            >
              {report.summary.critical > 0
                ? `${report.summary.critical} brand${report.summary.critical === 1 ? "" : "s"} cannot be fully covered (about ${report.summary.expectedGapDays} gap days). Generate now and handle them here, or fix them first on the Overview page.`
                : "Every brand can be fully covered this month."}
            </Empty>
          </Card>
        </div>
      </div>
    );
  }

  return <RosterWorkspace input={input} roster={roster} leaves={allLeaves} />;
}
