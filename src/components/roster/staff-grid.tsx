"use client";

import { Lock } from "lucide-react";
import { Fragment, memo } from "react";
import { entryKey } from "@/engine/context";
import { formatDay, weekday, WEEKDAY_SHORT } from "@/engine/dates";
import type { ISODate } from "@/engine/types";
import { cn } from "../ui";
import { coverLabel, STATE_META, useRoster } from "./model";

export interface GridRow {
  employeeId: string;
  tag?: { label: string; tone: "indigo" | "amber" | "zinc" };
}
export interface GridGroup {
  label?: string;
  sublabel?: string;
  rows: GridRow[];
}

/** Rows are people, columns are days. Sticky header and first column, 36 x 31 cells render instantly. */
export function StaffGrid({ groups, showGapRow }: { groups: GridGroup[]; showGapRow?: boolean }) {
  const m = useRoster();
  const { ctx, focus } = m;
  const gapsByDate = new Map<string, number>();
  if (showGapRow) for (const i of m.issues) if (i.rule === "COVERAGE_GAP" && i.date) gapsByDate.set(i.date, (gapsByDate.get(i.date) ?? 0) + 1);

  return (
    <div className="scrollbar-thin overflow-auto">
      <table className="border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20">
          <tr>
            <th className="sticky left-0 z-30 min-w-44 max-w-44 border-b border-neutral-100 bg-white px-4 py-2 text-left text-xs font-normal text-neutral-400">Person</th>
            {ctx.days.map((d) => (
              <DayHeader key={d} date={d} active={focus.date === d} onClick={() => m.setFocus({ date: focus.date === d ? undefined : d })} />
            ))}
            <th className="border-b border-l border-neutral-100 bg-white px-3 py-1.5 text-right text-[10px] font-normal leading-tight text-neutral-400" title="Days working / days off this month">
              Work
              <br />
              Off
            </th>
          </tr>
          {showGapRow && (
            <tr>
              <th className="sticky left-0 z-30 border-b border-neutral-100 bg-white px-4 py-1 text-left text-xs font-normal text-neutral-400">Brands short</th>
              {ctx.days.map((d) => {
                const n = gapsByDate.get(d) ?? 0;
                return (
                  <th key={d} className={cn("border-b border-neutral-100 bg-white p-0.5", focus.date === d && "bg-neutral-100")}>
                    {n > 0 && (
                      <button
                        onClick={() => m.setFocus({ date: d })}
                        className="mx-auto grid h-5 w-5 place-items-center rounded-full bg-red-50 text-[10px] font-semibold tabular-nums text-red-600 hover:bg-red-100"
                        title={`${n} brand${n === 1 ? "" : "s"} short on ${formatDay(d)}`}
                      >
                        {n}
                      </button>
                    )}
                  </th>
                );
              })}
              <th className="border-b border-l border-neutral-100 bg-white" />
            </tr>
          )}
        </thead>
        <tbody>
          {groups.map((g, gi) => (
            <Fragment key={gi}>
              {g.label && (
                <tr>
                  <td className="sticky left-0 z-10 bg-white px-4 pb-1.5 pt-4 text-xs font-medium text-neutral-900">
                    {g.label}
                    {g.sublabel && <span className="ml-1.5 font-normal text-neutral-400">{g.sublabel}</span>}
                  </td>
                  <td className="bg-white" colSpan={ctx.days.length + 1} />
                </tr>
              )}
              {g.rows.map((r) => (
                <Row key={r.employeeId} row={r} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayHeader({ date, active, onClick }: { date: ISODate; active: boolean; onClick: () => void }) {
  const { ctx } = useRoster();
  const wd = weekday(date);
  const holiday = ctx.holidays.get(date);
  return (
    <th className={cn("min-w-[30px] border-b border-neutral-100 bg-white px-0 py-1.5 text-center font-normal", active && "bg-neutral-100")}>
      <button onClick={onClick} className="w-full leading-tight" title={`${formatDay(date)}${holiday ? `, ${holiday}` : ""}`}>
        <div className="text-[10px] text-neutral-400">{WEEKDAY_SHORT[wd][0]}</div>
        <div className={cn("text-xs tabular-nums", wd === 6 || holiday ? "text-neutral-400" : "font-medium text-neutral-800")}>{Number(date.slice(8))}</div>
        <div className={cn("mx-auto mt-0.5 size-1 rounded-full", holiday ? "bg-neutral-900" : "bg-transparent")} />
      </button>
    </th>
  );
}

const Row = memo(function Row({ row }: { row: GridRow }) {
  const m = useRoster();
  const { ctx, entries, focus, cellIssues } = m;
  const emp = ctx.employee.get(row.employeeId);
  if (!emp) return null;
  const isLead = ctx.pods.some((p) => p.leadId === emp.id);
  const focusedRow = focus.employeeIds?.includes(emp.id);
  const ownBrands = [...new Set((ctx.primaryProcsOf.get(emp.id) ?? []).map((p) => ctx.brand.get(ctx.process.get(p)!.brandId)!.name))];
  return (
    <tr className="group">
      <td className={cn("sticky left-0 z-10 max-w-44 bg-white px-4 py-1 group-hover:bg-neutral-50", focusedRow && "bg-neutral-100 group-hover:bg-neutral-100")}>
        <button className="block w-full text-left" onClick={() => m.setFocus({ employeeIds: [emp.id] })}>
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] text-neutral-900">{emp.name}</span>
            {isLead && <span className="shrink-0 text-[10px] text-neutral-400">Lead</span>}
            {row.tag && (
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 text-[10px]",
                  row.tag.tone === "indigo" && "bg-neutral-900 text-white",
                  row.tag.tone === "amber" && "bg-amber-50 text-amber-700",
                  row.tag.tone === "zinc" && "bg-neutral-100 text-neutral-600",
                )}
              >
                {row.tag.label.toLowerCase()}
              </span>
            )}
          </div>
          <div className="truncate text-[11px] text-neutral-400">{ownBrands.length ? ownBrands.join(", ") : "Floater"}</div>
        </button>
      </td>
      {ctx.days.map((d) => {
        const e = entries.get(entryKey(emp.id, d));
        if (!e) return <td key={d} />;
        const meta = STATE_META[e.state];
        const issue = cellIssues.get(entryKey(emp.id, d));
        const covering = e.state === "WORKING" && e.covers.length > 0;
        const highlighted = focus.date === d || focusedRow;
        return (
          <td key={d} className={cn("p-[2px]", highlighted && "bg-neutral-100")}>
            <button
              onClick={(ev) => m.openCell(emp.id, d, (ev.currentTarget as HTMLElement).getBoundingClientRect())}
              title={`${emp.name}, ${formatDay(d)}: ${meta.label}${covering ? `, covering ${coverLabel(ctx, e.covers)}` : ""}${e.locked ? " (locked)" : ""}`}
              className={cn(
                "relative grid h-8 w-full min-w-[26px] place-items-center rounded-md text-[10px] font-medium transition hover:ring-1 hover:ring-neutral-400",
                covering ? "bg-neutral-900 text-white" : meta.cell,
                issue === "ERROR" && "bg-red-50 text-red-700 ring-1 ring-inset ring-red-400",
              )}
            >
              {covering ? "+" : meta.short}
              {e.locked && <Lock className="absolute right-0.5 top-0.5 size-2 opacity-60" />}
            </button>
          </td>
        );
      })}
      <WorkOff employeeId={emp.id} />
    </tr>
  );
});

/** Month totals per person, so a manager can see at a glance that nobody is overworked. */
function WorkOff({ employeeId }: { employeeId: string }) {
  const { ctx, entries } = useRoster();
  let work = 0;
  let off = 0;
  for (const d of ctx.days) {
    const st = entries.get(entryKey(employeeId, d))?.state;
    if (st === "WORKING") work++;
    else if (st === "WEEKLY_OFF" || st === "NON_OPERATING" || st === "COMP_OFF") off++;
  }
  return (
    <td className="whitespace-nowrap border-l border-neutral-100 px-3 text-right tabular-nums" title={`${work} days working, ${off} rest days (weekly offs, closed days and comp-offs)`}>
      <span className="text-[12px] text-neutral-900">{work}</span>
      <span className="text-[11px] text-neutral-400"> / {off}</span>
    </td>
  );
}

export function Legend() {
  const items: [string, string][] = [
    [STATE_META.WORKING.cell, "Working"],
    ["bg-neutral-900", "Covering another brand"],
    [STATE_META.WEEKLY_OFF.cell, "Weekly off"],
    [STATE_META.LEAVE.cell, "Leave"],
    [STATE_META.COMP_OFF.cell, "Comp-off"],
    ["hatch", "Closed"],
    ["bg-red-50 ring-1 ring-inset ring-red-400", "Problem"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
      {items.map(([c, l]) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", c)} />
          {l}
        </span>
      ))}
    </div>
  );
}
