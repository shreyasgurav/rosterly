import { requirement, type Requirement } from "./calendar";
import { dateRange, daysOfMonth, weekday, weeksOfMonth, type WeekSlice } from "./dates";
import {
  DEFAULT_SETTINGS,
  type Brand,
  type DayRule,
  type DayState,
  type Employee,
  type ISODate,
  type Leave,
  type PlanningInput,
  type Pod,
  type Process,
  type RosterEntry,
  type Settings,
} from "./types";

/**
 * Context = the planning input turned into fast lookups.
 * Built once per run and shared by the feasibility check, generator, validator
 * and suggestion engine so they all read the same facts the same way.
 */
export interface Context {
  input: PlanningInput;
  month: string;
  settings: Settings;
  days: ISODate[];
  daySet: Set<ISODate>;
  weeks: WeekSlice[];
  holidays: Map<ISODate, string>;

  employees: Employee[];
  employee: Map<string, Employee>;
  pods: Pod[];
  pod: Map<string, Pod>;
  brands: Brand[];
  brand: Map<string, Brand>;
  processes: Process[];
  process: Map<string, Process>;
  processesOfBrand: Map<string, Process[]>;

  primariesOf: Map<string, string[]>; // processId -> employeeIds
  backupsOf: Map<string, string[]>; // processId -> employeeIds
  primaryProcsOf: Map<string, string[]>; // employeeId -> processIds
  backupProcsOf: Map<string, string[]>; // employeeId -> processIds

  req(processId: string, date: ISODate): Requirement;
  leaveOn(employeeId: string, date: ISODate): Leave | undefined;
  /** True when at least one of the person's primary processes runs that day. */
  hasDuty(employeeId: string, date: ISODate): boolean;
  /** Weekday that decides which month owns a week that crosses a month boundary. */
  anchorWeekday(employeeId: string): number;
  carryStreak(employeeId: string): number;
  carryOffs(employeeId: string): number;
}

export const REST_STATES: ReadonlySet<DayState> = new Set([
  "WEEKLY_OFF",
  "PUBLIC_HOLIDAY",
  "LEAVE",
  "COMP_OFF",
  "NON_OPERATING",
]);

/** Rest days that count toward the weekly-off entitlement. Leave and holidays do not. */
export const WEEKLY_REST_STATES: ReadonlySet<DayState> = new Set(["WEEKLY_OFF", "NON_OPERATING"]);

export function entryKey(employeeId: string, date: ISODate): string {
  return `${employeeId}|${date}`;
}

export type EntryMap = Map<string, RosterEntry>;

export function toEntryMap(entries: RosterEntry[]): EntryMap {
  const m: EntryMap = new Map();
  for (const e of entries) m.set(entryKey(e.employeeId, e.date), e);
  return m;
}

export function buildContext(input: PlanningInput): Context {
  const settings: Settings = { ...DEFAULT_SETTINGS, ...(input.settings ?? {}) };
  const days = daysOfMonth(input.month);
  const holidays = new Map(input.holidays.map((h) => [h.date, h.name]));

  const brands = input.brands.filter((b) => b.active);
  const brandIds = new Set(brands.map((b) => b.id));
  const processes = input.processes.filter((p) => p.active && brandIds.has(p.brandId));
  const processIds = new Set(processes.map((p) => p.id));
  const employees = input.employees.filter((e) => e.active).sort((a, b) => a.code.localeCompare(b.code));
  const employeeIds = new Set(employees.map((e) => e.id));

  const processesOfBrand = new Map<string, Process[]>();
  for (const b of brands) processesOfBrand.set(b.id, []);
  for (const p of processes) processesOfBrand.get(p.brandId)!.push(p);

  const primariesOf = new Map<string, string[]>();
  const backupsOf = new Map<string, string[]>();
  const primaryProcsOf = new Map<string, string[]>();
  const backupProcsOf = new Map<string, string[]>();
  for (const p of processes) {
    primariesOf.set(p.id, []);
    backupsOf.set(p.id, []);
  }
  for (const e of employees) {
    primaryProcsOf.set(e.id, []);
    backupProcsOf.set(e.id, []);
  }
  const sortedAssignments = [...input.assignments].sort(
    (a, b) => a.employeeId.localeCompare(b.employeeId) || a.processId.localeCompare(b.processId),
  );
  for (const a of sortedAssignments) {
    if (!processIds.has(a.processId) || !employeeIds.has(a.employeeId)) continue;
    if (a.role === "PRIMARY") {
      primariesOf.get(a.processId)!.push(a.employeeId);
      primaryProcsOf.get(a.employeeId)!.push(a.processId);
    } else {
      backupsOf.get(a.processId)!.push(a.employeeId);
      backupProcsOf.get(a.employeeId)!.push(a.processId);
    }
  }

  const rules = new Map<string, DayRule>();
  for (const r of input.dayRules) rules.set(`${r.processId}|${r.date}`, r);

  const process = new Map(processes.map((p) => [p.id, p]));
  const reqCache = new Map<string, Requirement>();
  const req = (processId: string, date: ISODate): Requirement => {
    const k = `${processId}|${date}`;
    let r = reqCache.get(k);
    if (!r) {
      r = requirement(process.get(processId)!, date, holidays, rules.get(k));
      reqCache.set(k, r);
    }
    return r;
  };

  const leaveIndex = new Map<string, Leave>();
  for (const l of input.leaves) {
    if (l.status !== "APPROVED" || !employeeIds.has(l.employeeId)) continue;
    for (const d of dateRange(l.startDate, l.endDate)) leaveIndex.set(entryKey(l.employeeId, d), l);
  }

  const employee = new Map(employees.map((e) => [e.id, e]));

  return {
    input,
    month: input.month,
    settings,
    days,
    daySet: new Set(days),
    weeks: weeksOfMonth(input.month),
    holidays,
    employees,
    employee,
    pods: input.pods,
    pod: new Map(input.pods.map((p) => [p.id, p])),
    brands,
    brand: new Map(brands.map((b) => [b.id, b])),
    processes,
    process,
    processesOfBrand,
    primariesOf,
    backupsOf,
    primaryProcsOf,
    backupProcsOf,
    req,
    leaveOn: (employeeId, date) => leaveIndex.get(entryKey(employeeId, date)),
    hasDuty: (employeeId, date) => (primaryProcsOf.get(employeeId) ?? []).some((p) => req(p, date).operates),
    anchorWeekday: (employeeId) => {
      const prefs = employee.get(employeeId)?.preferredOffWeekdays ?? [];
      return prefs.length > 0 ? Math.min(...prefs) : settings.defaultOffWeekday;
    },
    carryStreak: (employeeId) => input.carryIn?.[employeeId]?.streak ?? 0,
    carryOffs: (employeeId) => input.carryIn?.[employeeId]?.offsInWeek ?? 0,
  };
}

/** True for people with no primary process: pod leads without a brand, floaters. */
export function isFloater(ctx: Context, employeeId: string): boolean {
  return (ctx.primaryProcsOf.get(employeeId) ?? []).length === 0;
}

/**
 * The state a person's day starts from before any weekly off is placed.
 * `fixed` days are decided by facts (leave, holiday, closed processes), not by the planner.
 */
export function baseState(ctx: Context, employeeId: string, date: ISODate): { state: DayState; fixed: boolean } {
  const leave = ctx.leaveOn(employeeId, date);
  if (leave) return { state: leave.type === "COMP_OFF" ? "COMP_OFF" : "LEAVE", fixed: true };
  if (isFloater(ctx, employeeId)) {
    return ctx.holidays.has(date) ? { state: "PUBLIC_HOLIDAY", fixed: true } : { state: "WORKING", fixed: false };
  }
  if (ctx.hasDuty(employeeId, date)) return { state: "WORKING", fixed: false };
  return { state: ctx.holidays.has(date) ? "PUBLIC_HOLIDAY" : "NON_OPERATING", fixed: true };
}

/**
 * How many weekly offs a person must get inside this month's part of a week.
 *
 * Full weeks: the person's weeklyOffsPerWeek, minus days that are fully taken
 * by leave, comp-off or holidays (you cannot give a weekly off on a leave day).
 *
 * Weeks that cross a month boundary belong to the month that contains the
 * person's anchor weekday (their preferred off day, or Sunday). That way two
 * consecutive months never both demand, or both skip, the same week's off.
 * If the previous month's roster exists, offs already taken there are subtracted.
 */
export function requiredOffs(ctx: Context, employeeId: string, week: WeekSlice): number {
  const emp = ctx.employee.get(employeeId)!;
  let required = emp.weeklyOffsPerWeek;
  if (!week.full) {
    const isLeading = week.days[0] === ctx.days[0];
    const owns = week.days.some((d) => weekday(d) === ctx.anchorWeekday(employeeId));
    if (isLeading && ctx.input.carryIn?.[employeeId]) {
      required = Math.max(0, required - ctx.carryOffs(employeeId));
    } else if (!owns) {
      return 0;
    }
  }
  const usable = week.days.filter((d) => {
    const l = ctx.leaveOn(employeeId, d);
    return !l && !(ctx.holidays.has(d) && !ctx.hasDuty(employeeId, d));
  }).length;
  return Math.min(required, usable);
}

/**
 * Fills any missing cell with its base state and drops cells for people who
 * are no longer active. Keeps an old roster usable after Setup changes
 * (e.g. a new hire added mid-month) without regenerating it.
 */
export function completeEntries(ctx: Context, entries: RosterEntry[]): { entries: RosterEntry[]; added: number; removed: number } {
  const map = toEntryMap(entries);
  const out: RosterEntry[] = [];
  let added = 0;
  for (const emp of ctx.employees) {
    for (const d of ctx.days) {
      const e = map.get(entryKey(emp.id, d));
      if (e) {
        out.push({ ...e, covers: e.covers.filter((p) => ctx.process.has(p)) });
      } else {
        added++;
        out.push({ employeeId: emp.id, date: d, state: baseState(ctx, emp.id, d).state, covers: [], locked: false, source: "GENERATED" });
      }
    }
  }
  const removed = entries.filter((e) => !ctx.employee.has(e.employeeId)).length;
  return { entries: out, added, removed };
}
