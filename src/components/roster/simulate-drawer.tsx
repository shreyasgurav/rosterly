"use client";

import { ArrowRight, CircleCheck, FlaskConical, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { approveLeaveAction } from "@/app/actions";
import { formatDateList, formatDay } from "@/engine/dates";
import { simulate, type ImpactResult } from "@/engine/impact";
import type { EntryChange, LeaveType } from "@/engine/types";
import type { LeaveRow } from "@/lib/repo";
import { useToast } from "../toast";
import { Badge, Button, cn, Drawer, Field, Input, Select } from "../ui";
import { useRoster } from "./model";

/**
 * "What if": try a leave or sick day on a COPY of the roster, see what breaks,
 * pick a fix, then approve. Nothing is saved until the manager confirms.
 */
export function SimulateDrawer({
  open,
  onClose,
  revision,
  pendingLeaves,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  revision: number;
  pendingLeaves: LeaveRow[];
  prefill?: LeaveRow | null;
}) {
  const m = useRoster();
  const router = useRouter();
  const toast = useToast();
  const [leaveId, setLeaveId] = useState<string | undefined>();
  const [employeeId, setEmployeeId] = useState("");
  const [start, setStart] = useState(m.ctx.days[0]);
  const [end, setEnd] = useState(m.ctx.days[0]);
  const [type, setType] = useState<LeaveType>("PLANNED");
  const [result, setResult] = useState<ImpactResult | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = (l: LeaveRow) => {
    setLeaveId(l.id);
    setEmployeeId(l.employeeId);
    setStart(l.startDate < m.ctx.days[0] ? m.ctx.days[0] : l.startDate);
    setEnd(l.endDate > m.ctx.days[m.ctx.days.length - 1] ? m.ctx.days[m.ctx.days.length - 1] : l.endDate);
    setType(l.type);
    setResult(null);
    setChosen({});
  };

  useEffect(() => {
    if (open && prefill) load(prefill);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill?.id]);

  const valid = employeeId && start && end && end >= start;
  const run = () => {
    if (!valid) return;
    setChosen({});
    setResult(simulate(m.input, m.list, { kind: "LEAVE", employeeId, startDate: start, endDate: end, leaveType: type }));
  };

  // Ready-made examples picked from the data, so a reviewer can try the hard cases in one click.
  const scenarios = useMemo(() => buildScenarios(m), [m]);
  const runScenario = (sc: Scenario) => {
    setLeaveId(undefined);
    setEmployeeId(sc.employeeId);
    setStart(sc.start);
    setEnd(sc.end);
    setType("PLANNED");
    setChosen({});
    setResult(simulate(m.input, m.list, { kind: "LEAVE", employeeId: sc.employeeId, startDate: sc.start, endDate: sc.end, leaveType: "PLANNED" }));
  };

  const chosenChanges: EntryChange[] = useMemo(() => {
    if (!result) return [];
    return Object.entries(chosen).flatMap(([issueId, fixId]) => result.suggestions[issueId]?.find((s) => s.id === fixId)?.changes ?? []);
  }, [chosen, result]);

  const name = m.ctx.employee.get(employeeId)?.name ?? "";
  const approve = async (mode: "only" | "auto" | "chosen") => {
    setSaving(mode);
    const extra = mode === "auto" ? result!.autoRepair.changes : mode === "chosen" ? chosenChanges : [];
    const r = await approveLeaveAction({
      month: m.month,
      revision,
      leave: { id: leaveId, employeeId, startDate: start, endDate: end, type },
      extraChanges: extra,
      summary: `Approved ${type.toLowerCase().replace("_", "-")} for ${name} on ${formatDateList([start, end].filter((d, i, a) => a.indexOf(d) === i))}${mode === "auto" ? ` with auto-fix (${extra.length} cell change${extra.length === 1 ? "" : "s"})` : mode === "chosen" ? " with chosen fixes" : ""}.`,
    });
    setSaving(null);
    if (!r.ok) {
      toast({ tone: "error", title: "Not saved", body: r.error });
      if (r.conflict) router.refresh();
      return;
    }
    toast({ tone: "success", title: "Leave approved and roster updated", body: "The change log has a record of what moved." });
    setResult(null);
    onClose();
    router.refresh();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <FlaskConical className="size-4 text-neutral-900" /> What if someone is unavailable?
        </span>
      }
      subtitle="Tries the change on a copy of the roster. Nothing is saved until you approve."
      footer={
        result && (
          <>
            <Button variant="ghost" onClick={() => approve("only")} loading={saving === "only"} disabled={!!saving}>
              Approve leave only
            </Button>
            {chosenChanges.length > 0 && (
              <Button variant="secondary" onClick={() => approve("chosen")} loading={saving === "chosen"} disabled={!!saving}>
                Approve + chosen fixes
              </Button>
            )}
            <Button variant="primary" onClick={() => approve("auto")} loading={saving === "auto"} disabled={!!saving || result.autoRepair.changes.length === 0}>
              <Wand2 className="size-4" /> Approve + auto-fix
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        {pendingLeaves.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-neutral-500">Pending requests this month</div>
            <div className="flex flex-wrap gap-1.5">
              {pendingLeaves.map((l) => (
                <button
                  key={l.id}
                  onClick={() => load(l)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-left text-xs transition",
                    leaveId === l.id ? "border-neutral-200 bg-neutral-100" : "border-neutral-200 hover:bg-neutral-50",
                  )}
                >
                  <div className="font-medium">{m.ctx.employee.get(l.employeeId)?.name}</div>
                  <div className="text-neutral-500">
                    {formatDateList([l.startDate, l.endDate].filter((d, i, a) => a.indexOf(d) === i))} · {l.type.toLowerCase().replace("_", "-")}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {scenarios.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs text-neutral-500">Try an example</div>
            <div className="grid grid-cols-2 gap-2">
              {scenarios.map((sc) => (
                <button
                  key={sc.title}
                  onClick={() => runScenario(sc)}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-left transition hover:bg-neutral-50",
                    !leaveId && employeeId === sc.employeeId && start === sc.start ? "border-neutral-900" : "border-neutral-200",
                  )}
                >
                  <div className="text-[13px] font-medium text-neutral-900">{sc.title}</div>
                  <div className="mt-0.5 text-xs text-neutral-500">{sc.detail}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Person" className="col-span-2">
            <Select
              value={employeeId}
              onChange={(e) => {
                setEmployeeId(e.target.value);
                setLeaveId(undefined);
                setResult(null);
              }}
            >
              <option value="">Choose a person</option>
              {m.ctx.pods.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {m.ctx.employees
                    .filter((e) => e.podId === p.id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="From">
            <Input type="date" value={start} min={m.ctx.days[0]} max={m.ctx.days.at(-1)} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); setResult(null); }} />
          </Field>
          <Field label="To">
            <Input type="date" value={end} min={start} max={m.ctx.days.at(-1)} onChange={(e) => { setEnd(e.target.value); setResult(null); }} />
          </Field>
          <Field label="Type" className="col-span-2">
            <Select value={type} onChange={(e) => { setType(e.target.value as LeaveType); setResult(null); }}>
              <option value="PLANNED">Planned leave</option>
              <option value="SICK">Sick leave</option>
              <option value="COMP_OFF">Comp-off</option>
            </Select>
          </Field>
        </div>
        <Button variant="primary" onClick={run} disabled={!valid} className="w-full">
          Preview impact <ArrowRight className="size-4" />
        </Button>

        {result && <ImpactView result={result} chosen={chosen} setChosen={setChosen} />}
      </div>
    </Drawer>
  );
}

function ImpactView({ result, chosen, setChosen }: { result: ImpactResult; chosen: Record<string, string>; setChosen: (c: Record<string, string>) => void }) {
  const { ctx } = useRoster();
  const errorsNew = result.newIssues.filter((i) => i.severity === "ERROR");
  return (
    <div className="animate-in space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Box label="Errors now" value={result.before.errors} />
        <Box label="After change" value={result.after.errors} bad={result.after.errors > result.before.errors} />
        <Box label="After auto-fix" value={result.autoRepair.errorsAfter} good={result.autoRepair.errorsAfter <= result.before.errors} />
      </div>

      {errorsNew.length === 0 ? (
        <div className="flex gap-2 rounded-xl bg-emerald-50 p-3 text-[13px] text-emerald-800">
          <CircleCheck className="mt-0.5 size-4 shrink-0" /> Safe to approve. This creates no new errors.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs text-neutral-400">What breaks</div>
          {errorsNew.map((i) => (
            <div key={i.id} className="rounded-xl border border-neutral-200/80 p-3.5">
              <div className="flex gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-red-500" />
                <div>
                  <div className="text-[13px] font-medium text-neutral-900">{i.title}</div>
                  <div className="text-xs text-neutral-500">{i.message}</div>
                </div>
              </div>
              {(result.suggestions[i.id] ?? []).length > 0 && (
                <div className="mt-2.5 space-y-1.5 pl-6">
                  <div className="text-[11px] font-medium text-neutral-500">Pick a fix</div>
                  {result.suggestions[i.id].filter((s) => s.changes.length > 0).map((s) => (
                    <label key={s.id} className={cn("flex cursor-pointer gap-2 rounded-md border bg-white p-2 text-xs", chosen[i.id] === s.id ? "border-neutral-200 ring-2 ring-neutral-300" : "border-neutral-200")}>
                      <input
                        type="radio"
                        name={i.id}
                        className="mt-0.5 accent-neutral-900"
                        checked={chosen[i.id] === s.id}
                        onChange={() => setChosen({ ...chosen, [i.id]: s.id })}
                      />
                      <div className="min-w-0">
                        <div className="font-medium">{s.title}</div>
                        <div className="text-neutral-500">{s.detail}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {s.resolves && <Badge tone="green">Fixes it</Badge>}
                          {s.newIssues.map((n) => (
                            <Badge key={n.id} tone={n.severity === "ERROR" ? "red" : "amber"}>
                              {n.title}
                            </Badge>
                          ))}
                          {!s.auto && <Badge tone="gray">Your call</Badge>}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {result.resolvedIssues.length > 0 && (
        <div className="text-xs text-emerald-700">Also resolves: {result.resolvedIssues.map((i) => i.title).join("; ")}</div>
      )}

      <div className="rounded-xl border border-neutral-200/80 p-3">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <Wand2 className="size-4 text-neutral-900" /> Auto-fix plan
          <span className="text-xs font-normal text-neutral-500">only touches the affected week, never locked cells</span>
        </div>
        {result.autoRepair.steps.length === 0 ? (
          <p className="mt-1.5 text-xs text-neutral-600">No automatic fix is available. Pick a fix above or approve and decide later.</p>
        ) : (
          <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-xs text-neutral-700">
            {result.autoRepair.steps.map((s, idx) => (
              <li key={idx}>{s}</li>
            ))}
          </ol>
        )}
        {result.autoRepair.remaining.length > 0 && (
          <p className="mt-2 text-xs text-red-600">Still open after auto-fix: {result.autoRepair.remaining.map((i) => i.title).join("; ")}</p>
        )}
        {result.affectedEmployees.length > 0 && (
          <p className="mt-2 text-[11px] text-neutral-500">
            People affected: {result.affectedEmployees.map((id) => ctx.employee.get(id)?.name).join(", ")} · dates {formatDateList(result.affectedDates)}
          </p>
        )}
      </div>
      <p className="text-[11px] text-neutral-400">Simulated on {formatDay(result.affectedDates[0] ?? ctx.days[0])} onwards with the same engine that validates the roster.</p>
    </div>
  );
}

function Box({ label, value, bad, good }: { label: string; value: number; bad?: boolean; good?: boolean }) {
  return (
    <div className="rounded-xl bg-neutral-50 py-3">
      <div className={cn("text-xl font-semibold tabular-nums", bad && "text-red-600", good && "text-emerald-600")}>{value}</div>
      <div className="text-[11px] text-neutral-500">{label}</div>
    </div>
  );
}

interface Scenario {
  title: string;
  detail: string;
  employeeId: string;
  start: string;
  end: string;
}

/** Finds the interesting cases in whatever data is loaded: a sole owner with and without a backup, a team member, a busy backup. */
function buildScenarios(m: ReturnType<typeof useRoster>): Scenario[] {
  const { ctx, entries } = m;
  const days = ctx.days;
  const name = (id: string) => ctx.employee.get(id)?.name.split(" ")[0] ?? id;
  const brandOf = (pid: string) => ctx.brand.get(ctx.process.get(pid)!.brandId)!.name;
  const working = (id: string, d: string) => entries.get(`${id}|${d}`)?.state === "WORKING";
  // First day from mid-month on where the person is working, so the example always changes something.
  const dayFor = (id: string) => days.slice(11).find((d) => working(id, d)) ?? days[11];
  const fmt = (a: string, b: string) => formatDateList(days.slice(days.indexOf(a), days.indexOf(b) + 1));
  const out: Scenario[] = [];
  const used = new Set<string>();
  const push = (title: string, id: string, len: number, why: string) => {
    if (!id || used.has(id)) return;
    used.add(id);
    const start = dayFor(id);
    const end = days[Math.min(days.indexOf(start) + len - 1, days.length - 1)];
    out.push({ title, detail: `${name(id)}, ${fmt(start, end)}: ${why}`, employeeId: id, start, end });
  };

  const sevenDay = ctx.processes.filter((p) => p.operatingWeekdays.length === 7 && (ctx.primariesOf.get(p.id) ?? []).length === 1);
  const noBackup = sevenDay.find((p) => (ctx.backupsOf.get(p.id) ?? []).length === 0);
  if (noBackup) push("Sole owner, no backup", ctx.primariesOf.get(noBackup.id)![0], 1, `only person on ${brandOf(noBackup.id)}`);
  const withBackup = sevenDay.find((p) => (ctx.backupsOf.get(p.id) ?? []).length > 0);
  if (withBackup) push("Sole owner, has a backup", ctx.primariesOf.get(withBackup.id)![0], 1, `${brandOf(withBackup.id)} has a backup`);
  const team = ctx.processes.find((p) => (ctx.primariesOf.get(p.id) ?? []).length >= 2);
  if (team) push("One of a team is out", ctx.primariesOf.get(team.id)![0], 2, `can ${brandOf(team.id)} absorb it?`);
  const coverDays = new Map<string, number>();
  for (const e of m.list) if (e.covers.length) coverDays.set(e.employeeId, (coverDays.get(e.employeeId) ?? 0) + 1);
  const busiest = [...coverDays.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (busiest) push("A backup is out for a week", busiest, 5, "who covers the cover?");
  return out;
}
