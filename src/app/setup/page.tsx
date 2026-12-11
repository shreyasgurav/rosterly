import Link from "next/link";
import { BrandsTab, type BrandRow } from "@/components/setup/brands";
import { HolidaysTab, LeavesTab, PodsTab } from "@/components/setup/other-tabs";
import { PeopleTab, type PersonRow } from "@/components/setup/people";
import { PageHeader } from "@/components/ui";
import { formatMonth } from "@/engine/dates";
import { fromDbDate, prisma } from "@/lib/db";
import { monthParam } from "@/lib/month";
import { loadPlanningInput } from "@/lib/repo";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "brands", label: "Brands & processes" },
  { id: "people", label: "People" },
  { id: "pods", label: "Pods" },
  { id: "leaves", label: "Leave" },
  { id: "holidays", label: "Holidays" },
] as const;

export default async function SetupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const month = monthParam(sp.month);
  const tab = (TABS.find((t) => t.id === sp.tab)?.id ?? "brands") as (typeof TABS)[number]["id"];

  const [pods, employees, brands, processes, assignments, rules, holidays, input, rosterCount] = await Promise.all([
    prisma.pod.findMany({ orderBy: { name: "asc" } }),
    prisma.employee.findMany({ orderBy: { code: "asc" } }),
    prisma.brand.findMany({ orderBy: { name: "asc" } }),
    prisma.process.findMany({ orderBy: { name: "asc" } }),
    prisma.assignment.findMany(),
    prisma.processDayRule.findMany({ orderBy: { date: "asc" } }),
    prisma.holiday.findMany({ orderBy: { date: "asc" } }),
    loadPlanningInput(month),
    prisma.roster.count({ where: { month } }),
  ]);

  const podName = (id: string | null) => pods.find((p) => p.id === id)?.name ?? "No pod";
  const people = employees.map((e) => ({ id: e.id, name: e.name, podName: podName(e.podId) }));
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const procBrand = new Map(processes.map((p) => [p.id, p.brandId]));

  const personRows: PersonRow[] = employees.map((e) => {
    const mine = assignments.filter((a) => a.employeeId === e.id);
    const names = (role: "PRIMARY" | "BACKUP") => [...new Set(mine.filter((a) => a.role === role).map((a) => brandName.get(procBrand.get(a.processId)!)!))];
    return { ...e, owns: names("PRIMARY"), backs: names("BACKUP"), isLead: pods.some((p) => p.leadId === e.id) };
  });

  const brandRows: BrandRow[] = brands.map((b) => ({
    id: b.id,
    name: b.name,
    active: b.active,
    processes: processes
      .filter((p) => p.brandId === b.id)
      .map((p) => ({
        id: p.id,
        brandId: p.brandId,
        name: p.name,
        operatingWeekdays: p.operatingWeekdays,
        operatesOnHolidays: p.operatesOnHolidays,
        minStaff: p.minStaff,
        active: p.active,
        primaries: assignments.filter((a) => a.processId === p.id && a.role === "PRIMARY").map((a) => a.employeeId),
        backups: assignments.filter((a) => a.processId === p.id && a.role === "BACKUP").map((a) => a.employeeId),
        rules: rules.filter((r) => r.processId === p.id).map((r) => ({ id: r.id, date: fromDbDate(r.date), operates: r.operates, minStaff: r.minStaff, note: r.note })),
      })),
  }));

  const podRows = pods.map((p) => {
    const members = employees.filter((e) => e.podId === p.id).map((e) => e.id);
    const brandsOfPod = new Set(assignments.filter((a) => a.role === "PRIMARY" && members.includes(a.employeeId)).map((a) => procBrand.get(a.processId)));
    return { id: p.id, name: p.name, leadId: p.leadId, members, brands: brandsOfPod.size };
  });

  return (
    <div className="pb-12">
      <PageHeader title="Setup" subtitle="Everything the roster is built from. Changes here need no code and show up in the readiness check straight away." />
      <div className="mb-5 flex gap-1 border-b border-neutral-200 px-8">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/setup?month=${month}&tab=${t.id}`}
            className={`-mb-px border-b-2 px-3 pb-2.5 text-[13px] font-medium ${tab === t.id ? "border-neutral-900 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}
          >
            {t.label}
            {t.id === "leaves" && input.allLeaves.some((l) => l.status === "PENDING") && (
              <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-800">{input.allLeaves.filter((l) => l.status === "PENDING").length}</span>
            )}
          </Link>
        ))}
      </div>
      <div className="px-8">
        {tab === "brands" && <BrandsTab brands={brandRows} people={people} />}
        {tab === "people" && <PeopleTab people={personRows} pods={pods.map((p) => ({ id: p.id, name: p.name, leadId: p.leadId }))} />}
        {tab === "pods" && <PodsTab pods={podRows} people={people} />}
        {tab === "leaves" && (
          <>
            <p className="mb-3 text-sm text-neutral-500">Leave overlapping {formatMonth(month)}.</p>
            <LeavesTab month={month} leaves={input.allLeaves} people={people} hasRoster={rosterCount > 0} />
          </>
        )}
        {tab === "holidays" && <HolidaysTab holidays={holidays.map((h) => ({ id: h.id, date: fromDbDate(h.date), name: h.name }))} />}
      </div>
    </div>
  );
}
