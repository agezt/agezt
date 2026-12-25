// Who sits on the council: a name and a model for each seat. A seat without a model cannot
// be saved, because the daemon refuses it too (`councilSeatsValid`).
import * as React from "react";
import { Plus, X } from "lucide-react";
import { Face } from "@/components/Face";
import { Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { ModelPicker } from "@/components/v2/model-picker";
import { councilSeatsValid, type CouncilSeat } from "@/lib/council";

/** The single-line control a seat name is typed into. */
const INPUT_CLASS =
  "h-control w-32 shrink-0 rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

/** The caller closes it once the write is done, so a write that fails leaves what was typed.
 *  The draft starts from `members` each time it opens. */
export function CouncilSeatsDialog({
  open,
  onOpenChange,
  members,
  saving,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The live membership — what the daemon answered `/api/council/members` with. */
  members: readonly CouncilSeat[];
  saving: boolean;
  onSave: (seats: CouncilSeat[]) => void;
}) {
  const [draft, setDraft] = React.useState<CouncilSeat[]>([]);

  React.useEffect(() => {
    if (open) setDraft(members.map((m) => ({ seat: m.seat, model: m.model })));
  }, [open, members]);

  const valid = councilSeatsValid(draft);

  function addSeat() {
    setDraft((prev) => [...prev, { seat: `Elder ${prev.length + 1}`, model: "" }]);
  }

  function removeSeat(index: number) {
    setDraft((prev) => prev.filter((_, i) => i !== index));
  }

  function setSeat(index: number, seat: string) {
    setDraft((prev) => prev.map((m, i) => (i === index ? { ...m, seat } : m)));
  }

  function setModel(index: number, model: string) {
    setDraft((prev) => prev.map((m, i) => (i === index ? { ...m, model } : m)));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0">
            <DialogTitle>Council seats</DialogTitle>
            <DialogDescription>Different models see different things. Give each one a name.</DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="grid gap-field-gap">
          {draft.map((m, i) => (
            <div key={i} className="flex flex-wrap items-center gap-row-gap">
              <Face slug={m.seat} size={32} />
              <input
                value={m.seat}
                onChange={(e) => setSeat(i, e.target.value)}
                placeholder="Seat name"
                aria-label={`Seat ${i + 1} name`}
                className={INPUT_CLASS}
              />
              <ModelPicker
                value={m.model}
                onChange={(id) => setModel(i, id)}
                label={`Choose the model for ${m.seat.trim() || `seat ${i + 1}`}`}
              />
              <button
                type="button"
                onClick={() => removeSeat(i)}
                title="Remove this seat"
                aria-label={`Remove ${m.seat.trim() || `seat ${i + 1}`}`}
                className="flex size-7 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:text-status-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}

          <div className="flex items-center gap-row-gap">
            <Button variant="ghost" size="sm" onClick={addSeat}>
              <Plus className="size-3.5" /> Add seat
            </Button>
            <span className="ml-auto text-sm text-ink-muted">
              {draft.length} {draft.length === 1 ? "seat" : "seats"}
            </span>
          </div>

          {!valid && (
            <p className="text-sm text-ink-muted">
              {draft.length === 0
                ? "A council needs at least one seat. Add one and give it a model."
                : "Each seat needs a model."}
            </p>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onSave(draft)} disabled={saving || !valid}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
