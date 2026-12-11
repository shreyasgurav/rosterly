import { describe, expect, it } from "vitest";
import { buildContext } from "./context";
import { daysOfMonth, weekday } from "./dates";
import { validate } from "./validator";
import { backup, emp, input, primary, proc } from "./test-utils";
import type { DayState, RosterEntry } from "./types";

const base = () =>
  input({
    employees: [emp("ravi"), emp("sneha"), emp("kavya")],
    processes: [proc("zen", "zenfit"), proc("chai", "chai"), proc("kora", "kora")],
    assignments: [primary("ravi", "zen"), backup("sneha", "zen"), primary("sneha", "chai"), primary("kavya", "kora")],
    leaves: [{ id: "l", employeeId: "kavya", startDate: "2027-01-12", endDate: "2027-01-12", type: "PLANNED", status: "APPROVED" }],
  });

/** Everyone works, with Sunday off. */
function roster(overrides: Record<string, Partial<RosterEntry>> = {}): RosterEntry[] {
  const out: RosterEntry[] = [];
  for (const id of ["ravi", "sneha", "kavya"]) {
    for (const date of daysOfMonth("2027-01")) {
      const state: DayState = weekday(date) === 6 ? "WEEKLY_OFF" : "WORKING";
      out.push({ employeeId: id, date, state, covers: [], locked: false, source: "MANUAL", ...overrides[`${id}|${date}`] });
    }
  }
  return out;
}

const rules = (entries: RosterEntry[]) => {
  const inp = base();
  return validate(buildContext(inp), entries);
};

describe("validator hard rules", () => {
  it("H1 coverage: a 365-day process with nobody on Sunday is an error", () => {
    const issues = rules(roster());
    const gap = issues.find((i) => i.id === "COVERAGE_GAP:zenfit:2027-01-10")!;
    expect(gap.severity).toBe("ERROR");
    expect(gap.message).toContain("Ravi is on weekly off");
  });

  it("H1 coverage: a backup counts only when rostered as cover", () => {
    const issues = rules(
      roster({
        "ravi|2027-01-10": { state: "WEEKLY_OFF" },
        "sneha|2027-01-10": { state: "WORKING", covers: ["zen"] },
        "sneha|2027-01-09": { state: "WEEKLY_OFF" },
      }),
    );
    expect(issues.some((i) => i.id === "COVERAGE_GAP:zenfit:2027-01-10")).toBe(false);
  });

  it("H2 availability: working on approved leave is an error", () => {
    const issues = rules(roster());
    expect(issues.some((i) => i.id === "WORKING_ON_LEAVE:kavya:2027-01-12")).toBe(true);
  });

  it("H3 rest: more than 6 working days in a row is an error", () => {
    const issues = rules(roster({ "ravi|2027-01-10": { state: "WORKING" } }));
    const streak = issues.find((i) => i.rule === "MAX_CONSECUTIVE" && i.employeeIds[0] === "ravi")!;
    expect(streak.data).toMatchObject({ length: 13 });
  });

  it("H4 weekly off: a week without an off is an error", () => {
    const issues = rules(roster({ "sneha|2027-01-17": { state: "WORKING" } }));
    expect(issues.some((i) => i.id === "WEEKLY_OFF_MISSING:sneha:2027-01-11")).toBe(true);
  });

  it("H5 load: covering more extra brands than the cap is an error", () => {
    const issues = rules(roster({ "sneha|2027-01-05": { covers: ["zen", "kora"] } }));
    expect(issues.some((i) => i.id === "COVER_OVERLOAD:sneha:2027-01-05")).toBe(true);
  });

  it("soft rules are warnings: borrowed cover by a non-backup", () => {
    const issues = rules(roster({ "kavya|2027-01-05": { covers: ["zen"] } }));
    const w = issues.find((i) => i.rule === "BORROWED_COVER")!;
    expect(w.severity).toBe("WARNING");
  });

  it("preference: off day not on the preferred weekday is a warning, not an error", () => {
    const inp = base();
    inp.employees[2] = emp("kavya", { preferredOffWeekdays: [2] });
    const issues = validate(buildContext(inp), roster());
    const pref = issues.filter((i) => i.rule === "PREFERENCE_MISSED");
    expect(pref.length).toBeGreaterThan(0);
    expect(pref.every((i) => i.severity === "WARNING")).toBe(true);
  });
});
