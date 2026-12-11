"use client";

import { calendarLabel } from "@/engine/calendar";
import { formatDay, weekday, WEEKDAY_SHORT } from "@/engine/dates";
import type { Process } from "@/engine/types";
import { cn } from "../ui";
import { useRoster } from "./model";

/**
 * Coverage heatmap: rows are processes, columns are days, cells show staffed/required.
 *   grey   = met by the brand's own team
 *   black  = met, but only because a backup or borrowed person is covering
 *   red    = short (shows staffed/required)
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
            <th className="sticky left-0 z-10 min-w-44 max-w-44 border-b border-neutral-100 bg-white px-4 py-2 text-left text-xs font-normal text-neutral-400">
              Process
            </th>
            {ctx.days.map((d) => (
              <th key={d} className={cn("min-w-[30px] border-b border-neutral-100 bg-white py-1.5 text-center font-normal", focus.date === d && "bg-neutral-100")}>
                <div className="text-[10px] text-neutral-400">{WEEKDAY_SHORT[weekday(d)][0]}</div>
                <div className={cn("text-xs tabular-nums", weekday(d) === 6 || ctx.holidays.has(d) ? "text-neutral-400" : "font-medium text-neutral-800")}>{Number(d.slice(8))}</div>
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
                  <td className="sticky left-0 z-10 bg-white px-4 pb-1 pt-4 text-xs font-medium text-neutral-900">{brand.name}</td>
                  <td className="bg-white" colSpan={ctx.days.length} />
                </tr>
              ),
              <tr key={p.id}>
                <td className="sticky left-0 z-10 bg-white px-4 py-1">
                  <div className="text-[13px] text-neutral-900">
                    {groupByBrand ? p.name : `${brand.name} ${p.name}`}
                    {p.minStaff > 1 && <span className="ml-1.5 text-[11px] text-neutral-400">needs {p.minStaff}</span>}
                  </div>
                  <div className="text-[11px] text-neutral-400">{calendarLabel(p)}</div>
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
                    <td key={d} className={cn("p-[2px]", focus.date === d && "bg-neutral-100")}>
                      <button
                        onClick={() => m.setFocus({ date: d, employeeIds: [...pd.primaries, ...pd.coverers, ...(ctx.primariesOf.get(p.id) ?? [])] })}
                        title={`${brand.name} ${p.name}, ${formatDay(d)}${r.note ? ` (${r.note})` : ""}\n${pd.operates ? `${pd.have} of ${pd.need} staffed${names.length ? `: ${names.join(", ")}` : ""}` : "Closed"}`}
                        className={cn(
                          "grid h-8 w-full min-w-[26px] place-items-center rounded-md text-[10px] font-medium tabular-nums transition hover:ring-1 hover:ring-neutral-400",
                          status === "closed" && "hatch",
                          status === "gap" && "bg-red-50 text-red-700 ring-1 ring-inset ring-red-400",
                          status === "cover" && "bg-neutral-900 text-white",
                          status === "ok" && "bg-neutral-100 text-neutral-500",
                          r.reason === "OVERRIDE" && pd.operates && status !== "gap" && "ring-1 ring-inset ring-neutral-900",
                        )}
                      >
                        {status === "gap" || pd.need > 1 ? `${pd.have}/${pd.need}` : ""}
                      </button>
                    </td>
                  );
                })}
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-4 px-4 pb-4 pt-3 text-xs text-neutral-500">
        <Key c="bg-neutral-100" l="Covered by own team" />
        <Key c="bg-neutral-900" l="Covered by a backup" />
        <Key c="bg-red-50 ring-1 ring-inset ring-red-400" l="Short" />
        <Key c="hatch" l="Closed" />
        <Key c="bg-white ring-1 ring-inset ring-neutral-900" l="Date rule" />
      </div>
    </div>
  );
}

function Key({ c, l }: { c: string; l: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-sm", c)} />
      {l}
    </span>
  );
}
