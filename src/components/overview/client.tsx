"use client";

import { AlertOctagon, ChevronDown, Sparkles, UserPlus, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addBrandBackupAction, generateRosterAction } from "@/app/actions";
import type { Risk } from "@/engine/feasibility";
import { useToast } from "../toast";
import { Badge, Button, cn } from "../ui";

export function GenerateButton({ month, label = "Generate roster", variant = "primary", lockedCount = 0, revision }: { month: string; label?: string; variant?: "primary" | "secondary"; lockedCount?: number; revision?: number }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await generateRosterAction(month, revision);
          if (!r.ok) {
            if (r.conflict) router.refresh();
            return toast({ tone: "error", title: "Could not generate", body: r.error });
          }
          toast({
            tone: r.data!.errors ? "info" : "success",
            title: `Roster generated: ${r.data!.coveragePct}% coverage`,
            body: r.data!.errors
              ? `${r.data!.errors} gap(s) could not be covered with the current team. They are listed with reasons.`
              : "Every required day is covered.",
          });
          router.push(`/roster?month=${month}`);
          router.refresh();
        })
      }
    >
      <Wand2 className="size-4" />
      {label}
      {lockedCount > 0 && <span className="text-xs opacity-75">(keeps {lockedCount} locked)</span>}
    </Button>
  );
}

const LEVEL: Record<Risk["level"], { tone: "red" | "amber" | "green"; label: string }> = {
  CRITICAL: { tone: "red", label: "Will leave gaps" },
  WARNING: { tone: "amber", label: "Covered, heavy backup use" },
  INFO: { tone: "green", label: "Covered by backup" },
};

export function RiskList({ month, risks }: { month: string; risks: Risk[] }) {
  const [showCovered, setShowCovered] = useState(false);
  const serious = risks.filter((r) => r.level !== "INFO");
  const covered = risks.filter((r) => r.level === "INFO");
  return (
    <div className="divide-y divide-zinc-100">
      {serious.length === 0 && (
        <div className="px-5 py-6 text-sm text-emerald-700">No structural risks. Every brand can be fully covered this month.</div>
      )}
      {serious.map((r) => (
        <RiskRow key={r.id} month={month} risk={r} />
      ))}
      {covered.length > 0 && (
        <div>
          <button
            onClick={() => setShowCovered((v) => !v)}
            className="flex w-full items-center justify-between px-5 py-3 text-left text-[13px] font-medium text-zinc-600 hover:bg-zinc-50"
          >
            <span>
              {covered.length} brand{covered.length === 1 ? "" : "s"} need cover but have a working backup plan
            </span>
            <ChevronDown className={cn("size-4 transition", showCovered && "rotate-180")} />
          </button>
          {showCovered && covered.map((r) => <RiskRow key={r.id} month={month} risk={r} compact />)}
        </div>
      )}
    </div>
  );
}

function RiskRow({ month, risk, compact }: { month: string; risk: Risk; compact?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [explanation, setExplanation] = useState<{ text: string; source: string } | null>(null);
  const [explaining, setExplaining] = useState(false);
  const level = LEVEL[risk.level];

  const explain = async () => {
    setExplaining(true);
    try {
      const res = await fetch("/api/explain", { method: "POST", body: JSON.stringify({ month, riskId: risk.id }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setExplanation(json);
    } catch (e) {
      toast({ tone: "error", title: "Could not explain", body: String((e as Error).message) });
    } finally {
      setExplaining(false);
    }
  };

  return (
    <div className={cn("px-5", compact ? "py-3" : "py-4")}>
      <div className="flex items-start gap-3">
        {!compact && <AlertOctagon className={cn("mt-0.5 size-4 shrink-0", risk.level === "CRITICAL" ? "text-red-500" : "text-amber-500")} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{risk.title}</span>
            <Badge tone={level.tone}>{level.label}</Badge>
            {risk.expectedGapDays > 0 && risk.level === "CRITICAL" && (
              <Badge tone="red">
                {risk.expectedGapDays} gap day{risk.expectedGapDays === 1 ? "" : "s"}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[13px] text-zinc-600">{risk.message}</p>
          {!compact && <p className="mt-1 text-[13px] font-medium text-zinc-800">{risk.recommendation}</p>}
          {risk.candidates.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">Make backup:</span>
              {risk.candidates.map((c) => (
                <Button
                  key={c.employeeId}
                  size="xs"
                  variant="secondary"
                  disabled={pending}
                  title={c.reason}
                  onClick={() =>
                    start(async () => {
                      const r = await addBrandBackupAction(risk.brandId, c.employeeId);
                      if (!r.ok) return toast({ tone: "error", title: "Could not add backup", body: r.error });
                      toast({ tone: "success", title: `${c.name} is now a backup`, body: "The readiness check has been re-run." });
                      router.refresh();
                    })
                  }
                >
                  <UserPlus className="size-3.5" />
                  {c.name}
                  <span className="font-normal text-zinc-400">{c.reason.split(",")[1]?.trim()}</span>
                </Button>
              ))}
            </div>
          )}
          {explanation && (
            <div className="animate-in mt-3 rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-[13px] leading-relaxed text-zinc-700">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                <Sparkles className="size-3" /> {explanation.source === "template" ? "Explanation" : "AI explanation"}
              </div>
              {explanation.text}
            </div>
          )}
        </div>
        {!compact && (
          <Button size="xs" variant="ghost" onClick={explain} loading={explaining}>
            <Sparkles className="size-3.5" /> Explain
          </Button>
        )}
      </div>
    </div>
  );
}
