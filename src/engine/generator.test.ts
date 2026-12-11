import { describe, expect, it } from "vitest";
import { demoInput } from "@/lib/demo-data";
import { entryKey, toEntryMap } from "./context";
import { checkFeasibility } from "./feasibility";
import { generateRoster } from "./generator";
import { weekday } from "./dates";
import { backup, emp, input, MON_SAT, primary, proc } from "./test-utils";

const buddyPair = () =>
  input({
    employees: [emp("ravi", { preferredOffWeekdays: [6] }), emp("sneha")],
    processes: [proc("zen", "zenfit"), proc("chai", "chai")],
    assignments: [primary("ravi", "zen"), backup("sneha", "zen"), primary("sneha", "chai"), backup("ravi", "chai")],
  });

describe("generator", () => {
  it("produces a roster with no errors when the month is feasible", () => {
    const res = generateRoster(buddyPair());
    expect(res.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(res.stats.coveragePct).toBe(100);
  });

  it("covers a single-person 365-day brand by rostering the backup on the primary's off days", () => {
    const res = generateRoster(buddyPair());
    const map = toEntryMap(res.entries);
    const raviOffs = res.entries.filter((e) => e.employeeId === "ravi" && e.state === "WEEKLY_OFF");
    expect(raviOffs.length).toBeGreaterThanOrEqual(4);
    for (const off of raviOffs) {
      const sneha = map.get(entryKey("sneha", off.date))!;
      expect(sneha.state).toBe("WORKING");
      expect(sneha.covers).toContain("zen");
    }
  });

  it("is deterministic: the same input gives the same roster", () => {
    const a = generateRoster(demoInput());
    const b = generateRoster(demoInput());
    expect(JSON.stringify(a.entries)).toBe(JSON.stringify(b.entries));
  });

  it("respects approved leave and keeps locked cells", () => {
    const base = buddyPair();
    base.leaves = [{ id: "l1", employeeId: "ravi", startDate: "2027-01-12", endDate: "2027-01-12", type: "PLANNED", status: "APPROVED" }];
    const locked = [{ employeeId: "sneha", date: "2027-01-20", state: "WEEKLY_OFF" as const, covers: [], locked: true, source: "MANUAL" as const }];
    const res = generateRoster(base, { locked });
    const map = toEntryMap(res.entries);
    expect(map.get(entryKey("ravi", "2027-01-12"))!.state).toBe("LEAVE");
    expect(map.get(entryKey("sneha", "2027-01-12"))!.covers).toContain("zen");
    expect(map.get(entryKey("sneha", "2027-01-20"))).toMatchObject({ state: "WEEKLY_OFF", locked: true });
  });

  it("never fakes coverage: an impossible month returns explicit errors and still gives rest", () => {
    const res = generateRoster(
      input({ employees: [emp("solo")], processes: [proc("cs", "solo_brand")], assignments: [primary("solo", "cs")] }),
    );
    const gaps = res.issues.filter((i) => i.rule === "COVERAGE_GAP");
    expect(gaps.length).toBe(5);
    expect(gaps[0].message).toMatch(/weekly off/);
    // Rest is never taken away to hide a gap.
    expect(res.issues.some((i) => i.rule === "MAX_CONSECUTIVE" || i.rule === "WEEKLY_OFF_MISSING")).toBe(false);
  });

  it("honours a preferred off day when coverage allows", () => {
    const res = generateRoster(
      input({
        employees: [emp("asha", { preferredOffWeekdays: [2] }), emp("b")],
        processes: [proc("cs", "x"), proc("cs2", "y", { operatingWeekdays: MON_SAT })],
        assignments: [primary("asha", "cs"), backup("b", "cs"), primary("b", "cs2")],
      }),
    );
    const offs = res.entries.filter((e) => e.employeeId === "asha" && e.state === "WEEKLY_OFF");
    expect(offs.every((o) => weekday(o.date) === 2)).toBe(true);
  });

  it("on the demo month, every gap left is one the feasibility check predicted", () => {
    const input = demoInput();
    const report = checkFeasibility(input);
    const res = generateRoster(input);
    const errors = res.issues.filter((i) => i.severity === "ERROR");
    const flagged = new Set(report.risks.filter((r) => r.level === "CRITICAL").map((r) => r.brandId));
    expect(errors.every((e) => e.rule === "COVERAGE_GAP" && flagged.has(e.brandId!))).toBe(true);
    expect(errors.length).toBe(report.summary.expectedGapDays);
  });
});
