import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Server actions against a real Postgres database.
 *
 * Runs only when TEST_DATABASE_URL is set, because it wipes and reseeds that
 * database. Never point it at production.
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5434/roster npm run test:db
 */
const url = process.env.TEST_DATABASE_URL;

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe.skipIf(!url)("server actions on Postgres", () => {
  const M = "2027-01";
  let a: typeof import("./actions");
  let repo: typeof import("@/lib/repo");
  let prisma: typeof import("@/lib/db").prisma;
  const cell = async (employeeId: string, date: string) =>
    (await repo.loadRoster(M))!.entries.find((e) => e.employeeId === employeeId && e.date === date)!;
  const revision = async () => (await repo.loadRoster(M))!.revision;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    a = await import("./actions");
    repo = await import("@/lib/repo");
    prisma = (await import("@/lib/db")).prisma;
    const { seedDemo } = await import("@/lib/seed");
    await seedDemo(prisma);
  }, 60_000);

  it("generates the demo month with exactly the predicted gaps", async () => {
    const r = await a.generateRosterAction(M);
    expect(r).toEqual({ ok: true, data: { errors: 14, coveragePct: 98.4 } });
    expect((await repo.loadRoster(M))!.entries).toHaveLength(36 * 31);
  });

  it("rejects writes based on a stale revision", async () => {
    const rev = await revision();
    expect((await a.generateRosterAction(M, rev - 1)).ok).toBe(false);
    const edit = await a.applyChangesAction({ month: M, revision: rev - 1, changes: [{ employeeId: "emp_ishita", date: "2027-01-06", state: "WEEKLY_OFF" }], kind: "EDIT", summary: "x" });
    expect(edit).toMatchObject({ ok: false, conflict: true });
    expect(await revision()).toBe(rev);
  });

  it("stores exactly what the engine validated and logs error counts", async () => {
    const r = await a.applyChangesAction({
      month: M,
      revision: await revision(),
      changes: [{ employeeId: "emp_ishita", date: "2027-01-06", state: "WEEKLY_OFF", covers: ["prc_zenfit_cs"] }],
      kind: "EDIT",
      summary: "Ishita off",
    });
    expect(r).toMatchObject({ ok: true, data: { errorsBefore: 14, errorsAfter: 15 } });
    expect((await cell("emp_ishita", "2027-01-06")).covers).toEqual([]);
    const log = await prisma.changeLog.findFirstOrThrow({ where: { kind: "EDIT" } });
    expect([log.errorsBefore, log.errorsAfter]).toEqual([14, 15]);
  });

  it("refuses changes outside the roster month", async () => {
    const r = await a.applyChangesAction({ month: M, revision: await revision(), changes: [{ employeeId: "emp_ishita", date: "2027-02-06", state: "WEEKLY_OFF" }], kind: "EDIT", summary: "x" });
    expect(r.ok).toBe(false);
  });

  it("approves a pending leave onto the roster, then cancels it and restores the day", async () => {
    const leave = await prisma.leave.findFirstOrThrow({ where: { employeeId: "emp_ravi", status: "PENDING" } });
    const approved = await a.approveLeaveAction({
      month: M,
      revision: await revision(),
      leave: { id: leave.id, employeeId: "emp_ravi", startDate: "2027-01-20", endDate: "2027-01-20", type: "PLANNED" },
      summary: "Approved Ravi",
    });
    expect(approved.ok).toBe(true);
    expect((await cell("emp_ravi", "2027-01-20")).state).toBe("LEAVE");

    expect((await a.rejectLeaveAction(leave.id)).ok).toBe(false); // approved leave is cancelled, not rejected
    const cancelled = await a.cancelLeaveAction(leave.id);
    expect(cancelled).toMatchObject({ ok: true, data: { daysRestored: 1 } });
    expect((await cell("emp_ravi", "2027-01-20")).state).toBe("WORKING");
    expect((await prisma.leave.findUniqueOrThrow({ where: { id: leave.id } })).status).toBe("CANCELLED");
    expect((await a.cancelLeaveAction(leave.id)).ok).toBe(false);
  });

  it("blocks publishing with errors unless accepted with a note, and flags later edits", async () => {
    const rev = await revision();
    expect((await a.publishRosterAction({ month: M, revision: rev })).ok).toBe(false);
    expect(await a.publishRosterAction({ month: M, revision: rev, acceptKnownGaps: true, note: "Known gaps on Urban Paws and Bloom Basket" })).toEqual({ ok: true, data: { version: 1 } });
    expect((await a.publishRosterAction({ month: M, revision: rev, acceptKnownGaps: true, note: "again" })).ok).toBe(false);

    await a.applyChangesAction({ month: M, revision: await revision(), changes: [{ employeeId: "emp_ishita", date: "2027-01-06", state: "WORKING" }], kind: "EDIT", summary: "Ishita back" });
    const roster = (await repo.loadRoster(M))!;
    expect(roster.status).toBe("PUBLISHED");
    expect(roster.hasUnpublishedChanges).toBe(true);
  });

  it("validates setup input with readable messages", async () => {
    const bad = await a.saveProcessAction({ brandId: "brd_zenfit", name: "X", operatingWeekdays: [], operatesOnHolidays: false, minStaff: 1, active: true, primaries: [], backups: [] });
    expect(bad).toEqual({ ok: false, error: "Process name is too short; Pick at least one operating day" });
    expect(await a.saveBrandAction({ name: "Zenfit Active", active: true })).toEqual({ ok: false, error: "That name or date already exists." });
  });
});
