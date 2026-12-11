import type { Context, EntryMap } from "./context";
import { applyChanges, suggestFixes, type Suggestion } from "./suggestions";
import { countErrors, shortfall, validate } from "./validator";
import type { ISODate, Issue, RuleCode } from "./types";

/**
 * Auto-repair = local search over the suggestion engine.
 *
 * For each hard violation (in scope), take the best AUTOMATIC fix and apply it
 * only if it strictly improves the roster: fewer errors, or the same errors
 * with fewer missing people. Every accepted move lowers that score, so the
 * loop always terminates and can never make the roster worse. Locked cells
 * are never touched.
 *
 * Used by the generator (whole month) and by change handling (only the weeks
 * around a change), which is how a late leave is absorbed without rebuilding
 * the month.
 */

const REPAIRABLE: ReadonlySet<RuleCode> = new Set(["COVERAGE_GAP", "MAX_CONSECUTIVE", "WEEKLY_OFF_MISSING"]);

export interface RepairResult {
  entries: EntryMap;
  issues: Issue[];
  applied: Suggestion[];
}

export function repair(
  ctx: Context,
  entries: EntryMap,
  opts: { scope?: Set<ISODate>; maxPasses?: number } = {},
): RepairResult {
  let current = entries;
  let issues = validate(ctx, current);
  const applied: Suggestion[] = [];
  const inScope = (i: Issue) =>
    !opts.scope || (i.date && opts.scope.has(i.date)) || (i.dates ?? []).some((d) => opts.scope!.has(d));

  for (let pass = 0; pass < (opts.maxPasses ?? 4); pass++) {
    let improved = false;
    const targets = issues.filter((i) => i.severity === "ERROR" && REPAIRABLE.has(i.rule) && inScope(i));
    for (const target of targets) {
      if (!issues.some((i) => i.id === target.id)) continue; // already fixed by an earlier move
      const best = suggestFixes(ctx, current, target, { autoOnly: true, baseIssues: issues, limit: 3 }).find(
        (s) => s.auto && (s.errorDelta < 0 || (s.errorDelta === 0 && s.shortfallDelta < 0)),
      );
      if (!best) continue;
      const next = applyChanges(current, best.changes, "REPAIR");
      const nextIssues = validate(ctx, next);
      const better =
        countErrors(nextIssues) < countErrors(issues) ||
        (countErrors(nextIssues) === countErrors(issues) && shortfall(nextIssues) < shortfall(issues));
      if (!better) continue;
      current = next;
      issues = nextIssues;
      applied.push(best);
      improved = true;
    }
    if (!improved) break;
  }
  return { entries: current, issues, applied };
}
