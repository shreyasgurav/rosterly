"use client";

import { CalendarRange, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { deleteBrandAction, deleteDayRuleAction, deleteProcessAction, saveBrandAction, saveDayRuleAction, saveProcessAction } from "@/app/actions";
import { CALENDAR_PRESETS, calendarLabel, detectPreset, type CalendarPreset } from "@/engine/calendar";
import { formatDay } from "@/engine/dates";
import type { Brand, Process } from "@/engine/types";
import { Badge, Button, Card, Checkbox, Field, Input, Modal, Select } from "../ui";
import { PeoplePicker, useAction, WeekdayPicker, type PersonOption } from "./shared";

export interface ProcessRow extends Process {
  primaries: string[];
  backups: string[];
  rules: { id: string; date: string; operates: boolean | null; minStaff: number | null; note: string | null }[];
}
export interface BrandRow extends Brand {
  processes: ProcessRow[];
}

const PROCESS_NAMES = ["CS", "ACC", "NDR", "Retention", "Order Support"];

type Draft = Omit<ProcessRow, "id" | "rules" | "active"> & { id?: string; active: boolean };

export function BrandsTab({ brands, people }: { brands: BrandRow[]; people: PersonOption[] }) {
  const [proc, setProc] = useState<Draft | null>(null);
  const [brand, setBrand] = useState<{ id?: string; name: string; active: boolean } | null>(null);
  const [rule, setRule] = useState<{ brand: BrandRow; processId: string; date: string; mode: "staff" | "closed"; minStaff: number; note: string } | null>(null);
  const [del, setDel] = useState<{ kind: "brand" | "process"; id: string; name: string } | null>(null);
  const { pending, run } = useAction();
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? id;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-neutral-600">
          {brands.length} brands. Add a client here, no code change needed.
        </p>
        <Button variant="primary" size="sm" onClick={() => setBrand({ name: "", active: true })}>
          <Plus className="size-4" /> Add brand
        </Button>
      </div>

      {brands.map((b) => {
        const team = new Set(b.processes.flatMap((p) => p.primaries));
        return (
          <Card key={b.id} className={b.active ? "" : "opacity-60"}>
            <div className="flex items-center justify-between gap-3 border-b border-neutral-100 px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold">{b.name}</span>
                <Badge tone={team.size <= 1 ? "amber" : "indigo"}>{team.size === 0 ? "No team" : team.size === 1 ? "Single person" : `${team.size} people`}</Badge>
                {b.processes.some((p) => p.operatingWeekdays.length === 7) && team.size === 1 && !b.processes.some((p) => p.backups.length) && (
                  <Badge tone="red">7-day, no backup</Badge>
                )}
                {!b.active && <Badge tone="gray">Inactive</Badge>}
              </div>
              <div className="flex gap-1">
                <Button size="xs" variant="ghost" onClick={() => setRule({ brand: b, processId: b.processes[0]?.id ?? "", date: "", mode: "staff", minStaff: 2, note: "" })} disabled={!b.processes.length}>
                  <CalendarRange className="size-3.5" /> Date rule
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    setProc({
                      brandId: b.id,
                      name: "",
                      operatingWeekdays: CALENDAR_PRESETS.MON_SAT.operatingWeekdays,
                      operatesOnHolidays: false,
                      minStaff: 1,
                      active: true,
                      primaries: [...team].slice(0, 1),
                      backups: [],
                    })
                  }
                >
                  <Plus className="size-3.5" /> Process
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setBrand({ id: b.id, name: b.name, active: b.active })} aria-label="Edit brand">
                  <Pencil className="size-3.5" />
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setDel({ kind: "brand", id: b.id, name: b.name })} aria-label="Delete brand">
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-neutral-100">
                {b.processes.map((p) => (
                  <tr key={p.id} className={p.active ? "group" : "group opacity-50"}>
                    <td className="w-40 px-5 py-2 font-medium">{p.name}</td>
                    <td className="w-48 text-neutral-600">{calendarLabel(p)}</td>
                    <td className="w-24 text-neutral-600">needs {p.minStaff}</td>
                    <td className="text-neutral-700">
                      {p.primaries.map(name).join(", ") || <span className="text-red-600">Nobody assigned</span>}
                      {p.backups.length > 0 && <span className="text-neutral-400"> · backup {p.backups.map(name).join(", ")}</span>}
                    </td>
                    <td className="text-xs text-neutral-500">
                      {p.rules.map((r) => (
                        <span key={r.id} className="mr-1 inline-flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-900">
                          {formatDay(r.date)}: {r.operates === false ? "closed" : `needs ${r.minStaff}`}
                          <button onClick={() => run(() => deleteDayRuleAction(r.id), "Date rule removed")} className="text-neutral-500 hover:text-red-600" aria-label="Remove rule">
                            ×
                          </button>
                        </span>
                      ))}
                    </td>
                    <td className="w-28 whitespace-nowrap px-5 text-right opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                      <Button size="xs" variant="ghost" onClick={() => setProc({ ...p })} aria-label="Edit process">
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => setDel({ kind: "process", id: p.id, name: `${b.name} ${p.name}` })} aria-label="Delete process">
                        <Trash2 className="size-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        );
      })}

      {brand && (
        <Modal
          open
          onClose={() => setBrand(null)}
          title={brand.id ? "Edit brand" : "Add brand"}
          subtitle={brand.id ? undefined : "Then add its processes and assign people."}
          footer={
            <>
              <Button variant="ghost" onClick={() => setBrand(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                onClick={() =>
                  run(
                    async () => {
                      const r = await saveBrandAction(brand);
                      if (r.ok && !brand.id && r.data) {
                        setProc({
                          brandId: r.data.id,
                          name: "CS",
                          operatingWeekdays: CALENDAR_PRESETS.MON_SAT.operatingWeekdays,
                          operatesOnHolidays: false,
                          minStaff: 1,
                          active: true,
                          primaries: [],
                          backups: [],
                        });
                      }
                      return r;
                    },
                    brand.id ? "Brand updated" : "Brand added, now add its first process",
                    () => setBrand(null),
                  )
                }
              >
                Save
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="Brand name">
              <Input value={brand.name} onChange={(e) => setBrand({ ...brand, name: e.target.value })} autoFocus placeholder="e.g. Tealeaf Botanicals" />
            </Field>
            <Checkbox label="Active" checked={brand.active} onChange={(v) => setBrand({ ...brand, active: v })} />
          </div>
        </Modal>
      )}

      {proc && <ProcessModal draft={proc} setDraft={setProc} people={people} pending={pending} run={run} />}

      {rule && (
        <Modal
          open
          onClose={() => setRule(null)}
          title={`Date rule for ${rule.brand.name}`}
          subtitle="For one date only: a sale day that needs more people, or a day the process is closed."
          footer={
            <>
              <Button variant="ghost" onClick={() => setRule(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                disabled={!rule.date || !rule.processId}
                onClick={() =>
                  run(
                    () =>
                      saveDayRuleAction({
                        processId: rule.processId,
                        date: rule.date,
                        operates: rule.mode === "closed" ? false : null,
                        minStaff: rule.mode === "staff" ? rule.minStaff : null,
                        note: rule.note,
                      }),
                    "Date rule saved",
                    () => setRule(null),
                  )
                }
              >
                Save
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Process">
              <Select value={rule.processId} onChange={(e) => setRule({ ...rule, processId: e.target.value })}>
                {rule.brand.processes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date">
              <Input type="date" value={rule.date} onChange={(e) => setRule({ ...rule, date: e.target.value })} />
            </Field>
            <Field label="Rule">
              <Select value={rule.mode} onChange={(e) => setRule({ ...rule, mode: e.target.value as "staff" | "closed" })}>
                <option value="staff">Needs a different headcount</option>
                <option value="closed">Closed that day</option>
              </Select>
            </Field>
            {rule.mode === "staff" && (
              <Field label="People needed">
                <Input type="number" min={1} max={10} value={rule.minStaff} onChange={(e) => setRule({ ...rule, minStaff: Number(e.target.value) })} />
              </Field>
            )}
            <Field label="Note" className="col-span-2">
              <Input value={rule.note} onChange={(e) => setRule({ ...rule, note: e.target.value })} placeholder="e.g. Diwali sale" />
            </Field>
          </div>
        </Modal>
      )}

      <Modal
        open={!!del}
        onClose={() => setDel(null)}
        title={`Delete ${del?.name}?`}
        subtitle={del?.kind === "brand" ? "Deletes all its processes, assignments and date rules. Mark it inactive instead to keep history." : "Deletes its assignments and date rules."}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() => run(() => (del!.kind === "brand" ? deleteBrandAction(del!.id) : deleteProcessAction(del!.id)), "Deleted", () => setDel(null))}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-neutral-600">Existing roster cells stay; cover duties on this process are dropped the next time the roster loads.</p>
      </Modal>
    </div>
  );
}

function ProcessModal({
  draft,
  setDraft,
  people,
  pending,
  run,
}: {
  draft: Draft;
  setDraft: (d: Draft | null) => void;
  people: PersonOption[];
  pending: boolean;
  run: ReturnType<typeof useAction>["run"];
}) {
  const preset = detectPreset(draft);
  const choose = (p: CalendarPreset) => {
    if (p === "CUSTOM") return setDraft({ ...draft, operatingWeekdays: [0, 1, 2, 3, 4], operatesOnHolidays: false });
    setDraft({ ...draft, operatingWeekdays: [...CALENDAR_PRESETS[p].operatingWeekdays], operatesOnHolidays: CALENDAR_PRESETS[p].operatesOnHolidays });
  };
  const sevenDaySolo = draft.operatingWeekdays.length === 7 && draft.primaries.length <= draft.minStaff && draft.backups.length === 0;
  return (
    <Modal
      open
      width="max-w-2xl"
      onClose={() => setDraft(null)}
      title={draft.id ? `Edit ${draft.name}` : "Add process"}
      subtitle="A process has its own operating calendar and team."
      footer={
        <>
          <Button variant="ghost" onClick={() => setDraft(null)}>
            Cancel
          </Button>
          <Button variant="primary" loading={pending} onClick={() => run(() => saveProcessAction(draft), "Process saved", () => setDraft(null))}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Process name">
          <Input list="process-names" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="CS, ACC, NDR, Retention..." />
          <datalist id="process-names">
            {PROCESS_NAMES.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Field>
        <Field label="People needed per day">
          <Input type="number" min={1} max={10} value={draft.minStaff} onChange={(e) => setDraft({ ...draft, minStaff: Number(e.target.value) })} />
        </Field>
        <Field label="Operating calendar" className="col-span-2">
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(CALENDAR_PRESETS) as (keyof typeof CALENDAR_PRESETS)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => choose(k)}
                className={`rounded-lg border p-2.5 text-left text-[13px] ${preset === k ? "border-neutral-900 bg-neutral-100 ring-2 ring-neutral-300" : "border-neutral-200 hover:bg-neutral-50"}`}
              >
                <div className="font-medium">{CALENDAR_PRESETS[k].short}</div>
                <div className="text-xs text-neutral-500">{CALENDAR_PRESETS[k].label}</div>
              </button>
            ))}
            <button
              type="button"
              onClick={() => choose("CUSTOM")}
              className={`rounded-lg border p-2.5 text-left text-[13px] ${preset === "CUSTOM" ? "border-neutral-900 bg-neutral-100 ring-2 ring-neutral-300" : "border-neutral-200 hover:bg-neutral-50"}`}
            >
              <div className="font-medium">Custom</div>
              <div className="text-xs text-neutral-500">Pick the days and holiday rule</div>
            </button>
          </div>
          {preset === "CUSTOM" && (
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <WeekdayPicker value={draft.operatingWeekdays} onChange={(v) => setDraft({ ...draft, operatingWeekdays: v })} />
              <Checkbox label="Runs on public holidays" checked={draft.operatesOnHolidays} onChange={(v) => setDraft({ ...draft, operatesOnHolidays: v })} />
            </div>
          )}
        </Field>
        <Field label="Primary (counts whenever they work)">
          <PeoplePicker people={people} value={draft.primaries} onChange={(v) => setDraft({ ...draft, primaries: v, backups: draft.backups.filter((b) => !v.includes(b)) })} />
        </Field>
        <Field label="Backup (counts only when rostered as cover)">
          <PeoplePicker people={people} value={draft.backups} onChange={(v) => setDraft({ ...draft, backups: v })} disabled={draft.primaries} />
        </Field>
        {sevenDaySolo && (
          <div className="col-span-2 rounded-lg bg-amber-50 p-3 text-[13px] text-amber-900">
            This runs 7 days with no spare person. Everyone needs a weekly off, so some days will be uncovered unless you add a backup.
          </div>
        )}
        <div className="col-span-2">
          <Checkbox label="Active" checked={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} />
        </div>
      </div>
    </Modal>
  );
}
