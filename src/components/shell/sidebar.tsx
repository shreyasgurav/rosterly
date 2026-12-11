"use client";

import { CalendarDays, ChevronLeft, ChevronRight, History, LayoutGrid, RotateCcw, Settings2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { resetDemoAction } from "@/app/actions";
import { formatMonth, isValidMonth, shiftMonth } from "@/engine/dates";
import { DEFAULT_MONTH } from "@/lib/month";
import { useToast } from "../toast";
import { Button, cn, Modal } from "../ui";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/roster", label: "Roster", icon: CalendarDays },
  { href: "/setup", label: "Setup", icon: Settings2 },
  { href: "/activity", label: "Activity", icon: History },
];

export function Sidebar({ demoReset }: { demoReset: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const raw = params.get("month");
  const month = raw && isValidMonth(raw) ? raw : DEFAULT_MONTH;
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  const go = (m: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("month", m);
    router.push(`${pathname}?${next.toString()}`);
  };

  return (
    <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-neutral-100 bg-white">
      <div className="flex h-16 items-center border-b border-neutral-100 px-5">
        <Link href={`/?month=${month}`} className="text-[17px] font-semibold tracking-tight text-neutral-900">
          smart roster
        </Link>
      </div>

      <div className="px-3 pt-4">
        <div className="flex items-center justify-between rounded-xl px-1 py-1">
          <button className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900" onClick={() => go(shiftMonth(month, -1))} aria-label="Previous month">
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-[13px] font-medium tabular-nums text-neutral-900">{formatMonth(month)}</span>
          <button className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900" onClick={() => go(shiftMonth(month, 1))} aria-label="Next month">
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={`${href}?month=${month}`}
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition",
                active ? "bg-neutral-100 font-medium text-neutral-900" : "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900",
              )}
            >
              <Icon className="size-4" strokeWidth={1.5} />
              {label}
            </Link>
          );
        })}
      </nav>

      {demoReset && (
        <div className="p-3">
          <button
            onClick={() => setConfirm(true)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] text-neutral-500 transition hover:bg-neutral-50 hover:text-neutral-900"
          >
            <RotateCcw className="size-4" strokeWidth={1.5} /> Reset demo data
          </button>
        </div>
      )}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Reset demo data?"
        subtitle="Restores the 36-person demo company and deletes all rosters and changes."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await resetDemoAction();
                  setConfirm(false);
                  if (r.ok) {
                    toast({ tone: "success", title: "Demo data restored" });
                    router.push(`/?month=${DEFAULT_MONTH}`);
                  } else toast({ tone: "error", title: "Reset failed", body: r.error });
                })
              }
            >
              Reset
            </Button>
          </>
        }
      >
        <p className="text-sm text-neutral-600">Use this if the demo got messy. It cannot be undone.</p>
      </Modal>
    </aside>
  );
}
