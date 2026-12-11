import type { PrismaClient } from "@prisma/client";
import { demoData } from "./demo-data";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Wipes the database and loads the demo dataset. Used by `npm run seed` and the Reset demo button. */
export async function seedDemo(prisma: PrismaClient) {
  const data = demoData();
  await prisma.$transaction(
    async (tx) => {
      await tx.changeLog.deleteMany();
      await tx.rosterEntry.deleteMany();
      await tx.roster.deleteMany();
      await tx.leave.deleteMany();
      await tx.processDayRule.deleteMany();
      await tx.assignment.deleteMany();
      await tx.process.deleteMany();
      await tx.brand.deleteMany();
      await tx.holiday.deleteMany();
      await tx.pod.updateMany({ data: { leadId: null } });
      await tx.employee.deleteMany();
      await tx.pod.deleteMany();

      await tx.pod.createMany({ data: data.pods.map((p) => ({ id: p.id, name: p.name })) });
      await tx.employee.createMany({ data: data.employees });
      for (const p of data.pods) await tx.pod.update({ where: { id: p.id }, data: { leadId: p.leadId } });
      await tx.brand.createMany({ data: data.brands });
      await tx.process.createMany({ data: data.processes });
      await tx.assignment.createMany({ data: data.assignments });
      await tx.holiday.createMany({ data: data.holidays.map((h) => ({ date: d(h.date), name: h.name })) });
      await tx.leave.createMany({
        data: data.leaves.map((l) => ({
          id: l.id,
          employeeId: l.employeeId,
          startDate: d(l.startDate),
          endDate: d(l.endDate),
          type: l.type,
          status: l.status,
          decidedAt: l.status === "PENDING" ? null : new Date(),
        })),
      });
      await tx.processDayRule.createMany({
        data: data.dayRules.map((r) => ({ processId: r.processId, date: d(r.date), operates: r.operates, minStaff: r.minStaff, note: r.note })),
      });
    },
    { timeout: 30_000 },
  );
  return {
    pods: data.pods.length,
    employees: data.employees.length,
    brands: data.brands.length,
    processes: data.processes.length,
  };
}
