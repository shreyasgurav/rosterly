# Coverline

A browser-based roster tool for an operations team that runs support and operations (CS, ACC, NDR, Retention, Order Support) for D2C brands. A manager can plan, generate, check, edit and publish a monthly roster across pods, brands and processes, and handle late changes like leave without rebuilding the month.

**Live demo:** https://smart-roster-amber.vercel.app (pre-loaded with a 36-person demo company; January 2027 is the demo month)

![Roster grid](docs/screenshots/2-roster-company.png)

## The problem in one paragraph

About 80% of brands are handled by one person, and many processes run 7 days a week. A person needs a weekly off, so **a 7-day process with one person and no backup cannot be fully covered, whatever the scheduling logic does.** A tool that quietly fills the grid anyway gives a roster that looks valid but leaves a brand empty on someone's off day. This app checks capacity **before** generating, says exactly which brands will have gaps and how many days, suggests who could be the backup, and when a gap is unavoidable, reports it with a reason instead of faking coverage.

## Try it in two minutes

1. **Overview**: the readiness check runs before any roster exists. It flags Urban Paws and Bloom Basket (one person, 7-day processes, no backup, 5 gap days each) and Glowleaf (approved leave, no backup). Click a brand to open it, then **Explain in plain words** for the reason. Click one of the suggested names to make them the backup, and the risk disappears.
2. **Generate roster**: under a second. The result is 98.4% coverage, and the only errors left are exactly the 14 gap days the readiness check predicted.
3. **Brand view, Zenfit Active**: Ravi is the only person on a 365-day brand. His weekly off is Saturday, not his preferred Sunday, because his backup Sneha works Mon to Sat. The coverage map shows those Saturdays in black: covered by the backup.
4. **Click an issue** (e.g. "Urban Paws short on Sun 10 Jan"), then **Show fixes**: every option was applied to a copy of the roster and re-validated, so each one says what it fixes and what it would break.
5. **What if**: pick Ravi's pending leave on 20 Jan, preview the impact, then **Approve + auto-fix**. Only that week changes.
6. **Click any cell** to edit it. The issue list updates before you save.
7. **Publish**: blocked while errors exist, unless you accept them with a written note. Everything is recorded in **Activity**.

## Features

| Area | What it does |
| --- | --- |
| Setup without code | Pods and leads, people, brands, processes, operating calendars (three client patterns as presets, or custom), primary and backup assignments, date rules (sale day needs 2, audit day closed), holidays, leave requests |
| Readiness check | Counts required vs available person-days per process and week before generating. Flags 7-day single-person brands, understaffed processes and uncovered leave, with expected gap days and ranked backup candidates |
| Generator | Deterministic greedy placement of weekly offs (most constrained people first) plus a repair pass. Rosters backups as cover on the primary's off days. Never fakes coverage |
| Validator | 12 rules: 6 hard (coverage, availability, max consecutive days, weekly off, cover load, cover on a day off), 5 soft (preference, Sunday fairness, backup overuse, borrowed cover, idle day), 1 info (comp-off earned) |
| Five views | Company grid with work and rest totals per person, pod, brand and process coverage heatmaps, employee calendar with stats |
| Manual edits | Click a cell, change the state or add a cover duty, see new and resolved issues before saving. Edits lock the cell so regeneration keeps them. Undo |
| Change handling | "What if" applies a leave to a copy, offers one-click examples picked from the data (sole owner out with and without a backup, one of a team out, a busy backup out for a week), lists what breaks, ranked fixes per gap, and an auto-fix limited to the affected week. Approved leave can be cancelled later, which puts the days back and repairs that week |
| AI explanations | Plain-language explanation of any conflict or risk, built only from facts the engine computed. Works without an API key using a template |
| Publish flow | Draft and published versions, publish blocked by errors unless accepted with a note, changes after publish flagged for republishing |
| Audit trail | Every generate, edit, fix, leave approval and publish logged with errors before and after |
| Export | CSV grid (people x days) and a long format with cover duty spelled out |

## Screenshots

| Readiness check before generating | Brand coverage heatmap |
| --- | --- |
| ![Readiness check](docs/screenshots/1-readiness-check.png) | ![Brand coverage](docs/screenshots/3-brand-coverage.png) |
| **Conflict with verified fixes and explanation** | **What-if for a late leave** |
| ![Fixes](docs/screenshots/4-conflict-fixes.png) | ![What if](docs/screenshots/5-what-if.png) |

## Tech stack

- Next.js 15 (App Router, server actions), React 19, TypeScript, Tailwind CSS 4
- PostgreSQL with Prisma 6 (Neon in production)
- Vitest for the engine tests
- Optional LLM for explanations: OpenAI (`OPENAI_API_KEY`), called over plain HTTPS with a 9 second timeout
- Hosted on Vercel

## Run it locally

You need Node 20+ and a Postgres database (local Docker or a free Neon project).

```bash
npm install
cp .env.example .env          # then set DATABASE_URL and DIRECT_URL
npx prisma migrate deploy     # create the tables
npm run seed                  # load the 36-person demo company
npm run dev                   # open http://localhost:3000
```

Local Postgres with Docker, if you do not have one:

```bash
docker run -d --name roster-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=roster -p 5434:5432 postgres:16-alpine
# DATABASE_URL and DIRECT_URL = postgresql://postgres:postgres@localhost:5434/roster
```

Other scripts: `npm test`, `npm run test:db` (see Tests), `npm run test:coverage`, `npm run typecheck`, `npm run lint`.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection. On Neon, the pooled URL |
| `DIRECT_URL` | yes | Direct Postgres URL, used by migrations |
| `OPENAI_API_KEY` | no | Enables AI explanations through OpenAI |
| `OPENAI_MODEL` | no | Defaults to `gpt-4.1-mini` |
| `ALLOW_DEMO_RESET` | no | `true` shows the "Reset demo data" button |

Without an OpenAI key every explanation still works, built from a template over the same facts.

## Architecture

```
 Browser                                   Server (Next.js on Vercel)                 Postgres (Neon)
 ┌──────────────────────────────┐          ┌──────────────────────────────────┐
 │ Roster grid, 5 views,        │  server  │ actions.ts                       │
 │ issues panel, what-if        │ actions  │  zod validation                  │
 │                              ├─────────►│  revision check (optimistic lock)│  Prisma  ┌─────────┐
 │ src/engine  (same code)      │          │  engine re-validates on server   ├─────────►│ tables  │
 │  validate on every edit      │          │  one transaction + change log    │          └─────────┘
 │  suggest fixes, simulate     │          │ repo.ts: DB rows <-> engine types│
 └──────────────────────────────┘          │ /api/explain: facts -> LLM/template
                                           │ /api/export:  CSV                │
                                           └──────────────────────────────────┘
```

```
src/
  engine/          pure TypeScript, no DB or framework imports
    types.ts       domain types
    calendar.ts    operating calendars and date rules
    context.ts     lookups built once per run, base day states, weekly-off requirement
    coverage.ts    who counts toward which process on which day
    feasibility.ts readiness check before generating
    generator.ts   weekly-off placement + repair
    validator.ts   the rule list, single source of truth for "is this valid"
    suggestions.ts ranked, validated fixes for any issue
    repair.ts      applies safe fixes while they reduce errors
    impact.ts      what-if simulation for late changes
    *.test.ts      32 engine tests
  lib/             db client, repository, seed, AI explanation
  app/             pages, server actions, API routes
  components/      UI
prisma/            schema, migrations, seed script
```

**Why the engine is pure TypeScript.** The same functions run in the browser (instant validation of every edit, fix previews, what-if) and on the server (generation, and re-checking every write, since the client is never trusted). It is easy to test, and easy to explain: plain data in, plain data out.

**Issues are never stored.** They are a pure function of the roster and the rules, recomputed on every load, so they cannot go stale after a setup change.

More detail on the algorithm: [docs/ENGINE.md](docs/ENGINE.md).

## How the engine works, briefly

1. **Readiness check.** Per process and week: `need = sum of minStaff on operating days`, `supply = available primary days - weekly offs that must land on an operating day`. A weekly off is free only if it can fall on a day the process is closed. A 7-day process has no closed day, so every weekly off of its only person is a guaranteed gap.
2. **Base states.** Approved leave, comp-off, holidays and days when all of a person's processes are closed are fixed. Locked cells are kept.
3. **Weekly offs.** Week by week, people with the fewest alternatives choose first. Each candidate day gets a penalty: +1000 if it leaves a process short with no backup, +40 if a backup can step in, +10 if not the preferred day, +2 for changing weekday, +1 per day earlier than the usual off day. Days that would break the max-consecutive rule are not allowed. If the chosen day needs a backup, the backup is rostered as cover.
4. **Repair.** For each remaining hard violation, apply the best automatic fix (use a designated backup, move someone's off within the week, add one extra rest day so an off can move later, give a rest day) only if it strictly reduces errors, or keeps errors equal and reduces missing headcount. It always terminates and never makes things worse.
5. **Validate.** The validator decides what is valid, for generated and hand-edited rosters alike.

## Tests

```bash
npm test              # 32 engine tests, no database needed
npm run test:coverage

# Server actions against a real Postgres. Wipes and reseeds that database, so never use production.
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5434/roster npm run test:db
```

Engine coverage: 89% of lines, 100% of validator functions. The tests cover the three calendar patterns and date overrides; the readiness check (7-day single person reports 5 gap days, adding a backup removes the risk, Mon to Sat single person is fine, min-2 process understaffed, leave gaps); the generator (zero errors when feasible, backup rostered on every off day of a single-person brand, deterministic output, locked cells kept, leave respected, explicit errors when impossible with rest still given, preferences honoured, and on the demo data every error left is one the readiness check predicted, including five months generated back to back with carry-in); each hard rule on a crafted bad roster; and change handling (a leave on a single-person brand produces a gap whose top fix is the backup, auto-repair stays inside the affected week, and every suggestion agrees with the validator).

The database tests (7) run the real server actions: generate, stale-revision rejection for regenerate, edit and publish, stored cells matching what the engine validated, leave approval and cancellation, the publish gate, and readable validation messages.

## Assumptions

Things not specified, and the choice made:

1. Weeks run Monday to Sunday. Each person gets 1 weekly off per week and works at most 6 days in a row by default; both are editable per person.
2. A day when all of a person's processes are closed (Sunday for a Mon to Sat brand) counts as their weekly off. Public holidays, leave and comp-offs do not.
3. A week that crosses a month boundary belongs to the month containing the person's usual off weekday, so two months never both demand, or both skip, that week's off. If the previous month's roster exists, its working streak and offs are carried in. If not, people are assumed rested at the start of the month.
4. Staff are counted as headcount. A working person counts once on every process they are primary on that day, which is how one person runs all processes of a single-person brand. Percentage allocation is not modelled.
5. A backup counts toward coverage only on days the roster lists them as cover. One person covers at most one extra brand per day (a setting).
6. Only approved leave is planned around. The tool never cancels or moves leave on its own; it can only suggest a conversation. A manager can cancel approved leave if the person is coming in after all.
7. Working a public holiday, or giving up a rest day to cover, earns a comp-off. The balance is shown per month.
8. A person with no preference gets Sunday as their default off day when coverage allows.
9. A date rule that sets a headcount on a normally closed day opens the process that day (e.g. a Sunday sale).
10. The roster is day-level. Shift times are out of scope.
11. There is no login, so reviewers can click straight through. The "Reset demo data" button restores the demo company.

## Tell us how you think

### 1. How did you model employees, brands, processes, pods and relationships?

Everything a manager configures is a row, so a new client, pod or process needs no code. `Pod` has one optional lead (`leadId`), and `Employee` belongs to a pod. `Brand` has many `Process` rows. Each process carries its own **operating calendar**: `operatingWeekdays` (Mon to Sun) and `operatesOnHolidays`, plus `minStaff`. The three client patterns (365 days, every day except holidays, Sundays and holidays off) are presets of those two fields, and anything else is "custom". `ProcessDayRule` overrides one date (a sale day needing 2 people, a stock audit closure).

Who works on what is a many-to-many `Assignment(employee, process, role)` with role `PRIMARY` or `BACKUP`. It is per process rather than per brand, because team brands split processes between people and sometimes share one. `Holiday` is an editable list, and `Leave` is a date range with a type and an approval status.

The roster is one `Roster` per month (status, revision, published version) with one `RosterEntry` per person per day: a state (working, weekly off, public holiday, leave, comp-off, or own processes closed), a `covers` list of extra processes covered that day, `locked`, and `source`. `ChangeLog` records every change. The model keeps two ideas apart: a process's operating calendar (when the client needs cover) and a person's working schedule (when they work). The roster is the bridge between them.

### 2. How does your system generate a roster and decide whether it satisfies the constraints?

Generation is a deterministic greedy pass followed by a repair pass (see "How the engine works" above). Validity is decided by a separate validator, not by the generator, so the same check applies to generated, edited and simulated rosters. The validator is a list of small rules. The hard rules (errors) are: every operating process-day has at least `minStaff` people; nobody works on approved leave or comp-off; nobody exceeds their consecutive-day limit (carried across months); everyone gets their weekly offs; nobody covers more extra brands than the cap; and cover is only valid on a working day. The soft rules (warnings) are: preferred off day missed, uneven Sunday work in a shared process, a backup used more than 6 days a month, borrowed cover by a non-backup, and a person rostered with nothing to do. Comp-offs earned are reported as information. The roster is valid when there are zero errors. Same input, same roster: there is no randomness, and ties break on a stable key that rotates month to month so the same person does not always win.

### 3. How did you handle single-resource brands vs brands with multiple employees?

A single-resource brand is one person who is primary on all of the brand's processes. If the brand runs Mon to Sat, Sunday is that person's weekly off and nothing else is needed. If any process runs 7 days, the readiness check flags it before generation with the number of gap days, and suggests backups ranked by same pod, fewest existing backup duties and spare time. One click makes someone the backup. The generator then places the primary's off on a day the backup is working and rosters the backup as cover. Example: Ravi (Zenfit, 365 days) prefers Sunday, but his backup Sneha does not work Sundays, so Ravi's off is Saturday and the preference warning says so. For team brands the people share headcount. Offs are spread so the team is never off on the same day, processes needing 2 people use the backup on the days someone is off (Aqua Pure uses Priya), and the validator warns when a backup is used so often that the brand really needs another primary.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?

It depends on whether a backup exists. In the demo, Ravi asks for leave on 20 Jan. The what-if preview shows "Zenfit Active short on Wed 20 Jan, CS 0/1, NDR 0/1", with ranked fixes. Each fix has been applied to a copy and re-validated. The top fix is "Sneha Iyer covers Zenfit Active: closes the gap, no new errors". Other options are a pod lead or someone from the pod who is not a trained backup, marked as a manager decision. **Approve + auto-fix** applies the leave and the safest fix, touching only that week. If there is no backup (Urban Paws, Bloom Basket), the options are borrowing someone from the pod or asking someone whose own brand is closed that day to cover for a comp-off, both left to the manager. If nobody fits, the day stays an explicit error, and publishing requires the manager to accept it with a note. Leave is never cancelled by the tool.

### 5. How does your system handle conflicting requirements or insufficient staffing?

Rules are split into hard and soft. A soft preference always gives way to a hard rule: required coverage beats a preferred weekly off, and the warning shows which preference was missed and why. When two hard rules collide, coverage against rest, rest wins. The tool will not make someone work 7 days to fill a grid. The gap is reported as an error naming the brand, the processes, the headcount (0 of 1) and the cause ("Meera Joshi is on weekly off"), with verified fixes and an optional AI explanation. Insufficient staffing is caught twice: structurally before generation (readiness check), and day by day after. Publishing is blocked while errors exist unless the manager accepts them in writing, and that note is stored with the published version.

### 6. Which parts did you automate and which did you leave under human control, and why?

**Automated:** calendar resolution, the readiness check, weekly-off placement, rostering designated backups on a primary's off days, and auto-repair. Auto-repair is limited to safe moves: use a designated backup, move an off within the same week, or give a missing rest day, and only when the move strictly reduces errors. Also automated: validation of every edit before it is saved, and ranking of fixes.

**Human control:** approving leave, borrowing someone who is not a trained backup, asking someone to work their rest day, making someone a backup, accepting a known gap, locking cells and publishing. These affect people and clients, so the tool proposes and the manager decides.

**AI:** it only explains, in plain words, from facts the engine already computed. It never decides coverage or changes the roster, and the app works the same without it. That keeps results explainable, testable and repeatable.

### 7. If the company doubled its team and brand count, what would you change?

Generation takes about 0.2 seconds for 36 people x 31 days, so 2x is still fine as is. What I would change, in order:

1. Move generation to a background job and swap the greedy placement for a constraint solver (OR-Tools CP-SAT) for optimal rather than good rosters. The validator stays as the independent checker of whatever the solver returns.
2. Scope validation to the weeks and processes a change touches. Rules already work on plain data and issues have stable IDs, so this is a contained change.
3. Add per-pod permissions and a pod-lead approval step, with the grid paginated or virtualised by pod.
4. Add a comp-off ledger and a Sunday-rotation history across months, so fairness is tracked over a quarter, not only within a month.

### 8. With one extra week, what would you improve first?

1. **Pod-lead approval and notifications.** Pod leads approve their pod's roster before the manager publishes, and people are notified (email or WhatsApp) when a published roster changes.
2. **Leave and comp-off balances** across months, so approving leave also checks entitlement.
3. **Sunday rotation across months.** With one off a week and a 6-day cap, a weekly off can only move earlier in the week, never later, without an extra rest day. So fair Sunday rotation inside one month is limited. Tracking it across months fixes that.
4. **Compare two plans side by side**, e.g. with and without a new backup, before committing.
5. **Login and roles**, plus the browser test flow I ran locally added to CI.

## Known limitations

- Single-manager editing is assumed. Concurrent edits are detected through optimistic locking and rejected with a reload, not merged.
- Comp-off balance and fairness are per month.
- The greedy generator is near-optimal on realistic data, but not provably optimal. The readiness check gives a lower bound on gaps to compare against (on the demo month, the generator matches it exactly).

## Author

Built by **Shreyas Dayanand Gurav**.

- LinkedIn: [linkedin.com/in/shreyasdgurav](https://www.linkedin.com/in/shreyasdgurav)
- GitHub: [github.com/shreyasgurav](https://github.com/shreyasgurav)
- Email: shrreyasgurav@gmail.com
