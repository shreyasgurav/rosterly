import { describe, expect, it } from "vitest";
import { demoInput } from "@/lib/demo-data";
import { buildContext, toEntryMap } from "./context";
import { generateRoster } from "./generator";
import { simulate } from "./impact";
import { applyChanges, suggestFixes } from "./suggestions";
import { validate } from "./validator";

describe("change handling (what-if)", () => {
  const input = demoInput();
  const { entries } = generateRoster(input);

  it("leave for a single-person employee on a required day creates a gap and ranked fixes", () => {
    const res = simulate(input, entries, {
      kind: "LEAVE",
      employeeId: "emp_ravi",
      startDate: "2027-01-20",
      endDate: "2027-01-20",
      leaveType: "PLANNED",
    });
    const gap = res.newIssues.find((i) => i.id === "COVERAGE_GAP:brd_zenfit:2027-01-20");
    expect(gap?.severity).toBe("ERROR");
    const fixes = res.suggestions[gap!.id];
    expect(fixes.length).toBeGreaterThan(0);
    expect(fixes[0]).toMatchObject({ kind: "USE_BACKUP", resolves: true });
    expect(fixes[0].changes[0].employeeId).toBe("emp_sneha");
  });

  it("auto-repair absorbs the change inside the affected week only", () => {
    const res = simulate(input, entries, {
      kind: "LEAVE",
      employeeId: "emp_ravi",
      startDate: "2027-01-20",
      endDate: "2027-01-20",
      leaveType: "PLANNED",
    });
    expect(res.autoRepair.remaining).toEqual([]);
    for (const c of res.autoRepair.changes) {
      expect(c.date >= "2027-01-18" && c.date <= "2027-01-24").toBe(true);
    }
  });

  it("every suggestion is verified by the validator before it is offered", () => {
    const ctx = buildContext(input);
    const map = toEntryMap(entries);
    const issues = validate(ctx, map);
    const gap = issues.find((i) => i.rule === "COVERAGE_GAP" && i.brandId === "brd_glowleaf")!;
    const fixes = suggestFixes(ctx, map, gap, { baseIssues: issues });
    expect(fixes.length).toBeGreaterThan(0);
    for (const f of fixes.filter((x) => x.changes.length > 0)) {
      const after = validate(ctx, applyChanges(map, f.changes));
      expect(after.some((i) => i.id === gap.id)).toBe(!f.resolves);
    }
    // Borrowing someone who is not a backup is offered, but never applied automatically.
    expect(fixes.some((f) => f.kind === "POD_BORROW" && !f.auto)).toBe(true);
  });
});
