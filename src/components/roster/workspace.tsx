"use client";

import { Download, FlaskConical, Info, Send } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyChangesAction } from "@/app/actions";
import { buildContext, completeEntries, entryKey, toEntryMap } from "@/engine/context";
import { Coverage } from "@/engine/coverage";
import { formatMonth } from "@/engine/dates";
import { applyChanges } from "@/engine/suggestions";
import { countErrors, validate } from "@/engine/validator";
import type { EntryChange, ISODate, Issue, PlanningInput, RosterEntry } from "@/engine/types";
import type { LeaveRow, RosterRow } from "@/lib/repo";
import { GenerateButton } from "../overview/client";
import { useToast } from "../toast";
import { Button, cn, Segmented, Select } from "../ui";
import { CellEditor } from "./cell-editor";
import { EmployeeView } from "./employee-view";
import { CoverageHeatmap } from "./heatmap";
import { IssuesPanel } from "./issues-panel";
import { RosterCtx, type Focus, type RosterModel } from "./model";
import { PublishDialog } from "./publish-dialog";
import { SimulateDrawer } from "./simulate-drawer";
import { Legend, StaffGrid, type GridGroup } from "./staff-grid";

type View = "company" | "pod" | "brand" | "process" | "employee";

export function RosterWorkspace({ input, roster, leaves }: { input: PlanningInput; roster: RosterRow; leaves: LeaveRow[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const ctx = useMemo(() => buildContext(input), [input]);

  const completed = useMemo(() => completeEntries(ctx, roster.entries), [ctx, roster.entries]);
  const [list, setList] = useState<RosterEntry[]>(completed.entries);
  const [revision, setRevision] = useState(roster.revision);
  useEffect(() => {
    setList(completed.entries);
    setRevision(roster.revision);
  }, [completed, roster.revision]);

  const entries = useMemo(() => toEntryMap(list), [list]);
  const issues = useMemo(() => validate(ctx, entries), [ctx, entries]);
  const coverage = useMemo(() => new Coverage(ctx, entries), [ctx, entries]);
  const cellIssues = useMemo(() => {
    const map = new Map<string, "ERROR" | "WARNING">();
    for (const i of issues) {
      if (i.severity === "INFO" || !i.date) continue;
      for (const e of i.employeeIds) {
        const k = entryKey(e, i.date);
        if (map.get(k) !== "ERROR") map.set(k, i.severity as "ERROR" | "WARNING");
      }
    }
    return map;
  }, [issues]);

  const [focus, setFocus] = useState<Focus>({});
  const [cell, setCell] = useState<{ employeeId: string; date: ISODate; rect: DOMRect } | null>(null);
  const [simOpen, setSimOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);

  const view = (params.get("view") as View) || "company";
  const selected = params.get("id") ?? "";
  const setView = (v: View, id?: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("view", v);
    if (id) next.set("id", id);
    else next.delete("id");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    setFocus({});
  };

  const pendingLeaves = leaves.filter((l) => l.status === "PENDING");
  const prefill = pendingLeaves.find((l) => l.id === params.get("simulate")) ?? null;
  useEffect(() => {
    if (prefill) setSimOpen(true);
  }, [prefill]);

  const apply = useCallback(
    async (changes: EntryChange[], kind: string, summary: string) => {
      const before = list;
      const beforeErrors = countErrors(issues);
      const nextMap = applyChanges(entries, changes, "MANUAL");
      const nextList = [...nextMap.values()];
      setList(nextList); // optimistic: the grid and issues update instantly
      const r = await applyChangesAction({ month: roster.month, revision, changes, kind, summary });
      if (!r.ok) {
        setList(before);
        toast({ tone: "error", title: r.conflict ? "Roster changed elsewhere" : "Not saved", body: r.error });
        if (r.conflict) router.refresh();
        return false;
      }
      setRevision(r.data!.revision);
      const after = countErrors(validate(ctx, nextMap));
      const inverse: EntryChange[] = changes.map((c) => {
        const prev = entries.get(entryKey(c.employeeId, c.date))!;
        return { employeeId: c.employeeId, date: c.date, state: prev.state, covers: prev.covers, locked: prev.locked };
      });
      toast({
        tone: after > beforeErrors ? "error" : "success",
        title: after === beforeErrors ? "Saved" : after < beforeErrors ? `Saved, ${beforeErrors - after} error(s) resolved` : `Saved, ${after - beforeErrors} new error(s)`,
        body: summary,
        action: { label: "Undo", run: () => void applyRef.current?.(inverse, "UNDO", `Undo: ${summary}`) },
      });
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, entries, issues, revision, roster.month, ctx],
  );
  const applyRef = useApplyRef(apply);

  const model: RosterModel = {
    month: roster.month,
    input,
    ctx,
    entries,
    list,
    issues,
    coverage,
    cellIssues,
    focus,
    setFocus,
    openCell: (employeeId, date, rect) => setCell({ employeeId, date, rect }),
    apply,
    readOnly: false,
  };

  // ---------- view scoping
  const podOptions = ctx.pods;
  const brandOptions = ctx.brands;
  const sel = {
    pod: ctx.pod.has(selected) ? selected : podOptions[0]?.id,
    brand: ctx.brand.has(selected) ? selected : brandOptions[0]?.id,
    process: ctx.process.has(selected) ? selected : ctx.processes[0]?.id,
    employee: ctx.employee.has(selected) ? selected : ctx.employees[0]?.id,
  };

  let body: React.ReactNode = null;
  let scoped: Issue[] = issues;
  let scopeLabel = "Whole company";

  if (view === "company") {
    const groups: GridGroup[] = ctx.pods.map((p) => {
      const members = ctx.employees.filter((e) => e.podId === p.id);
      return { label: p.name, sublabel: `${members.length} people`, rows: members.map((e) => ({ employeeId: e.id })) };
    });
    const noPod = ctx.employees.filter((e) => !e.podId || !ctx.pod.has(e.podId));
    if (noPod.length) groups.push({ label: "No pod", rows: noPod.map((e) => ({ employeeId: e.id })) });
    body = <StaffGrid groups={groups} showGapRow />;
  } else if (view === "pod" && sel.pod) {
    const members = ctx.employees.filter((e) => e.podId === sel.pod);
    const brandIds = new Set(members.flatMap((e) => (ctx.primaryProcsOf.get(e.id) ?? []).map((p) => ctx.process.get(p)!.brandId)));
    const procs = ctx.processes.filter((p) => brandIds.has(p.brandId)).sort((a, b) => ctx.brand.get(a.brandId)!.name.localeCompare(ctx.brand.get(b.brandId)!.name));
    const memberIds = new Set(members.map((e) => e.id));
    scoped = issues.filter((i) => (i.brandId && brandIds.has(i.brandId)) || i.employeeIds.some((e) => memberIds.has(e)));
    scopeLabel = ctx.pod.get(sel.pod)!.name;
    body = (
      <div className="space-y-6">
        <Section title="People">
          <StaffGrid groups={[{ rows: members.map((e) => ({ employeeId: e.id })) }]} showGapRow />
        </Section>
        <Section title="Brand coverage">
          <CoverageHeatmap processes={procs} groupByBrand />
        </Section>
      </div>
    );
  } else if (view === "brand" && sel.brand) {
    const procs = ctx.processesOfBrand.get(sel.brand) ?? [];
    const prim = [...new Set(procs.flatMap((p) => ctx.primariesOf.get(p.id) ?? []))];
    const back = [...new Set(procs.flatMap((p) => ctx.backupsOf.get(p.id) ?? []))].filter((b) => !prim.includes(b));
    const coverers = [...new Set(list.filter((e) => e.covers.some((p) => procs.some((x) => x.id === p))).map((e) => e.employeeId))].filter(
      (id) => !prim.includes(id) && !back.includes(id),
    );
    scoped = issues.filter((i) => i.brandId === sel.brand || i.employeeIds.some((e) => prim.includes(e)));
    scopeLabel = ctx.brand.get(sel.brand)!.name;
    body = (
      <div className="space-y-6">
        <Section title="Coverage by process">
          <CoverageHeatmap processes={procs} />
        </Section>
        <Section title="Team">
          <StaffGrid
            groups={[
              {
                rows: [
                  ...prim.map((id) => ({ employeeId: id, tag: { label: "PRIMARY", tone: "indigo" as const } })),
                  ...back.map((id) => ({ employeeId: id, tag: { label: "BACKUP", tone: "amber" as const } })),
                  ...coverers.map((id) => ({ employeeId: id, tag: { label: "BORROWED", tone: "zinc" as const } })),
                ],
              },
            ]}
          />
        </Section>
      </div>
    );
  } else if (view === "process" && sel.process) {
    const proc = ctx.process.get(sel.process)!;
    const prim = ctx.primariesOf.get(proc.id) ?? [];
    const back = (ctx.backupsOf.get(proc.id) ?? []).filter((b) => !prim.includes(b));
    scoped = issues.filter((i) => i.processIds?.includes(proc.id) || i.employeeIds.some((e) => prim.includes(e)));
    scopeLabel = `${ctx.brand.get(proc.brandId)!.name} ${proc.name}`;
    body = (
      <div className="space-y-6">
        <Section title="Coverage">
          <CoverageHeatmap processes={[proc]} />
        </Section>
        <Section title="Team">
          <StaffGrid
            groups={[
              {
                rows: [
                  ...prim.map((id) => ({ employeeId: id, tag: { label: "PRIMARY", tone: "indigo" as const } })),
                  ...back.map((id) => ({ employeeId: id, tag: { label: "BACKUP", tone: "amber" as const } })),
                ],
              },
            ]}
          />
        </Section>
      </div>
    );
  } else if (view === "employee" && sel.employee) {
    scoped = issues.filter((i) => i.employeeIds.includes(sel.employee!));
    scopeLabel = ctx.employee.get(sel.employee)!.name;
    body = <EmployeeView employeeId={sel.employee} />;
  }

  const errors = issues.filter((i) => i.severity === "ERROR").length;
  const locked = list.filter((e) => e.locked).length;

  return (
    <RosterCtx.Provider value={model}>
      <div className="flex h-screen flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 bg-white px-6 py-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-neutral-900">Roster</h1>
            <div className="mt-0.5 flex items-center gap-2 text-[13px] text-neutral-500">
              <span>{formatMonth(roster.month)}</span>
              <span className="text-neutral-300">·</span>
              <span>
                {roster.status === "PUBLISHED" ? `Published v${roster.publishedVersion}${roster.hasUnpublishedChanges ? ", edited since" : ""}` : "Draft"}
              </span>
              <span className="text-neutral-300">·</span>
              <span className={errors ? "text-red-600" : "text-emerald-600"}>{errors ? `${errors} problem${errors === 1 ? "" : "s"}` : "No problems"}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setSimOpen(true)}>
              <FlaskConical className="size-4" strokeWidth={1.5} /> What if
              {pendingLeaves.length > 0 && <span className="rounded-full bg-neutral-900 px-1.5 text-[10px] leading-4 text-white">{pendingLeaves.length}</span>}
            </Button>
            <GenerateButton month={roster.month} label="Regenerate" variant="secondary" lockedCount={locked} revision={roster.revision} />
            <ExportMenu month={roster.month} />
            <Button variant="primary" onClick={() => setPublishOpen(true)}>
              <Send className="size-4" strokeWidth={1.5} /> {roster.status === "PUBLISHED" ? "Republish" : "Publish"}
            </Button>
          </div>
        </header>

        {(completed.added > 0 || roster.hasUnpublishedChanges) && (
          <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50/60 px-6 py-2 text-[13px] text-amber-800">
            <Info className="size-4" />
            {completed.added > 0
              ? `Setup changed since this roster was generated (${completed.added} new cells filled with defaults). Regenerate to plan them, locked cells are kept.`
              : "This roster has changed since it was published. Republish so the team sees the latest version."}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <Segmented
              value={view}
              onChange={(v) => setView(v)}
              options={[
                { value: "company", label: "Company" },
                { value: "pod", label: "Pod" },
                { value: "brand", label: "Brand" },
                { value: "process", label: "Process" },
                { value: "employee", label: "Employee" },
              ]}
            />
            {view === "pod" && (
              <Select className="h-8 w-48 text-[13px]" value={sel.pod} onChange={(e) => setView("pod", e.target.value)}>
                {podOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
            {view === "brand" && (
              <Select className="h-8 w-56 text-[13px]" value={sel.brand} onChange={(e) => setView("brand", e.target.value)}>
                {brandOptions.map((b) => {
                  const gaps = issues.filter((i) => i.rule === "COVERAGE_GAP" && i.brandId === b.id).length;
                  return (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {gaps ? ` (${gaps} gaps)` : ""}
                    </option>
                  );
                })}
              </Select>
            )}
            {view === "process" && (
              <Select className="h-8 w-64 text-[13px]" value={sel.process} onChange={(e) => setView("process", e.target.value)}>
                {brandOptions.map((b) => (
                  <optgroup key={b.id} label={b.name}>
                    {(ctx.processesOfBrand.get(b.id) ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {b.name} {p.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )}
            {view === "employee" && (
              <Select className="h-8 w-56 text-[13px]" value={sel.employee} onChange={(e) => setView("employee", e.target.value)}>
                {ctx.pods.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {ctx.employees
                      .filter((e) => e.podId === p.id)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </div>
          {view !== "employee" && <Legend />}
        </div>

        <div className="flex min-h-0 flex-1">
          <div className={cn("min-w-0 flex-1 overflow-auto bg-white", view !== "company" && "bg-neutral-50 p-6")}>{body}</div>
          <IssuesPanel scoped={scoped} scopeLabel={scopeLabel} />
        </div>
      </div>

      {cell && <CellEditor key={`${cell.employeeId}${cell.date}`} {...cell} onClose={() => setCell(null)} />}
      <SimulateDrawer
        open={simOpen}
        onClose={() => {
          setSimOpen(false);
          if (params.get("simulate")) {
            const next = new URLSearchParams(params.toString());
            next.delete("simulate");
            router.replace(`${pathname}?${next.toString()}`, { scroll: false });
          }
        }}
        revision={revision}
        pendingLeaves={pendingLeaves}
        prefill={prefill}
      />
      <PublishDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        revision={revision}
        nextVersion={roster.publishedVersion + 1}
      />
    </RosterCtx.Provider>
  );
}

function useApplyRef(fn: RosterModel["apply"]) {
  const ref = useRef<RosterModel["apply"] | null>(null);
  useEffect(() => {
    ref.current = fn;
  }, [fn]);
  return ref;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-neutral-200/80 bg-white">
      <div className="px-4 pb-1 pt-4 text-sm font-semibold text-neutral-900">{title}</div>
      {children}
    </section>
  );
}

function ExportMenu({ month }: { month: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button variant="secondary" onClick={() => setOpen((v) => !v)} aria-label="Export">
        <Download className="size-4" strokeWidth={1.5} />
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-60 rounded-xl border border-neutral-200 bg-white p-1 shadow-lg" onMouseLeave={() => setOpen(false)}>
          <a className="block rounded-lg px-3 py-2 text-[13px] hover:bg-neutral-50" href={`/api/export?month=${month}&format=grid`}>
            <div className="font-medium">CSV, grid</div>
            <div className="text-xs text-neutral-500">People x days, opens in Excel</div>
          </a>
          <a className="block rounded-lg px-3 py-2 text-[13px] hover:bg-neutral-50" href={`/api/export?month=${month}&format=long`}>
            <div className="font-medium">CSV, one row per day</div>
            <div className="text-xs text-neutral-500">With cover duty spelled out</div>
          </a>
        </div>
      )}
    </div>
  );
}

