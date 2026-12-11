"use client";

import { Lock } from "lucide-react";
import { calendarLabel } from "@/engine/calendar";
import { entryKey, isFloater } from "@/engine/context";
import { weekday, WEEKDAY_LONG, WEEKDAY_SHORT } from "@/engine/dates";
import { workStreaks } from "@/engine/rest";
import { Badge, Card, cn } from "../ui";
import { coverLabel, STATE_META, useRoster } from "./model";

export function EmployeeView({ employeeId }: { employeeId: string }) {
  const m = useRoster();
  const { ctx } = m;
  const emp = ctx.employee.get(employeeId);
  if (!emp) return null;
  const entries = ctx.days.map((d) => m.entries.get(entryKey(emp.id, d))!).filter(Boolean);
  const count = (s: string) => entries.filter((e) => e.state === s).length;
  const coverDays = entries.filter((e) => e.state === "WORKING" && e.covers.length > 0).length;
  const compEarned = m.issues.find((i) => i.rule === "COMP_OFF_EARNED" && i.employeeIds[0] === emp.id)?.dates?.length ?? 0;
  const longest = Math.max(0, ...workStreaks(ctx, m.entries, emp.id).map((s) => s.length));
  const lead = ctx.pods.find((p) => p.leadId === emp.id);
  const primaries = ctx.primaryProcsOf.get(emp.id) ?? [];
  const backups = ctx.backupProcsOf.get(emp.id) ?? [];
  const blanks = weekday(ctx.days[0]);
  const myIssues = new Map<string, "ERROR" | "WARNING">();
  for (const d of ctx.days) {
    const s = m.cellIssues.get(entryKey(emp.id, d));
    if (s) myIssues.set(d, s);
  }

  return (
    <div className="grid gap-5 p-5 xl:grid-cols-[1fr_320px]">
      <Card className="p-4">
        <div className="grid grid-cols-7 gap-1.5">
          {WEEKDAY_SHORT.map((w) => (
            <div key={w} className="pb-1 text-center text-[11px] font-medium text-neutral-400">
              {w}
            </div>
          ))}
          {Array.from({ length: blanks }).map((_, i) => (
            <div key={`b${i}`} />
          ))}
          {entries.map((e) => {
            const meta = STATE_META[e.state];
            const covering = e.state === "WORKING" && e.covers.length > 0;
            const issue = myIssues.get(e.date);
            const holiday = ctx.holidays.get(e.date);
            return (
              <button
                key={e.date}
                onClick={(ev) => m.openCell(emp.id, e.date, (ev.currentTarget as HTMLElement).getBoundingClientRect())}
                className={cn(
                  "relative flex h-[86px] flex-col rounded-xl p-2 text-left ring-1 ring-inset ring-neutral-200/80 transition hover:ring-neutral-400",
                  covering ? "bg-neutral-100" : meta.cell.replace("text-neutral-300", "text-neutral-700"),
                  issue === "ERROR" && "bg-red-50 ring-red-400",
                  issue === "WARNING" && "ring-amber-400",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className={cn("text-sm font-semibold tabular-nums", holiday && "text-neutral-500")}>{Number(e.date.slice(8))}</span>
                  {e.locked && <Lock className="size-3 text-neutral-500" />}
                </div>
                <div className="mt-auto space-y-0.5">
                  <div className="text-[11px] font-medium">{covering ? "Working + cover" : meta.label}</div>
                  {covering && <div className="line-clamp-2 text-[10px] text-neutral-900">{coverLabel(ctx, e.covers)}</div>}
                  {holiday && <div className="truncate text-[10px] text-neutral-500">{holiday}</div>}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="space-y-4">
        <Card className="p-4">
          <div className="text-base font-semibold">{emp.name}</div>
          <div className="text-xs text-neutral-500">
            {emp.code} · {ctx.pod.get(emp.podId ?? "")?.name ?? "No pod"}
            {lead && " · Pod lead"}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <S l="Working days" v={count("WORKING")} />
            <S l="Weekly offs" v={count("WEEKLY_OFF") + count("NON_OPERATING")} />
            {count("LEAVE") > 0 && <S l="Leave" v={count("LEAVE")} />}
            {count("PUBLIC_HOLIDAY") > 0 && <S l="Holidays off" v={count("PUBLIC_HOLIDAY")} />}
            {coverDays > 0 && <S l="Cover days" v={coverDays} />}
            <S l="Longest streak" v={`${longest} / ${emp.maxConsecutiveWorkDays}`} bad={longest > emp.maxConsecutiveWorkDays} />
            {compEarned > 0 && <S l="Comp-offs earned" v={compEarned} />}
            {count("COMP_OFF") > 0 && <S l="Comp-offs taken" v={count("COMP_OFF")} />}
          </div>
          <div className="mt-3 text-xs text-neutral-600">
            Prefers off:{" "}
            {emp.preferredOffWeekdays.length ? emp.preferredOffWeekdays.map((d) => WEEKDAY_LONG[d]).join(", ") : "no preference (Sunday used as default)"}
          </div>
        </Card>
        <Card className="p-4">
          <div className="mb-2 text-xs text-neutral-400">Assignments</div>
          {isFloater(ctx, emp.id) && <p className="mb-2 text-xs text-neutral-500">No brand of their own. Available as cover.</p>}
          <ul className="space-y-1.5 text-[13px]">
            {primaries.map((p) => {
              const proc = ctx.process.get(p)!;
              return (
                <li key={p} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {ctx.brand.get(proc.brandId)!.name} {proc.name}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="text-[11px] text-neutral-400">{calendarLabel(proc)}</span>
                    <Badge tone="indigo">Primary</Badge>
                  </span>
                </li>
              );
            })}
            {backups.map((p) => {
              const proc = ctx.process.get(p)!;
              return (
                <li key={p} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {ctx.brand.get(proc.brandId)!.name} {proc.name}
                  </span>
                  <Badge tone="amber">Backup</Badge>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function S({ l, v, bad }: { l: string; v: React.ReactNode; bad?: boolean }) {
  return (
    <div className="rounded-md bg-neutral-50 px-2.5 py-1.5">
      <div className="text-[10.5px] text-neutral-500">{l}</div>
      <div className={cn("font-semibold tabular-nums", bad && "text-red-600")}>{v}</div>
    </div>
  );
}
