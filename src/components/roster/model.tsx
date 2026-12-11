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

// Calm palette: rest days are grey, only leave, comp-off and problems get colour.
export const STATE_META: Record<DayState, { label: string; short: string; cell: string; chip: string }> = {
  WORKING: { label: "Working", short: "", cell: "bg-neutral-100", chip: "bg-white text-neutral-700 ring-neutral-200" },
  WEEKLY_OFF: { label: "Weekly off", short: "Off", cell: "bg-white text-neutral-500 ring-1 ring-inset ring-neutral-200", chip: "bg-neutral-100 text-neutral-700 ring-neutral-200" },
  PUBLIC_HOLIDAY: { label: "Public holiday", short: "H", cell: "bg-white text-neutral-400 ring-1 ring-inset ring-neutral-200", chip: "bg-neutral-100 text-neutral-700 ring-neutral-200" },
  LEAVE: { label: "Leave", short: "L", cell: "bg-amber-100 text-amber-800", chip: "bg-amber-50 text-amber-800 ring-amber-200" },
  COMP_OFF: { label: "Comp-off", short: "CO", cell: "bg-emerald-100 text-emerald-800", chip: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  NON_OPERATING: { label: "Own processes closed", short: "", cell: "hatch", chip: "bg-neutral-50 text-neutral-600 ring-neutral-200" },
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
