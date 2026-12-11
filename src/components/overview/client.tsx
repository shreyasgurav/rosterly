"use client";

import { Check, ChevronDown, Sparkles, UserPlus, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addBrandBackupAction, generateRosterAction } from "@/app/actions";
import type { Risk } from "@/engine/feasibility";
import { useToast } from "../toast";
import { Button, cn } from "../ui";

export function GenerateButton({ month, label = "Generate roster", variant = "primary", lockedCount = 0, revision }: { month: string; label?: string; variant?: "primary" | "secondary"; lockedCount?: number; revision?: number }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      loading={pending}
      title={lockedCount ? `Keeps ${lockedCount} locked cell${lockedCount === 1 ? "" : "s"} as they are` : undefined}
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
              ? `${r.data!.errors} day${r.data!.errors === 1 ? "" : "s"} could not be covered with the current team. Each one is listed with the reason.`
              : "Every required day is covered.",
          });
          router.push(`/roster?month=${month}`);
          router.refresh();
        })
      }
    >
      <Wand2 className="size-4" strokeWidth={1.5} />
      {label}
      
    </Button>
  );
}

/** "Bloom Basket: one person, 7-day process, no backup" -> ["Bloom Basket", "one person, 7-day process, no backup"] */
function splitTitle(title: string): [string, string] {
  const i = title.indexOf(": ");
  return i === -1 ? [title, ""] : [title.slice(0, i), title.slice(i + 2)];
}

const DOT: Record<Risk["level"], string> = { CRITICAL: "bg-red-500", WARNING: "bg-amber-400", INFO: "bg-neutral-300" };

export function RiskList({ month, risks }: { month: string; risks: Risk[] }) {
  const [showCovered, setShowCovered] = useState(false);
  const serious = risks.filter((r) => r.level !== "INFO");
  const covered = risks.filter((r) => r.level === "INFO");
  return (
    <div>
      {serious.length === 0 && (
        <div className="flex items-center gap-2 px-5 pb-5 text-sm text-neutral-600">
          <Check className="size-4 text-emerald-600" /> Every brand can be fully covered this month.
        </div>
      )}
      <div className="divide-y divide-neutral-100 border-t border-neutral-100">
        {serious.map((r) => (
          <RiskRow key={r.id} month={month} risk={r} />
        ))}
        {showCovered && covered.map((r) => <RiskRow key={r.id} month={month} risk={r} />)}
      </div>
      {covered.length > 0 && (
        <button
          onClick={() => setShowCovered((v) => !v)}
          className="flex w-full items-center gap-1.5 border-t border-neutral-100 px-5 py-3 text-left text-[13px] text-neutral-500 transition hover:text-neutral-900"
        >
          <ChevronDown className={cn("size-4 transition", showCovered && "rotate-180")} />
          {showCovered ? "Hide" : "Show"} {covered.length} brand{covered.length === 1 ? "" : "s"} covered by a backup
        </button>
      )}
    </div>
  );
}

function RiskRow({ month, risk }: { month: string; risk: Risk }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [explanation, setExplanation] = useState<{ text: string; source: string } | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [brand, reason] = splitTitle(risk.title);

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
    <div>
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-neutral-50">
        <span className={cn("size-2 shrink-0 rounded-full", DOT[risk.level])} />
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className="font-medium text-neutral-900">{brand}</span>
          {reason && <span className="text-neutral-500"> · {reason}</span>}
        </span>
        {risk.level === "CRITICAL" && risk.expectedGapDays > 0 && (
          <span className="shrink-0 text-[13px] tabular-nums text-red-600">
            {risk.expectedGapDays} gap day{risk.expectedGapDays === 1 ? "" : "s"}
          </span>
        )}
        <ChevronDown className={cn("size-4 shrink-0 text-neutral-400 transition", open && "rotate-180")} />
      </button>

      {open && (
        <div className="animate-in space-y-3 px-5 pb-4 pl-10">
          <p className="text-[13px] leading-relaxed text-neutral-600">{risk.message}</p>
          <p className="text-[13px] leading-relaxed text-neutral-900">{risk.recommendation}</p>

          {risk.candidates.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs text-neutral-500">Make one of them the backup</div>
              <div className="flex flex-wrap gap-2">
                {risk.candidates.map((c) => (
                  <Button
                    key={c.employeeId}
                    size="sm"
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
                    <UserPlus className="size-3.5" strokeWidth={1.5} />
                    {c.name}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {explanation ? (
            <div className="animate-in rounded-xl bg-neutral-50 p-3.5 text-[13px] leading-relaxed text-neutral-700">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-neutral-500">
                <Sparkles className="size-3.5" strokeWidth={1.5} /> {explanation.source === "template" ? "Explanation" : "AI explanation"}
              </div>
              {explanation.text}
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={explain} loading={explaining} className="-ml-3">
              <Sparkles className="size-3.5" strokeWidth={1.5} /> Explain in plain words
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
