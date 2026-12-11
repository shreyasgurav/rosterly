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
        <PageHeader title={`${formatMonth(month)} roster`} subtitle="No roster for this month yet." />
        <div className="px-8">
          <Card>
            <Empty
              icon={<CalendarPlus className="size-5" />}
              title="Generate this month's roster"
              action={<GenerateButton month={month} />}
            >
              {report.summary.critical > 0
                ? `The readiness check found ${report.summary.critical} structural risk(s), about ${report.summary.expectedGapDays} gap days. You can generate now and handle them in the roster, or fix them first on the Overview page.`
                : "The readiness check found no structural risks. Every brand can be covered."}
            </Empty>
          </Card>
        </div>
      </div>
    );
  }

  return <RosterWorkspace input={input} roster={roster} leaves={allLeaves} />;
}
