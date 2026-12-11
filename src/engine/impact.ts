import { buildContext, toEntryMap, type EntryMap } from "./context";
import { dateRange, mondayOf } from "./dates";
import { repair } from "./repair";
import { applyChanges, suggestFixes, type Suggestion } from "./suggestions";
import { validate } from "./validator";
import type { EntryChange, ISODate, Issue, LeaveType, PlanningInput, RosterEntry } from "./types";

/**
 * Change handling ("what if").
 *
 * A change after the roster exists (a late leave, a sick day, a manual edit) is
 * applied to a COPY of the roster. We diff the issues before and after, offer
 * ranked fixes for every new gap, and pre-compute an auto-repair limited to the
 * weeks the change touches. Nothing outside those weeks moves, locked cells
 * never move, and nothing is saved until the manager confirms.
 */

export type Scenario =
  | { kind: "LEAVE"; employeeId: string; startDate: ISODate; endDate: ISODate; leaveType: LeaveType }
  | { kind: "EDIT"; changes: EntryChange[] };

export interface ImpactResult {
  scenarioChanges: EntryChange[];
  before: { errors: number; warnings: number };
  after: { errors: number; warnings: number };
  newIssues: Issue[];
  resolvedIssues: Issue[];
  affectedDates: ISODate[];
  affectedEmployees: string[];
  suggestions: Record<string, Suggestion[]>;
  autoRepair: {
    changes: EntryChange[];
    steps: string[];
    errorsAfter: number;
    remaining: Issue[];
  };
}

const counts = (issues: Issue[]) => ({
  errors: issues.filter((i) => i.severity === "ERROR").length,
  warnings: issues.filter((i) => i.severity === "WARNING").length,
});

export function scenarioInput(input: PlanningInput, scenario: Scenario): PlanningInput {
  if (scenario.kind !== "LEAVE") return input;
  return {
    ...input,
    leaves: [
      ...input.leaves,
      {
        id: "__simulated__",
        employeeId: scenario.employeeId,
        startDate: scenario.startDate,
        endDate: scenario.endDate,
        type: scenario.leaveType,
        status: "APPROVED",
      },
    ],
  };
}

export function scenarioChanges(input: PlanningInput, scenario: Scenario): EntryChange[] {
  if (scenario.kind === "EDIT") return scenario.changes;
  const state = scenario.leaveType === "COMP_OFF" ? "COMP_OFF" : "LEAVE";
  return dateRange(scenario.startDate, scenario.endDate)
    .filter((d) => d.startsWith(input.month))
    .map((date) => ({ employeeId: scenario.employeeId, date, state, covers: [], locked: false }));
}

export function diffEntries(from: EntryMap, to: EntryMap): EntryChange[] {
  const out: EntryChange[] = [];
  for (const [k, e] of to) {
    const prev = from.get(k);
    if (prev && prev.state === e.state && prev.covers.join() === e.covers.join()) continue;
    out.push({ employeeId: e.employeeId, date: e.date, state: e.state, covers: e.covers });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.employeeId.localeCompare(b.employeeId));
}

export function simulate(input: PlanningInput, entries: RosterEntry[], scenario: Scenario): ImpactResult {
  const ctxBefore = buildContext(input);
  const current = toEntryMap(entries);
  const beforeIssues = validate(ctxBefore, current);

  const nextInput = scenarioInput(input, scenario);
  const ctx = buildContext(nextInput);
  const changes = scenarioChanges(input, scenario);
  const next = applyChanges(current, changes, "MANUAL");
  const afterIssues = validate(ctx, next);

  const beforeIds = new Set(beforeIssues.map((i) => i.id));
  const afterIds = new Set(afterIssues.map((i) => i.id));
  const newIssues = afterIssues.filter((i) => !beforeIds.has(i.id) && i.severity !== "INFO");
  const resolvedIssues = beforeIssues.filter((i) => !afterIds.has(i.id) && i.severity !== "INFO");

  const suggestions: Record<string, Suggestion[]> = {};
  for (const issue of newIssues.filter((i) => i.severity === "ERROR").slice(0, 8)) {
    suggestions[issue.id] = suggestFixes(ctx, next, issue, { limit: 4, baseIssues: afterIssues });
  }

  // Auto-repair only inside the weeks the change touches.
  const touched = new Set(changes.map((c) => mondayOf(c.date)));
  const scope = new Set(ctx.weeks.filter((w) => touched.has(w.key)).flatMap((w) => w.days));
  const repaired = repair(ctx, next, { scope });
  const repairChanges = diffEntries(next, repaired.entries);

  return {
    scenarioChanges: changes,
    before: counts(beforeIssues),
    after: counts(afterIssues),
    newIssues,
    resolvedIssues,
    affectedDates: [...new Set(changes.map((c) => c.date))].sort(),
    affectedEmployees: [...new Set([...changes, ...repairChanges].map((c) => c.employeeId))],
    suggestions,
    autoRepair: {
      changes: repairChanges,
      steps: repaired.applied.map((s) => s.title),
      errorsAfter: counts(repaired.issues).errors,
      remaining: repaired.issues.filter((i) => !beforeIds.has(i.id) && i.severity === "ERROR"),
    },
  };
}

