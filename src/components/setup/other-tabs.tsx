"use client";

import { Check, FlaskConical, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  approveLeaveAction,
  createLeaveAction,
  deleteHolidayAction,
  deleteLeaveAction,
  deletePodAction,
  cancelLeaveAction,
  rejectLeaveAction,
  saveHolidayAction,
  savePodAction,
} from "@/app/actions";
import { formatDateList, formatDay } from "@/engine/dates";
import type { LeaveType } from "@/engine/types";
import type { LeaveRow } from "@/lib/repo";
import { Badge, Button, Card, Field, Input, Modal, Select } from "../ui";
import { useAction, type PersonOption } from "./shared";

// ---------------------------------------------------------------- pods

export function PodsTab({ pods, people }: { pods: { id: string; name: string; leadId: string | null; members: string[]; brands: number }[]; people: PersonOption[] }) {
  const [edit, setEdit] = useState<{ id?: string; name: string; leadId: string | null } | null>(null);
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const { pending, run } = useAction();
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? "";
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="primary" size="sm" onClick={() => setEdit({ name: "", leadId: null })}>
          <Plus className="size-4" /> Add pod
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {pods.map((p) => (
          <Card key={p.id} className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{p.name}</div>
                <div className="text-xs text-neutral-500">
                  Lead: {p.leadId ? name(p.leadId) : <span className="text-amber-600">not set</span>} · {p.brands} brands
                </div>
              </div>
              <div className="flex">
                <Button size="xs" variant="ghost" onClick={() => setEdit({ id: p.id, name: p.name, leadId: p.leadId })} aria-label="Edit pod">
                  <Pencil className="size-3.5" />
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setDel({ id: p.id, name: p.name })} aria-label="Delete pod">
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              {p.members.map((m) => (
                <Badge key={m} tone={m === p.leadId ? "indigo" : "gray"}>
                  {name(m)}
                </Badge>
              ))}
            </div>
          </Card>
        ))}
      </div>
      {edit && (
        <Modal
          open
          onClose={() => setEdit(null)}
          title={edit.id ? "Edit pod" : "Add pod"}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} onClick={() => run(() => savePodAction(edit), "Pod saved", () => setEdit(null))}>
                Save
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="Name">
              <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
            </Field>
            <Field label="Pod lead" hint="The lead is moved into this pod. One person can lead one pod.">
              <Select value={edit.leadId ?? ""} onChange={(e) => setEdit({ ...edit, leadId: e.target.value || null })}>
                <option value="">No lead</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.podName})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Modal>
      )}
      <Modal
        open={!!del}
        onClose={() => setDel(null)}
        title={`Delete ${del?.name}?`}
        subtitle="Members stay, but without a pod."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deletePodAction(del!.id), "Pod deleted", () => setDel(null))}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-neutral-600">This does not change any roster.</p>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------- holidays

export function HolidaysTab({ holidays }: { holidays: { id: string; date: string; name: string }[] }) {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const { pending, run } = useAction();
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3 border-b border-neutral-100 px-5 py-4">
        <Field label="Date">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Name" className="w-64">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Diwali" />
        </Field>
        <Button variant="primary" loading={pending} disabled={!date || name.length < 2} onClick={() => run(() => saveHolidayAction({ date, name }), "Holiday saved", () => { setDate(""); setName(""); })}>
          <Plus className="size-4" /> Add holiday
        </Button>
        <p className="ml-auto max-w-sm text-xs text-neutral-500">
          Processes that close on holidays stop needing cover. People whose processes all close get the day as a public holiday; 365-day processes keep running and the people who work earn a comp-off.
        </p>
      </div>
      <table className="w-full text-[13px]">
        <tbody className="divide-y divide-neutral-100">
          {holidays.map((h) => (
            <tr key={h.id}>
              <td className="w-48 px-5 py-2 tabular-nums">{formatDay(h.date)} {h.date.slice(0, 4)}</td>
              <td className="font-medium">{h.name}</td>
              <td className="px-5 text-right">
                <Button size="xs" variant="ghost" onClick={() => run(() => deleteHolidayAction(h.id), "Holiday removed")} aria-label="Remove holiday">
                  <Trash2 className="size-3.5" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

// ---------------------------------------------------------------- leaves

const STATUS_TONE = { PENDING: "amber", APPROVED: "green", REJECTED: "gray", CANCELLED: "gray" } as const;

export function LeavesTab({ month, leaves, people, hasRoster }: { month: string; leaves: LeaveRow[]; people: PersonOption[]; hasRoster: boolean }) {
  const [draft, setDraft] = useState<{ employeeId: string; startDate: string; endDate: string; type: LeaveType } | null>(null);
  const { pending, run } = useAction();
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3">
        <p className="max-w-2xl text-[13px] text-neutral-600">
          {hasRoster
            ? "A roster exists for this month, so approving goes through the impact preview: you see which brands go short and how to cover them before anything changes."
            : "No roster yet for this month. Approved leave will be planned around when you generate."}
        </p>
        <Button
          size="sm"
          variant="primary"
          onClick={() => setDraft({ employeeId: people[0]?.id ?? "", startDate: `${month}-01`, endDate: `${month}-01`, type: "PLANNED" })}
        >
          <Plus className="size-4" /> Leave request
        </Button>
      </div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-neutral-100 text-left text-xs text-neutral-500">
            <th className="px-5 py-2 font-medium">Person</th>
            <th className="py-2 font-medium">Dates</th>
            <th className="py-2 font-medium">Type</th>
            <th className="py-2 font-medium">Status</th>
            <th className="px-5 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {leaves.length === 0 && (
            <tr>
              <td colSpan={5} className="px-5 py-8 text-center text-neutral-500">
                No leave in this month.
              </td>
            </tr>
          )}
          {leaves.map((l) => (
            <tr key={l.id}>
              <td className="px-5 py-2 font-medium">{name(l.employeeId)}</td>
              <td className="tabular-nums">{formatDateList([l.startDate, l.endDate].filter((d, i, a) => a.indexOf(d) === i)).replace(", ", " to ")}</td>
              <td className="text-neutral-600">{l.type === "COMP_OFF" ? "Comp-off" : l.type === "SICK" ? "Sick" : "Planned"}</td>
              <td>
                <Badge tone={STATUS_TONE[l.status]}>{l.status.toLowerCase()}</Badge>
              </td>
              <td className="px-5 text-right">
                {l.status === "PENDING" && (
                  <div className="flex justify-end gap-1">
                    {hasRoster ? (
                      <Link
                        href={`/roster?month=${month}&simulate=${l.id}`}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-neutral-900 px-2 text-xs font-medium text-white hover:bg-neutral-800"
                      >
                        <FlaskConical className="size-3.5" /> Review impact
                      </Link>
                    ) : (
                      <Button
                        size="xs"
                        variant="primary"
                        loading={pending}
                        onClick={() =>
                          run(
                            () =>
                              approveLeaveAction({
                                month,
                                revision: null,
                                leave: { id: l.id, employeeId: l.employeeId, startDate: l.startDate, endDate: l.endDate, type: l.type },
                                summary: `Approved leave for ${name(l.employeeId)}`,
                              }),
                            "Leave approved",
                          )
                        }
                      >
                        <Check className="size-3.5" /> Approve
                      </Button>
                    )}
                    <Button size="xs" variant="ghost" onClick={() => run(() => rejectLeaveAction(l.id), "Leave rejected")}>
                      <X className="size-3.5" /> Reject
                    </Button>
                  </div>
                )}
                {l.status === "APPROVED" && (
                  <Button
                    size="xs"
                    variant="ghost"
                    loading={pending}
                    onClick={() => {
                      if (!window.confirm(`Cancel ${name(l.employeeId)}'s approved leave? Their days go back on the roster.`)) return;
                      run(() => cancelLeaveAction(l.id), "Leave cancelled. Roster updated.");
                    }}
                  >
                    <X className="size-3.5" /> Cancel leave
                  </Button>
                )}
                {l.status !== "APPROVED" && l.status !== "PENDING" && (
                  <Button size="xs" variant="ghost" onClick={() => run(() => deleteLeaveAction(l.id), "Deleted")} aria-label="Delete">
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {draft && (
        <Modal
          open
          onClose={() => setDraft(null)}
          title="New leave request"
          subtitle="Saved as pending. Approve it to see the impact on the roster."
          footer={
            <>
              <Button variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} onClick={() => run(() => createLeaveAction(draft), "Leave request added", () => setDraft(null))}>
                Save as pending
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Person" className="col-span-2">
              <Select value={draft.employeeId} onChange={(e) => setDraft({ ...draft, employeeId: e.target.value })}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.podName})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="From">
              <Input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value, endDate: e.target.value > draft.endDate ? e.target.value : draft.endDate })} />
            </Field>
            <Field label="To">
              <Input type="date" value={draft.endDate} min={draft.startDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
            </Field>
            <Field label="Type" className="col-span-2">
              <Select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as LeaveType })}>
                <option value="PLANNED">Planned leave</option>
                <option value="SICK">Sick leave</option>
                <option value="COMP_OFF">Comp-off</option>
              </Select>
            </Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}
