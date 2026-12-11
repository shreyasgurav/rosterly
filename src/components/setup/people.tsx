"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { deleteEmployeeAction, saveEmployeeAction } from "@/app/actions";
import { WEEKDAY_SHORT } from "@/engine/dates";
import type { Employee, Pod } from "@/engine/types";
import { Badge, Button, Card, Checkbox, Field, Input, Modal, Select } from "../ui";
import { useAction, WeekdayPicker } from "./shared";

export interface PersonRow extends Employee {
  owns: string[];
  backs: string[];
  isLead: boolean;
}

export function PeopleTab({ people, pods }: { people: PersonRow[]; pods: Pod[] }) {
  const [editing, setEditing] = useState<Partial<Employee> | null>(null);
  const [confirm, setConfirm] = useState<PersonRow | null>(null);
  const { pending, run } = useAction();
  const podName = (id: string | null) => pods.find((p) => p.id === id)?.name ?? "No pod";

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3">
        <div className="text-sm text-neutral-600">
          {people.length} people · {people.filter((p) => p.owns.length === 1).length} own exactly one brand
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => setEditing({ name: "", podId: pods[0]?.id ?? null, weeklyOffsPerWeek: 1, maxConsecutiveWorkDays: 6, preferredOffWeekdays: [], active: true })}
        >
          <Plus className="size-4" /> Add person
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-neutral-100 text-left text-xs text-neutral-500">
              <th className="px-5 py-2 font-medium">Person</th>
              <th className="py-2 font-medium">Pod</th>
              <th className="py-2 font-medium">Primary on</th>
              <th className="py-2 font-medium">Backup for</th>
              <th className="py-2 font-medium">Rules</th>
              <th className="py-2 font-medium">Prefers off</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {people.map((p) => (
              <tr key={p.id} className={p.active ? "group" : "group opacity-50"}>
                <td className="px-5 py-2">
                  <div className="font-medium">
                    {p.name} {p.isLead && <Badge tone="gray">Lead</Badge>} {!p.active && <Badge tone="gray">Inactive</Badge>}
                  </div>
                  <div className="text-xs text-neutral-400">{p.code}</div>
                </td>
                <td>{podName(p.podId)}</td>
                <td className="max-w-56 text-neutral-700">{p.owns.join(", ") || <span className="text-neutral-400">Floater</span>}</td>
                <td className="max-w-48 text-neutral-500">{p.backs.join(", ") || "-"}</td>
                <td className="text-xs text-neutral-500">
                  {p.weeklyOffsPerWeek} off/wk · max {p.maxConsecutiveWorkDays} in a row
                </td>
                <td className="text-xs">{p.preferredOffWeekdays.map((d) => WEEKDAY_SHORT[d]).join(", ") || <span className="text-neutral-400">None</span>}</td>
                <td className="whitespace-nowrap px-5 text-right opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                  <Button size="xs" variant="ghost" onClick={() => setEditing(p)} aria-label="Edit">
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setConfirm(p)} aria-label="Delete">
                    <Trash2 className="size-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <Modal
          open
          onClose={() => setEditing(null)}
          title={editing.id ? `Edit ${editing.name}` : "Add person"}
          subtitle="Assign them to brands from the Brands tab."
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                onClick={() =>
                  run(
                    () =>
                      saveEmployeeAction({
                        id: editing.id,
                        name: editing.name ?? "",
                        podId: editing.podId ?? null,
                        weeklyOffsPerWeek: editing.weeklyOffsPerWeek ?? 1,
                        maxConsecutiveWorkDays: editing.maxConsecutiveWorkDays ?? 6,
                        preferredOffWeekdays: editing.preferredOffWeekdays ?? [],
                        active: editing.active ?? true,
                      }),
                    editing.id ? "Person updated" : "Person added",
                    () => setEditing(null),
                  )
                }
              >
                Save
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name" className="col-span-2">
              <Input value={editing.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus />
            </Field>
            <Field label="Pod" className="col-span-2">
              <Select value={editing.podId ?? ""} onChange={(e) => setEditing({ ...editing, podId: e.target.value || null })}>
                <option value="">No pod</option>
                {pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Weekly offs per week" hint="Hard rule">
              <Input type="number" min={0} max={3} value={editing.weeklyOffsPerWeek ?? 1} onChange={(e) => setEditing({ ...editing, weeklyOffsPerWeek: Number(e.target.value) })} />
            </Field>
            <Field label="Max days in a row" hint="Hard rule">
              <Input type="number" min={1} max={13} value={editing.maxConsecutiveWorkDays ?? 6} onChange={(e) => setEditing({ ...editing, maxConsecutiveWorkDays: Number(e.target.value) })} />
            </Field>
            <Field label="Preferred off days" hint="Soft preference. Required coverage wins over it." className="col-span-2">
              <WeekdayPicker value={editing.preferredOffWeekdays ?? []} onChange={(v) => setEditing({ ...editing, preferredOffWeekdays: v })} />
            </Field>
            <div className="col-span-2">
              <Checkbox label="Active (included in new rosters)" checked={editing.active ?? true} onChange={(v) => setEditing({ ...editing, active: v })} />
            </div>
          </div>
        </Modal>
      )}

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={`Delete ${confirm?.name}?`}
        subtitle="Removes their assignments, leave and roster cells. To keep history, mark them inactive instead."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteEmployeeAction(confirm!.id), "Person deleted", () => setConfirm(null))}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-neutral-600">
          {confirm?.owns.length ? `They are the primary on ${confirm.owns.join(", ")}. Those processes will need a new owner.` : "They have no primary assignments."}
        </p>
      </Modal>
    </Card>
  );
}
