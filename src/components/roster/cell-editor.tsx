"use client";

import { Lock, Unlock } from "lucide-react";
import { useMemo, useState } from "react";
import { entryKey } from "@/engine/context";
import { formatDay } from "@/engine/dates";
import { applyChanges } from "@/engine/suggestions";
import { validate } from "@/engine/validator";
import type { DayState, ISODate } from "@/engine/types";
import { Badge, Button, cn } from "../ui";
import { brandsOf, STATE_META, STATE_ORDER, useRoster } from "./model";

/**
 * Click a cell, pick a state or a cover duty, and see the effect BEFORE saving:
 * the edit is applied to a copy of the roster and validated in the browser.
 */
export function CellEditor({ employeeId, date, rect, onClose }: { employeeId: string; date: ISODate; rect: DOMRect; onClose: () => void }) {
  const m = useRoster();
  const { ctx } = m;
  const current = m.entries.get(entryKey(employeeId, date))!;
  const [state, setState] = useState<DayState>(current.state);
  const [covers, setCovers] = useState<string[]>(current.covers);
  // Manual edits lock the cell by default, so a later regenerate keeps the manager's decision.
  const [lockChoice, setLockChoice] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const emp = ctx.employee.get(employeeId)!;

  const backupBrands = brandsOf(ctx, employeeId, "BACKUP");
  const ownBrands = brandsOf(ctx, employeeId, "PRIMARY");
  const podBrands = [
    ...new Set(
      ctx.employees
        .filter((e) => e.podId === emp.podId && e.id !== employeeId)
        .flatMap((e) => brandsOf(ctx, e.id, "PRIMARY")),
    ),
  ].filter((b) => !backupBrands.includes(b) && !ownBrands.includes(b));

  const procsFor = (brandId: string) => {
    const operating = (ctx.processesOfBrand.get(brandId) ?? []).filter((p) => ctx.req(p.id, date).operates).map((p) => p.id);
    const backupOn = (ctx.backupProcsOf.get(employeeId) ?? []).filter((p) => operating.includes(p));
    return backupOn.length ? backupOn : operating;
  };
  const coversBrand = (b: string) => covers.some((p) => ctx.process.get(p)?.brandId === b);
  const toggleBrand = (b: string) =>
    setCovers((cs) => (coversBrand(b) ? cs.filter((p) => ctx.process.get(p)?.brandId !== b) : [...cs, ...procsFor(b)].sort()));

  const contentChanged = state !== current.state || covers.join() !== current.covers.join();
  const locked = lockChoice ?? (contentChanged ? true : current.locked);
  const dirty = contentChanged || locked !== current.locked;
  const change = { employeeId, date, state, covers: state === "WORKING" ? covers : [], locked };

  const preview = useMemo(() => {
    if (!dirty) return null;
    const after = validate(ctx, applyChanges(m.entries, [change]));
    const before = new Set(m.issues.map((i) => i.id));
    const afterIds = new Set(after.map((i) => i.id));
    return {
      added: after.filter((i) => !before.has(i.id) && i.severity !== "INFO"),
      removed: m.issues.filter((i) => !afterIds.has(i.id) && i.severity !== "INFO"),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, covers.join(), m.entries]);

  const duties = (ctx.primaryProcsOf.get(employeeId) ?? []).map((p) => {
    const proc = ctx.process.get(p)!;
    const pd = m.coverage.at(p, date);
    return { id: p, label: `${ctx.brand.get(proc.brandId)!.name} ${proc.name}`, pd };
  });

  const width = 340;
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
  const below = rect.bottom + 8;
  const top = below + 460 > window.innerHeight ? Math.max(8, rect.top - 8 - 460) : below;

  return (
    <div className="fixed inset-0 z-40" onMouseDown={onClose}>
      <div
        className="animate-in absolute rounded-2xl border border-neutral-200 bg-white shadow-xl"
        style={{ left, top, width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="border-b border-neutral-100 px-4 py-3">
          <div className="text-sm font-semibold">{emp.name}</div>
          <div className="text-xs text-neutral-500">
            {formatDay(date)}
            {ctx.holidays.has(date) && <span className="text-neutral-500"> · {ctx.holidays.get(date)}</span>}
          </div>
          {duties.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {duties.map((d) => (
                <Badge key={d.id} tone={!d.pd.operates ? "gray" : d.pd.have < d.pd.need ? "red" : "green"}>
                  {d.label} {d.pd.operates ? `${d.pd.have}/${d.pd.need}` : "closed"}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 px-4 py-3">
          <div className="grid grid-cols-3 gap-1.5">
            {STATE_ORDER.map((s) => (
              <button
                key={s}
                disabled={m.readOnly}
                onClick={() => setState(s)}
                className={cn(
                  "rounded-lg px-2 py-1.5 text-[11.5px] font-medium ring-1 ring-inset transition",
                  STATE_META[s].chip,
                  state === s ? "ring-2 ring-neutral-900" : "opacity-80 hover:opacity-100",
                )}
              >
                {STATE_META[s].label}
              </button>
            ))}
          </div>

          {state === "WORKING" && (backupBrands.length > 0 || podBrands.length > 0) && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-neutral-500">Also covers</div>
              <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                {[...backupBrands.map((b) => [b, true] as const), ...podBrands.map((b) => [b, false] as const)].map(([b, isBackup]) => (
                  <button
                    key={b}
                    onClick={() => toggleBrand(b)}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] ring-1 ring-inset",
                      coversBrand(b) ? "bg-neutral-900 text-white ring-neutral-900" : "bg-white text-neutral-700 ring-neutral-200 hover:bg-neutral-50",
                    )}
                    title={isBackup ? "Designated backup" : "Same pod, not a designated backup"}
                  >
                    {ctx.brand.get(b)!.name}
                    {isBackup && <span className={cn("ml-1 text-[9px] font-semibold", coversBrand(b) ? "text-neutral-400" : "text-neutral-500")}>BACKUP</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button onClick={() => setLockChoice(!locked)} className="flex items-center gap-1.5 text-xs text-neutral-600 hover:text-neutral-900">
            {locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
            {locked ? "Locked: regeneration and auto-fix will keep this cell" : "Unlocked: the generator may change this cell"}
          </button>

          {preview && (
            <div className="rounded-xl bg-neutral-50 p-3 text-xs">
              {preview.added.length === 0 && preview.removed.length === 0 && <span className="text-neutral-600">No change to issues.</span>}
              {preview.removed.length > 0 && <div className="font-medium text-emerald-700">Resolves {preview.removed.length} issue(s)</div>}
              {preview.added.slice(0, 3).map((i) => (
                <div key={i.id} className={i.severity === "ERROR" ? "text-red-600" : "text-amber-700"}>
                  + {i.title}
                </div>
              ))}
              {preview.added.length > 3 && <div className="text-neutral-500">and {preview.added.length - 3} more</div>}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-neutral-100 px-4 py-2.5">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!dirty || m.readOnly}
            loading={saving}
            onClick={async () => {
              setSaving(true);
              const ok = await m.apply([change], "MANUAL_EDIT", `${emp.name} on ${formatDay(date)}: ${STATE_META[current.state].label} to ${STATE_META[state].label}${state === "WORKING" && covers.length ? " (with cover)" : ""}`);
              setSaving(false);
              if (ok) onClose();
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}
