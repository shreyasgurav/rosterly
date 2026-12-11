"use client";

import { calendarLabel } from "@/engine/calendar";
import { formatDay, weekday, WEEKDAY_SHORT } from "@/engine/dates";
import type { Process } from "@/engine/types";
import { cn } from "../ui";
import { useRoster } from "./model";

/**
 * Coverage heatmap: rows are processes, columns are days, cells show staffed/required.
 *   green  = met by the brand's own team
 *   amber  = met, but only because a backup or borrowed person is covering
 *   red    = short
 *   hatched = process closed that day
 */
export function CoverageHeatmap({ processes, groupByBrand }: { processes: Process[]; groupByBrand?: boolean }) {
  const m = useRoster();
  const { ctx, coverage, focus } = m;
  let lastBrand = "";
  return (
    <div className="scrollbar-thin overflow-auto">
      <table className="border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 min-w-44 max-w-44 border-b border-r border-zinc-200 bg-white px-3 py-1.5 text-left text-[11px] font-medium text-zinc-500">
              Process
            </th>
            {ctx.days.map((d) => (
              <th key={d} className={cn("min-w-[26px] border-b border-zinc-200 bg-white py-1 text-center font-normal", focus.date === d && "bg-indigo-50")}>
                <div className={cn("text-[10px]", weekday(d) === 6 ? "text-rose-500" : "text-zinc-400")}>{WEEKDAY_SHORT[weekday(d)][0]}</div>
                <div className={cn("text-[12px] font-semibold tabular-nums", ctx.holidays.has(d) ? "text-violet-600" : "text-zinc-700")}>{Number(d.slice(8))}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {processes.map((p) => {
            const brand = ctx.brand.get(p.brandId)!;
            const showBrand = groupByBrand && brand.id !== lastBrand;
            lastBrand = brand.id;
            return [
              showBrand && (
                <tr key={`${brand.id}-h`}>
                  <td className="sticky left-0 z-10 border-b border-zinc-200 bg-zinc-50 px-3 py-1 text-[11px] font-semibold text-zinc-600">{brand.name}</td>
                  <td className="border-b border-zinc-200 bg-zinc-50" colSpan={ctx.days.length} />
                </tr>
              ),
              <tr key={p.id}>
                <td className="sticky left-0 z-10 border-b border-r border-zinc-200 bg-white px-3 py-1">
                  <div className="text-[12.5px] font-medium text-zinc-800">
                    {groupByBrand ? p.name : `${brand.name} ${p.name}`}
                    {p.minStaff > 1 && <span className="ml-1.5 rounded bg-zinc-100 px-1 text-[10px] text-zinc-600">needs {p.minStaff}</span>}
                  </div>
                  <div className="text-[10.5px] text-zinc-400">{calendarLabel(p)}</div>
                </td>
                {ctx.days.map((d) => {
                  const pd = coverage.at(p.id, d);
                  const r = ctx.req(p.id, d);
                  const names = [
                    ...pd.primaries.map((id) => ctx.employee.get(id)!.name),
                    ...pd.coverers.map((id) => `${ctx.employee.get(id)!.name} (cover)`),
                  ];
                  const status = !pd.operates ? "closed" : pd.have < pd.need ? "gap" : pd.coverers.length > 0 ? "cover" : "ok";
                  return (
                    <td key={d} className={cn("border-b border-zinc-100 p-[1.5px]", focus.date === d && "bg-indigo-50/70")}>
                      <button
                        onClick={() => m.setFocus({ date: d, employeeIds: [...pd.primaries, ...pd.coverers, ...(ctx.primariesOf.get(p.id) ?? [])] })}
                        title={`${brand.name} ${p.name}, ${formatDay(d)}${r.note ? ` (${r.note})` : ""}\n${pd.operates ? `${pd.have} of ${pd.need} staffed${names.length ? `: ${names.join(", ")}` : ""}` : "Closed"}`}
                        className={cn(
                          "grid h-7 w-full min-w-[24px] place-items-center rounded-[5px] text-[10px] font-semibold tabular-nums",
                          status === "closed" && "hatch text-transparent",
                          status === "gap" && "bg-red-500 text-white",
                          status === "cover" && "bg-amber-200 text-amber-900",
                          status === "ok" && "bg-emerald-100 text-emerald-800",
                          r.reason === "OVERRIDE" && pd.operates && "ring-2 ring-inset ring-indigo-400",
                        )}
                      >
                        {pd.operates ? `${pd.have}/${pd.need}` : ""}
                      </button>
                    </td>
                  );
                })}
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-3 px-3 py-2 text-[11px] text-zinc-500">
        <Key c="bg-emerald-100" l="Covered by own team" />
        <Key c="bg-amber-200" l="Covered thanks to a backup or borrowed person" />
        <Key c="bg-red-500" l="Short" />
        <Key c="hatch ring-1 ring-inset ring-zinc-200" l="Closed" />
        <Key c="bg-white ring-2 ring-inset ring-indigo-400" l="Date rule (sale day, closure)" />
      </div>
    </div>
  );
}

function Key({ c, l }: { c: string; l: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-3 rounded-[3px]", c)} />
      {l}
    </span>
  );
}
