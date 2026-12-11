import type { Assignment, Employee, PlanningInput, Process } from "./types";

/** Tiny builders for readable engine tests. */

export function emp(id: string, extra: Partial<Employee> = {}): Employee {
  return {
    id,
    code: id,
    name: id[0].toUpperCase() + id.slice(1),
    podId: "pod1",
    weeklyOffsPerWeek: 1,
    maxConsecutiveWorkDays: 6,
    preferredOffWeekdays: [],
    active: true,
    ...extra,
  };
}

export const SEVEN = [0, 1, 2, 3, 4, 5, 6];
export const MON_SAT = [0, 1, 2, 3, 4, 5];

export function proc(id: string, brandId: string, extra: Partial<Process> = {}): Process {
  return {
    id,
    brandId,
    name: id.toUpperCase(),
    operatingWeekdays: SEVEN,
    operatesOnHolidays: true,
    minStaff: 1,
    active: true,
    ...extra,
  };
}

export const primary = (employeeId: string, processId: string): Assignment => ({ employeeId, processId, role: "PRIMARY" });
export const backup = (employeeId: string, processId: string): Assignment => ({ employeeId, processId, role: "BACKUP" });

export function input(parts: Partial<PlanningInput> & Pick<PlanningInput, "employees" | "processes" | "assignments">): PlanningInput {
  const brandIds = [...new Set(parts.processes.map((p) => p.brandId))];
  return {
    month: "2027-01",
    pods: [{ id: "pod1", name: "Pod 1", leadId: null }],
    brands: brandIds.map((id) => ({ id, name: id, active: true })),
    holidays: [],
    leaves: [],
    dayRules: [],
    ...parts,
  };
}
