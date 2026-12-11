import "server-only";
import { addDays, daysOfMonth, mondayOf, shiftMonth, weekday } from "@/engine/dates";
import type { EntryChange, PlanningInput, RosterEntry } from "@/engine/types";
import { fromDbDate, prisma, toDbDate } from "./db";

/**
 * Repository: the only place that knows both Prisma and the engine's types.
 * It loads database rows and hands the engine plain objects, and writes the
 * engine's output back. Pages and actions never build engine input by hand.
 */

export interface LeaveRow {
  id: string;
  employeeId: string;
  startDate: string;
  endDate: string;
  type: "PLANNED" | "SICK" | "COMP_OFF";
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  note: string | null;
}

export interface RosterRow {
  id: string;
  month: string;
  status: "DRAFT" | "PUBLISHED";
  revision: number;
  publishedVersion: number;
  hasUnpublishedChanges: boolean;
  generatedAt: string;
  publishedAt: string | null;
  publishNote: string | null;
  entries: RosterEntry[];
}

export async function loadPlanningInput(month: string): Promise<PlanningInput & { allLeaves: LeaveRow[] }> {
  const days = daysOfMonth(month);
  const first = toDbDate(days[0]);
  const last = toDbDate(days[days.length - 1]);

  const [pods, employees, brands, processes, assignments, holidays, leaves, dayRules] = await Promise.all([
    prisma.pod.findMany({ orderBy: { name: "asc" } }),
    prisma.employee.findMany({ orderBy: { code: "asc" } }),
    prisma.brand.findMany({ orderBy: { name: "asc" } }),
    prisma.process.findMany({ orderBy: [{ brandId: "asc" }, { name: "asc" }] }),
    prisma.assignment.findMany(),
    prisma.holiday.findMany({ orderBy: { date: "asc" } }),
    prisma.leave.findMany({
      where: { startDate: { lte: last }, endDate: { gte: first } },
      orderBy: [{ startDate: "asc" }],
    }),
    prisma.processDayRule.findMany({ where: { date: { gte: first, lte: last } } }),
  ]);

  const allLeaves: LeaveRow[] = leaves.map((l) => ({
    id: l.id,
    employeeId: l.employeeId,
    startDate: fromDbDate(l.startDate),
    endDate: fromDbDate(l.endDate),
    type: l.type,
    status: l.status,
    note: l.note,
  }));

  return {
    month,
    pods: pods.map((p) => ({ id: p.id, name: p.name, leadId: p.leadId })),
    employees: employees.map((e) => ({
      id: e.id,
      code: e.code,
      name: e.name,
      podId: e.podId,
      weeklyOffsPerWeek: e.weeklyOffsPerWeek,
      maxConsecutiveWorkDays: e.maxConsecutiveWorkDays,
      preferredOffWeekdays: e.preferredOffWeekdays,
      active: e.active,
    })),
    brands: brands.map((b) => ({ id: b.id, name: b.name, active: b.active })),
    processes: processes.map((p) => ({
      id: p.id,
      brandId: p.brandId,
      name: p.name,
      operatingWeekdays: p.operatingWeekdays,
      operatesOnHolidays: p.operatesOnHolidays,
      minStaff: p.minStaff,
      active: p.active,
    })),
    assignments: assignments.map((a) => ({ employeeId: a.employeeId, processId: a.processId, role: a.role })),
    holidays: holidays.map((h) => ({ date: fromDbDate(h.date), name: h.name })),
    leaves: allLeaves.map((l) => ({ id: l.id, employeeId: l.employeeId, startDate: l.startDate, endDate: l.endDate, type: l.type, status: l.status })),
    allLeaves,
    dayRules: dayRules.map((r) => ({
      processId: r.processId,
      date: fromDbDate(r.date),
      operates: r.operates,
      minStaff: r.minStaff,
      note: r.note,
    })),
    carryIn: await loadCarryIn(month),
  };
}

/**
 * Rest context from last month's roster: the working streak at month end and
 * offs already taken in the week that crosses into this month.
 */
async function loadCarryIn(month: string): Promise<PlanningInput["carryIn"]> {
  const prev = await prisma.roster.findUnique({ where: { month: shiftMonth(month, -1) } });
  if (!prev) return undefined;
  const prevDays = daysOfMonth(prev.month);
  const lastDay = prevDays[prevDays.length - 1];
  const from = addDays(lastDay, -13);
  const rows = await prisma.rosterEntry.findMany({
    where: { rosterId: prev.id, date: { gte: toDbDate(from) } },
    orderBy: { date: "asc" },
  });
  const firstOfMonth = daysOfMonth(month)[0];
  const crossingWeekStart = weekday(firstOfMonth) === 0 ? null : mondayOf(firstOfMonth);
  const byEmp = new Map<string, { date: string; state: string }[]>();
  for (const r of rows) {
    if (!byEmp.has(r.employeeId)) byEmp.set(r.employeeId, []);
    byEmp.get(r.employeeId)!.push({ date: fromDbDate(r.date), state: r.state });
  }
  const out: NonNullable<PlanningInput["carryIn"]> = {};
  for (const [id, list] of byEmp) {
    let streak = 0;
    for (let i = list.length - 1; i >= 0 && list[i].state === "WORKING"; i--) streak++;
    const offsInWeek = crossingWeekStart
      ? list.filter((x) => x.date >= crossingWeekStart && (x.state === "WEEKLY_OFF" || x.state === "NON_OPERATING")).length
      : 0;
    out[id] = { streak, offsInWeek };
  }
  return out;
}

export async function loadRoster(month: string): Promise<RosterRow | null> {
  const r = await prisma.roster.findUnique({
    where: { month },
    include: { entries: { orderBy: [{ employeeId: "asc" }, { date: "asc" }] } },
  });
  if (!r) return null;
  return {
    id: r.id,
    month: r.month,
    status: r.status,
    revision: r.revision,
    publishedVersion: r.publishedVersion,
    hasUnpublishedChanges: r.hasUnpublishedChanges,
    generatedAt: r.generatedAt.toISOString(),
    publishedAt: r.publishedAt?.toISOString() ?? null,
    publishNote: r.publishNote,
    entries: r.entries.map((e) => ({
      employeeId: e.employeeId,
      date: fromDbDate(e.date),
      state: e.state,
      covers: e.covers,
      locked: e.locked,
      source: e.source,
    })),
  };
}

export const entryRow = (rosterId: string, e: RosterEntry | (EntryChange & { source: RosterEntry["source"] })) => ({
  rosterId,
  employeeId: e.employeeId,
  date: toDbDate(e.date),
  state: e.state,
  covers: e.state === "WORKING" ? (e.covers ?? []) : [],
  locked: e.locked ?? false,
  source: e.source,
});
