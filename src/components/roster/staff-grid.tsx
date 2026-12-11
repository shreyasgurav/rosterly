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
            <th className="sticky left-0 z-30 min-w-40 max-w-40 border-b border-r border-zinc-200 bg-white px-3 py-1.5 text-left text-[11px] font-medium text-zinc-500">
              Person
            </th>
            {ctx.days.map((d) => (
              <DayHeader key={d} date={d} active={focus.date === d} onClick={() => m.setFocus({ date: focus.date === d ? undefined : d })} />
            ))}
          </tr>
          {showGapRow && (
            <tr>
              <th className="sticky left-0 z-30 border-b border-r border-zinc-200 bg-white px-3 py-1 text-left text-[11px] font-medium text-zinc-500">
                Brands short
              </th>
              {ctx.days.map((d) => {
                const n = gapsByDate.get(d) ?? 0;
                return (
                  <th key={d} className={cn("border-b border-zinc-200 bg-white p-0.5", focus.date === d && "bg-indigo-50")}>
                    <button
                      onClick={() => m.setFocus({ date: d })}
                      className={cn(
                        "mx-auto grid h-5 w-6 place-items-center rounded text-[10px] font-semibold tabular-nums",
                        n ? "bg-red-500 text-white hover:bg-red-600" : "text-emerald-500",
                      )}
                      title={n ? `${n} brand(s) short on ${formatDay(d)}` : `All brands covered on ${formatDay(d)}`}
                    >
                      {n || "✓"}
                    </button>
                  </th>
                );
              })}
            </tr>
          )}
        </thead>
        <tbody>
          {groups.map((g, gi) => (
            <Fragment key={gi}>
              {g.label && (
                <tr>
                  <td className="sticky left-0 z-10 border-b border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500" colSpan={1}>
                    {g.label}
                    {g.sublabel && <span className="ml-2 font-normal normal-case tracking-normal text-zinc-400">{g.sublabel}</span>}
                  </td>
                  <td className="border-b border-zinc-200 bg-zinc-50" colSpan={ctx.days.length} />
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
    <th className={cn("min-w-[26px] border-b border-zinc-200 bg-white px-0 py-1 text-center font-normal", wd === 6 && "bg-zinc-50", active && "bg-indigo-50")}>
      <button onClick={onClick} className="w-full leading-tight" title={`${formatDay(date)}${holiday ? `, ${holiday}` : ""}`}>
        <div className={cn("text-[10px]", wd === 6 ? "text-rose-500" : "text-zinc-400")}>{WEEKDAY_SHORT[wd][0]}</div>
        <div className={cn("text-[12px] font-semibold tabular-nums", holiday ? "text-violet-600" : "text-zinc-700")}>{Number(date.slice(8))}</div>
        <div className={cn("mx-auto mt-0.5 h-1 w-1 rounded-full", holiday ? "bg-violet-500" : "bg-transparent")} />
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
      <td
        className={cn(
          "sticky left-0 z-10 max-w-40 border-b border-r border-zinc-200 bg-white px-3 py-1 group-hover:bg-zinc-50",
          focusedRow && "bg-indigo-50 group-hover:bg-indigo-50",
        )}
      >
        <button className="flex w-full items-center gap-2 text-left" onClick={() => m.setFocus({ employeeIds: [emp.id] })}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[12.5px] font-medium text-zinc-800">{emp.name}</span>
              {isLead && <span className="rounded bg-zinc-900 px-1 text-[9px] font-semibold text-white">LEAD</span>}
              {row.tag && (
                <span
                  className={cn(
                    "rounded px-1 text-[9px] font-semibold",
                    row.tag.tone === "indigo" && "bg-indigo-100 text-indigo-700",
                    row.tag.tone === "amber" && "bg-amber-100 text-amber-800",
                    row.tag.tone === "zinc" && "bg-zinc-100 text-zinc-600",
                  )}
                >
                  {row.tag.label}
                </span>
              )}
            </div>
            <div className="truncate text-[10.5px] text-zinc-400">{ownBrands.length ? ownBrands.join(", ") : "Floater, covers as needed"}</div>
          </div>
        </button>
      </td>
      {ctx.days.map((d) => {
        const e = entries.get(entryKey(emp.id, d));
        if (!e) return <td key={d} className="border-b border-zinc-100" />;
        const meta = STATE_META[e.state];
        const issue = cellIssues.get(entryKey(emp.id, d));
        const covering = e.state === "WORKING" && e.covers.length > 0;
        const highlighted = focus.date === d || focusedRow;
        return (
          <td key={d} className={cn("border-b border-zinc-100 p-[1.5px]", highlighted && "bg-indigo-50/70")}>
            <button
              onClick={(ev) => m.openCell(emp.id, d, (ev.currentTarget as HTMLElement).getBoundingClientRect())}
              title={`${emp.name}, ${formatDay(d)}: ${meta.label}${covering ? `, covering ${coverLabel(ctx, e.covers)}` : ""}${e.locked ? " (locked)" : ""}`}
              className={cn(
                "relative grid h-7 w-full min-w-[24px] place-items-center rounded-[5px] text-[10px] font-semibold transition hover:ring-2 hover:ring-indigo-300",
                covering ? "bg-indigo-100 text-indigo-700" : meta.cell,
                e.state === "WORKING" && !covering && "ring-1 ring-inset ring-zinc-100",
                issue === "ERROR" && "ring-2 ring-inset ring-red-500",
                issue === "WARNING" && "ring-1 ring-inset ring-amber-400",
              )}
            >
              {covering ? "+" : meta.short || (e.state === "WORKING" ? "·" : "")}
              {e.locked && <Lock className="absolute right-0.5 top-0.5 size-2 text-zinc-500" />}
              {e.source === "MANUAL" && !e.locked && <span className="absolute bottom-0.5 right-0.5 size-1 rounded-full bg-indigo-400" />}
            </button>
          </td>
        );
      })}
    </tr>
  );
});

export function Legend() {
  const items: [string, string][] = [
    ["bg-white ring-1 ring-inset ring-zinc-200", "Working"],
    ["bg-indigo-100", "Covering another brand"],
    [STATE_META.WEEKLY_OFF.cell, "Weekly off"],
    [STATE_META.LEAVE.cell, "Leave"],
    [STATE_META.COMP_OFF.cell, "Comp-off"],
    [STATE_META.PUBLIC_HOLIDAY.cell, "Holiday"],
    ["hatch ring-1 ring-inset ring-zinc-200", "Own processes closed"],
    ["bg-white ring-2 ring-inset ring-red-500", "Causes an error"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
      {items.map(([c, l]) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <span className={cn("size-3 rounded-[3px]", c)} />
          {l}
        </span>
      ))}
      <span className="inline-flex items-center gap-1">
        <Lock className="size-3" /> Locked
      </span>
    </div>
  );
}
