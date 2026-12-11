import { buildContext, completeEntries, formatDay, isValidMonth } from "@/engine";
import { loadPlanningInput, loadRoster } from "@/lib/repo";

/**
 * GET /api/export?month=2027-01&format=grid|long
 * grid: one row per person, one column per day (what a manager opens in Excel).
 * long: one row per person per day, with cover duty spelled out.
 */
const CODE: Record<string, string> = {
  WORKING: "W",
  WEEKLY_OFF: "WO",
  PUBLIC_HOLIDAY: "PH",
  LEAVE: "L",
  COMP_OFF: "CO",
  NON_OPERATING: "NO",
};

const csv = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? "";
  const format = url.searchParams.get("format") === "long" ? "long" : "grid";
  if (!isValidMonth(month)) return new Response("Invalid month", { status: 400 });
  const [input, roster] = await Promise.all([loadPlanningInput(month), loadRoster(month)]);
  if (!roster) return new Response("No roster for this month", { status: 404 });
  const ctx = buildContext(input);
  const entries = completeEntries(ctx, roster.entries).entries;
  const byKey = new Map(entries.map((e) => [`${e.employeeId}|${e.date}`, e]));
  const podName = (id: string | null) => (id ? ctx.pod.get(id)?.name ?? "" : "");
  const coverText = (covers: string[]) =>
    covers
      .map((p) => ctx.process.get(p))
      .filter(Boolean)
      .map((p) => `${ctx.brand.get(p!.brandId)?.name} ${p!.name}`)
      .join("; ");

  const lines: string[] = [];
  if (format === "grid") {
    lines.push(["Code", "Name", "Pod", ...ctx.days.map(formatDay)].map(csv).join(","));
    for (const e of ctx.employees) {
      const cells = ctx.days.map((d) => {
        const entry = byKey.get(`${e.id}|${d}`);
        if (!entry) return "";
        return CODE[entry.state] + (entry.covers.length ? "+C" : "");
      });
      lines.push([e.code, e.name, podName(e.podId), ...cells].map(csv).join(","));
    }
    lines.push("");
    lines.push(csv("Legend: W working, WO weekly off, PH public holiday, L leave, CO comp-off, NO own processes closed, +C covering another brand"));
  } else {
    lines.push(["Date", "Code", "Name", "Pod", "State", "Covering", "Locked"].join(","));
    for (const d of ctx.days) {
      for (const e of ctx.employees) {
        const entry = byKey.get(`${e.id}|${d}`);
        if (!entry) continue;
        lines.push([d, e.code, e.name, podName(e.podId), entry.state, coverText(entry.covers), entry.locked ? "yes" : ""].map(csv).join(","));
      }
    }
  }
  return new Response(lines.join("\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="roster-${month}-${format}${roster.status === "PUBLISHED" ? `-v${roster.publishedVersion}` : "-draft"}.csv"`,
    },
  });
}
