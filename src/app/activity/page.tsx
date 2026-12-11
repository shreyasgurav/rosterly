import { History } from "lucide-react";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { formatMonth } from "@/engine/dates";
import { prisma } from "@/lib/db";
import { monthParam } from "@/lib/month";

export const dynamic = "force-dynamic";

const KIND: Record<string, { label: string; tone: "indigo" | "green" | "amber" | "gray" | "violet" | "blue" }> = {
  GENERATE: { label: "Generated", tone: "indigo" },
  REGENERATE: { label: "Regenerated", tone: "indigo" },
  MANUAL_EDIT: { label: "Manual edit", tone: "gray" },
  FIX: { label: "Fix applied", tone: "blue" },
  UNDO: { label: "Undo", tone: "gray" },
  LEAVE_APPROVED: { label: "Leave approved", tone: "amber" },
  PUBLISH: { label: "Published", tone: "green" },
};

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const month = monthParam((await searchParams).month);
  const roster = await prisma.roster.findUnique({ where: { month }, include: { changes: { orderBy: { createdAt: "desc" }, take: 200 } } });

  return (
    <div className="pb-12">
      <PageHeader title="Activity" subtitle={`Every change to the ${formatMonth(month)} roster, with errors before and after. Nothing changes without a record.`} />
      <div className="px-8">
        <Card>
          {!roster || roster.changes.length === 0 ? (
            <Empty icon={<History className="size-5" />} title="No activity yet">
              Generate a roster to start the log.
            </Empty>
          ) : (
            <ol className="divide-y divide-neutral-100">
              {roster.changes.map((c) => {
                const k = KIND[c.kind] ?? { label: c.kind, tone: "gray" as const };
                const delta = c.errorsBefore !== null && c.errorsAfter !== null ? c.errorsAfter - c.errorsBefore : null;
                return (
                  <li key={c.id} className="flex items-start gap-4 px-5 py-3">
                    <div className="w-36 shrink-0 text-xs tabular-nums text-neutral-500">
                      {c.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                      <div className="text-[11px] text-neutral-400">revision {c.revision}</div>
                    </div>
                    <Badge tone={k.tone}>{k.label}</Badge>
                    <div className="min-w-0 flex-1 text-[13px] text-neutral-800">{c.summary}</div>
                    {delta !== null && (
                      <div className="shrink-0 text-xs tabular-nums">
                        <span className="text-neutral-500">errors {c.errorsBefore} → {c.errorsAfter}</span>
                        {delta !== 0 && <span className={delta < 0 ? "ml-1 text-emerald-600" : "ml-1 text-red-600"}>({delta > 0 ? "+" : ""}{delta})</span>}
                      </div>
                    )}
                    {delta === null && c.errorsAfter !== null && <div className="shrink-0 text-xs text-neutral-500">{c.errorsAfter} errors</div>}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
