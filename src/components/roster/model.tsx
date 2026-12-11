"use client";

import { createContext, useContext } from "react";
import type { Context, EntryMap } from "@/engine/context";
import type { Coverage } from "@/engine/coverage";
import type { DayState, EntryChange, ISODate, Issue, PlanningInput, RosterEntry } from "@/engine/types";

/** Shared state for the roster workspace. Everything here is derived in the browser by the same engine the server uses. */
export interface RosterModel {
  month: string;
  input: PlanningInput;
  ctx: Context;
  entries: EntryMap;
  list: RosterEntry[];
  issues: Issue[];
  coverage: Coverage;
  /** "emp|date" -> worst severity of an issue touching that cell */
  cellIssues: Map<string, "ERROR" | "WARNING">;
  focus: Focus;
  setFocus: (f: Focus) => void;
  openCell: (employeeId: string, date: ISODate, rect: DOMRect) => void;
  apply: (changes: EntryChange[], kind: string, summary: string) => Promise<boolean>;
  readOnly: boolean;
}

export interface Focus {
  date?: ISODate;
  employeeIds?: string[];
  issueId?: string;
}

export const RosterCtx = createContext<RosterModel | null>(null);
export const useRoster = () => {
  const m = useContext(RosterCtx);
  if (!m) throw new Error("useRoster outside RosterCtx");
  return m;
};

export const STATE_META: Record<DayState, { label: string; short: string; cell: string; chip: string }> = {
  WORKING: { label: "Working", short: "", cell: "bg-white text-zinc-300", chip: "bg-white text-zinc-700 ring-zinc-200" },
  WEEKLY_OFF: { label: "Weekly off", short: "WO", cell: "bg-sky-100 text-sky-800", chip: "bg-sky-50 text-sky-800 ring-sky-200" },
  PUBLIC_HOLIDAY: { label: "Public holiday", short: "PH", cell: "bg-violet-100 text-violet-800", chip: "bg-violet-50 text-violet-800 ring-violet-200" },
  LEAVE: { label: "Leave", short: "L", cell: "bg-amber-100 text-amber-900", chip: "bg-amber-50 text-amber-900 ring-amber-200" },
  COMP_OFF: { label: "Comp-off", short: "CO", cell: "bg-teal-100 text-teal-800", chip: "bg-teal-50 text-teal-800 ring-teal-200" },
  NON_OPERATING: { label: "Own processes closed", short: "", cell: "hatch text-zinc-400", chip: "bg-zinc-50 text-zinc-600 ring-zinc-200" },
};

export const STATE_ORDER: DayState[] = ["WORKING", "WEEKLY_OFF", "LEAVE", "COMP_OFF", "PUBLIC_HOLIDAY", "NON_OPERATING"];

export function brandsOf(ctx: Context, employeeId: string, role: "PRIMARY" | "BACKUP"): string[] {
  const procs = (role === "PRIMARY" ? ctx.primaryProcsOf : ctx.backupProcsOf).get(employeeId) ?? [];
  return [...new Set(procs.map((p) => ctx.process.get(p)!.brandId))];
}

export function coverLabel(ctx: Context, covers: string[]): string {
  const names = new Map<string, string[]>();
  for (const p of covers) {
    const proc = ctx.process.get(p);
    if (!proc) continue;
    const b = ctx.brand.get(proc.brandId)!.name;
    if (!names.has(b)) names.set(b, []);
    names.get(b)!.push(proc.name);
  }
  return [...names.entries()].map(([b, ps]) => `${b} (${ps.join(", ")})`).join("; ");
}
