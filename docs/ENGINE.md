# The scheduling engine

Everything in `src/engine/` is pure TypeScript: plain objects in, plain objects out, no database, no React. The same code runs in the browser and on the server.

## 1. Two calendars, one roster

| Concept | Where it lives | Example |
| --- | --- | --- |
| Operating calendar | `Process.operatingWeekdays`, `operatesOnHolidays`, `minStaff`, plus `ProcessDayRule` | Zenfit CS runs every day including holidays and needs 1 person |
| Working schedule | `RosterEntry` (one per person per day) | Ravi works Mon to Fri and Sun, weekly off Saturday |

`calendar.requirement(process, date)` answers "does this process need people today, and how many?". The order is: a date rule first, then the holiday rule, then the weekday pattern.

`coverage.ts` answers "who is actually on it?". A person counts toward a process on a day when they are `WORKING` and either primary on it, or the process is in that day's `covers` list. A backup who is working on their own brand does not count: cover has to be rostered, so the roster always says who is doing what.

## 2. Readiness check (`feasibility.ts`)

Runs before any roster exists. For each process and each Mon to Sun week:

```
need   = sum of minStaff over the days the process operates
supply = sum over primaries of (operating days not on leave)
       - weekly offs that MUST fall on an operating day
forced offs for a person = max(0, offs required this week - days this process is closed)
shortfall = max(0, need - supply, days where approved leave leaves fewer people than minStaff)
```

The key line is "forced offs". A weekly off is free only if it can land on a day the process is closed. A Mon to Sat process has Sunday, so the off is free. A 7-day process has no closed day, so each weekly off of its only person is a guaranteed gap.

Each brand then gets one verdict: no primary, 7-day with no backup, understaffed, uncovered leave, relies on a backup, or backup stretched (the backup cannot absorb the gap days because they back up too many brands). Verdicts that need action come with ranked backup candidates: same pod first, then fewest backup duties, then people without their own brand.

On the demo month, it predicts 14 gap days. The generator produces exactly 14.

## 3. Generator (`generator.ts`)

**Step 1, base states.** Every cell starts from facts:

| Fact | State | Fixed? |
| --- | --- | --- |
| Approved leave or comp-off | `LEAVE` / `COMP_OFF` | yes |
| None of the person's primary processes run that day | `PUBLIC_HOLIDAY` on a holiday, else `NON_OPERATING` | yes |
| Locked by the manager | as locked | yes |
| Otherwise | `WORKING` (candidate) | no |

Days already short because of leave get their backups rostered first.

**Step 2, weekly-off requirement** (`context.requiredOffs`). It is `weeklyOffsPerWeek`, minus days taken by leave or holidays. A day where the person's processes are closed (`NON_OPERATING`) counts as the off. A week crossing a month boundary belongs to the month containing the person's anchor weekday (their preferred off day, else Sunday).

**Step 3, order.** People with the fewest alternatives place their offs first. This is the most-constrained-first heuristic:

```
slack(person) = min over their processes of (primaries + backups - minStaff)
sort by slack, then 7-day processes first, then a stable tie-break that rotates monthly
```

Meera (Urban Paws, no backup) has slack 0 and goes first. A floater has no processes and goes last, fitting around everyone.

**Step 4, score candidate days**, week by week:

| Situation | Penalty |
| --- | --- |
| Leaves a process short and no backup can step in | +1000 |
| Leaves it short but a backup is working and has capacity | +40 |
| Not the preferred off weekday | +10 |
| No preference and not Sunday | +3 |
| Different weekday from last week's off | +2 |
| Each weekday earlier than the person's usual off day | +1 |

Days that would put the person past `maxConsecutiveWorkDays` are not allowed (unless nothing else is possible, in which case the validator reports it). The lowest score wins, and if it needs a backup, the backup gets the cover duty.

Why the last penalty (drift) exists: with one off per week and a 6-day cap, next week's off can never be later in the week than this week's. If the off is on Wednesday, the next must be by the following Wednesday. So an early off "sticks" for the rest of the month, and the planner prefers the latest acceptable day. The same fact explains why Sunday rotation between two people sharing a process is limited inside one month.

It also crosses months. If someone works the last 6 days of February, their first March off is forced onto Monday 1 March, and with no extra rest every later off stays on Monday too. In the demo data that put two people's off on Holi (Monday 22 March), the one day their backups are also off. The only way to move an off later is one extra rest day, so the suggestion engine has a fix for exactly that (see section 5), and repair uses it. A test generates December to April back to back, carrying each month into the next, and checks that every month ends with exactly the gaps the readiness check predicts.

**Step 5, repair** (`repair.ts`). For each remaining hard error, take the best fix from the suggestion engine that is marked automatic: use a designated backup, move a primary's or backup's off within the week, add one extra rest day so an off can move later, or give a missing rest day. Apply it only if errors go down, or errors stay equal and missing headcount goes down. Every accepted move lowers that score, so the loop terminates and can never make the roster worse.

**Step 6, validate.** Whatever is still uncovered is an error with a reason. Rest is never removed to hide a gap.

## 4. Validator (`validator.ts`)

A list of rule objects `{ code, severity, kind, label, description, check(view) }`. Adding a rule is one new entry.

| Code | Severity | Rule |
| --- | --- | --- |
| `COVERAGE_GAP` | error | each operating process-day has at least `minStaff` people (reported per brand-day) |
| `WORKING_ON_LEAVE` | error | nobody works on approved leave or comp-off |
| `MAX_CONSECUTIVE` | error | working streak within the limit, carried across months |
| `WEEKLY_OFF_MISSING` | error | weekly offs given in every week |
| `COVER_OVERLOAD` | error | at most N extra brands covered per day |
| `COVER_WHILE_OFF` | error | cover duty only on a working day |
| `PREFERENCE_MISSED` | warning | preferred off weekday honoured |
| `SUNDAY_FAIRNESS` | warning | Sunday work within 1 among people sharing a process |
| `BACKUP_OVERUSE` | warning | a backup covering more than 6 days a month |
| `BORROWED_COVER` | warning | cover from someone who is not a designated backup |
| `IDLE_WORKDAY` | warning | rostered to work with nothing to cover |
| `COMP_OFF_EARNED` | info | worked a holiday or a rest day for cover |

Issue IDs are stable (`COVERAGE_GAP:brand:date`), so the before and after lists of any change can be diffed.

## 5. Suggestions (`suggestions.ts`)

For a coverage gap, the candidates are:

| Kind | Automatic? |
| --- | --- |
| A designated backup who is working covers it | yes |
| Several backups together, one per short process | yes |
| The primary moves their weekly off to another day that week | yes |
| A backup on their off day works and moves their off | yes |
| The primary gets one extra rest day the week before, so their off can move later; backups cover both days | yes |
| Borrow a pod member or floater who is working | manager decision |
| Someone whose own processes are closed that day covers and earns a comp-off | manager decision |
| Ask the person on leave if it can move | information only |

Each candidate is applied to a copy of the roster and run through the full validator. Ranking: does it close the gap, then the change in errors, then the change in missing headcount, then how disruptive the kind is, then the change in warnings.

## 6. Change handling (`impact.ts`)

`simulate(input, roster, scenario)` adds the leave as approved, sets those cells, validates, and diffs against the current issues. It returns ranked fixes for each new error and an auto-repair restricted to the weeks the change touches. Nothing is saved until the manager approves.

Leave that was approved can be cancelled later (the person is coming in after all). The leave days go back to the person's normal state in every month that has a roster, a repair limited to those weeks fixes any rest rule that breaks, and the change is logged like any other.

## 7. Worked example from the demo data

Zenfit Active: CS runs 365 days, NDR runs Mon to Sat. Ravi is primary on both and prefers Sunday off. Sneha is the backup, and her own brand (Chai NDR and Retention) runs Mon to Sat.

1. The readiness check sees a 7-day process with one primary and a backup, so the verdict is "relies on Sneha for about 5 days".
2. Base states: Ravi is `WORKING` every day (CS never closes). Sneha is `NON_OPERATING` every Sunday.
3. Order: Ravi has slack 1 and is placed early.
4. In week 4 to 10 Jan (his last off was Saturday 2 Jan), Sunday 10 scores 1000 + 2: CS goes short and Sneha cannot cover because she is not working that day. Saturday 9 scores 40 + 10 + 1 = 51: backup available, not preferred, one weekday before his usual Sunday. Monday 4 scores 40 + 10 + 2 + 6 = 58. Saturday wins, and Sneha gets `covers: [Zenfit CS, Zenfit NDR]` on Saturdays.
5. The validator reports no gap, plus a preference warning for Ravi each week, which tells the manager why Sunday was not possible.
6. Ravi's leave on 20 Jan, simulated: a new `COVERAGE_GAP:brd_zenfit:2027-01-20`. The top fix is "Sneha covers": it closes the gap with no new errors, and auto-repair applies exactly that.

## 8. Complexity

With E people, D days, P processes and B brands, validation is O(E·D + P·D). On the demo (36 x 31, 56 processes) that is a few milliseconds, which is why every edit can be re-validated in the browser before saving. Generation including repair takes about 0.2 seconds.
