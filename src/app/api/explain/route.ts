import { NextResponse } from "next/server";
import { z } from "zod";
import { buildContext, checkFeasibility, completeEntries, isValidMonth, suggestFixes, toEntryMap, validate } from "@/engine";
import { explain, issueFacts, riskFacts } from "@/lib/explain";
import { loadPlanningInput, loadRoster } from "@/lib/repo";

/**
 * POST /api/explain { month, issueId } or { month, riskId }
 * The server recomputes the issue from the saved roster, so the model only ever
 * sees facts the engine produced, never text sent by the browser.
 */
const body = z.object({
  month: z.string().refine(isValidMonth),
  issueId: z.string().max(200).optional(),
  riskId: z.string().max(200).optional(),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.issueId && !parsed.data.riskId)) {
    return NextResponse.json({ error: "Send month and issueId or riskId." }, { status: 400 });
  }
  const { month, issueId, riskId } = parsed.data;
  const input = await loadPlanningInput(month);
  const ctx = buildContext(input);

  if (riskId) {
    const risk = checkFeasibility(input).risks.find((r) => r.id === riskId);
    if (!risk) return NextResponse.json({ error: "That risk no longer exists." }, { status: 404 });
    const facts = riskFacts(ctx, risk);
    return NextResponse.json({ ...(await explain(facts)), facts });
  }

  const roster = await loadRoster(month);
  if (!roster) return NextResponse.json({ error: "No roster for this month." }, { status: 404 });
  const entries = toEntryMap(completeEntries(ctx, roster.entries).entries);
  const issues = validate(ctx, entries);
  const issue = issues.find((i) => i.id === issueId);
  if (!issue) return NextResponse.json({ error: "That issue is already resolved." }, { status: 404 });
  const fixes = suggestFixes(ctx, entries, issue, { baseIssues: issues, limit: 3 });
  const facts = issueFacts(ctx, entries, issue, fixes);
  return NextResponse.json({ ...(await explain(facts)), facts });
}
