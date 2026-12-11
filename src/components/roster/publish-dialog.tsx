"use client";

import { Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { publishRosterAction } from "@/app/actions";
import { formatMonth } from "@/engine/dates";
import { useToast } from "../toast";
import { Button, Checkbox, Modal, Textarea } from "../ui";
import { useRoster } from "./model";

/** Publishing is blocked while hard errors exist, unless the manager accepts them in writing. */
export function PublishDialog({ open, onClose, revision, nextVersion }: { open: boolean; onClose: () => void; revision: number; nextVersion: number }) {
  const m = useRoster();
  const router = useRouter();
  const toast = useToast();
  const errors = m.issues.filter((i) => i.severity === "ERROR");
  const warnings = m.issues.filter((i) => i.severity === "WARNING").length;
  const [accept, setAccept] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const blocked = errors.length > 0 && (!accept || note.trim().length < 5);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Publish ${formatMonth(m.month)} as v${nextVersion}`}
      subtitle="Publishing marks this as the roster the team works from. Later changes are tracked against it."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={blocked}
            loading={saving}
            onClick={async () => {
              setSaving(true);
              const r = await publishRosterAction({ month: m.month, revision, note: note.trim() || undefined, acceptKnownGaps: accept });
              setSaving(false);
              if (!r.ok) {
                toast({ tone: "error", title: "Not published", body: r.error });
                if (r.conflict) router.refresh();
                return;
              }
              toast({ tone: "success", title: `Published v${r.data!.version}` });
              onClose();
              router.refresh();
            }}
          >
            <Send className="size-4" /> Publish
          </Button>
        </>
      }
    >
      {errors.length === 0 ? (
        <p className="text-sm text-emerald-700">
          No hard-rule violations. {warnings > 0 && <span className="text-neutral-600">{warnings} warning(s) about preferences and fairness remain, which is allowed.</span>}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
            <div className="font-medium">{errors.length} unresolved error(s)</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {errors.slice(0, 6).map((e) => (
                <li key={e.id}>{e.title}</li>
              ))}
              {errors.length > 6 && <li>and {errors.length - 6} more</li>}
            </ul>
          </div>
          <Checkbox checked={accept} onChange={setAccept} label="I accept these gaps for now and have told the client or team" />
          {accept && (
            <Textarea
              rows={3}
              placeholder="Why these gaps are accepted, e.g. Urban Paws and Bloom Basket backups start 1 Feb; client informed on 28 Dec."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
          <p className="text-xs text-neutral-500">The note is stored with the published version and shown in Activity.</p>
        </div>
      )}
    </Modal>
  );
}
