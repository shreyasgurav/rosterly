import { describe, expect, it } from "vitest";
import { demoInput } from "@/lib/demo-data";
import { checkFeasibility } from "./feasibility";
import { backup, emp, input, MON_SAT, primary, proc } from "./test-utils";

describe("feasibility check (before generation)", () => {
  it("flags a 365-day process with one person and no backup, with the number of uncovered days", () => {
    const report = checkFeasibility(
      input({ employees: [emp("ravi"), emp("sneha")], processes: [proc("cs", "zenfit")], assignments: [primary("ravi", "cs")] }),
    );
    const risk = report.risks.find((r) => r.brandId === "zenfit")!;
    expect(risk.kind).toBe("NO_BACKUP_7_DAY");
    expect(risk.level).toBe("CRITICAL");
    // 4 full weeks + the leading 1 to 3 Jan week (which holds Ravi's anchor Sunday) = 5 forced offs.
    expect(risk.expectedGapDays).toBe(5);
    expect(risk.candidates[0].employeeId).toBe("sneha");
  });

  it("adding a backup turns the risk into a covered plan", () => {
    const report = checkFeasibility(
      input({
        employees: [emp("ravi"), emp("sneha")],
        processes: [proc("cs", "zenfit")],
        assignments: [primary("ravi", "cs"), backup("sneha", "cs")],
      }),
    );
    expect(report.summary.critical).toBe(0);
    expect(report.risks[0].kind).toBe("BACKUP_DEPENDENT");
  });

  it("a Mon to Sat single-person brand is fine: Sunday is the weekly off", () => {
    const report = checkFeasibility(
      input({ employees: [emp("asha")], processes: [proc("cs", "glow", { operatingWeekdays: MON_SAT })], assignments: [primary("asha", "cs")] }),
    );
    expect(report.risks).toHaveLength(0);
  });

  it("a process that needs 2 people every day with only 2 assigned is understaffed", () => {
    const report = checkFeasibility(
      input({
        employees: [emp("a"), emp("b")],
        processes: [proc("cs", "aqua", { minStaff: 2 })],
        assignments: [primary("a", "cs"), primary("b", "cs")],
      }),
    );
    expect(report.risks[0]).toMatchObject({ kind: "UNDERSTAFFED", level: "CRITICAL" });
  });

  it("approved leave on a single-person brand with no backup is flagged with dates", () => {
    const report = checkFeasibility(
      input({
        employees: [emp("asha")],
        processes: [proc("cs", "glow", { operatingWeekdays: MON_SAT })],
        assignments: [primary("asha", "cs")],
        leaves: [{ id: "l", employeeId: "asha", startDate: "2027-01-18", endDate: "2027-01-19", type: "PLANNED", status: "APPROVED" }],
      }),
    );
    expect(report.risks[0]).toMatchObject({ kind: "LEAVE_GAP", leaveGapDates: ["2027-01-18", "2027-01-19"] });
  });

  it("on the demo data, finds the two no-backup 365-day brands and the uncovered leave", () => {
    const report = checkFeasibility(demoInput());
    const critical = report.risks.filter((r) => r.level === "CRITICAL").map((r) => `${r.kind}:${r.brandId}`);
    expect(critical).toEqual(
      expect.arrayContaining([
        "NO_BACKUP_7_DAY:brd_bloom",
        "NO_BACKUP_7_DAY:brd_urbanpaws",
        "LEAVE_GAP:brd_glowleaf",
      ]),
    );
    expect(report.summary.singleResourceBrands).toBe(20);
  });
});
