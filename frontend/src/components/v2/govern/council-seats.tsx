// V2 Council seats — the membership editor, written once, opened by both shells.
//
// WHY THIS EXISTS
//
// The legacy Council page carried its own `CouncilModal`: a `div` with
// `role="dialog"`, `aria-modal`, a backdrop and no focus trap, no Escape
// handling, no scroll lock and no focus restore — the file's whole entry on the
// `ds.v2` hand-rolled-dialog ledger. Inside it sat the per-seat model picker,
// which was the legacy `components/ModelPicker.tsx` (its own hand-rolled modal,
// still on the ledger for the other surfaces that use it).
//
// So the editor moves here, onto Radix Dialog and the shared V2 model picker:
// focus trap, Escape, scroll lock, focus restore and `aria-modal` done once, and
// one rule about which models a seat may name.
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The legacy console page and the V2 Council surface both render THIS dialog. The
// legacy page is not deleted in this slice — the legacy console still has its own
// Council row — but its editor is this component, so the two cannot drift and
// there is no second copy of the rule that decides a membership may be saved
// (`councilSeatsValid`, in `lib/council.ts`).
//
// WHAT DID NOT CHANGE
//
// The endpoint (`/api/council/set`), the payload (`members: [{seat, model}]`),
// the refusal to save a seat with no model, the "Add seat" / "N seats" wording
// the legacy tests read, and the daemon's own report of models it does not know
// (the caller toasts `unknown_models` — this dialog does not second-guess it).
import * as React from "react";
import { Plus, RefreshCw, Users, X } from "lucide-react";
import { Badge, Button } from "@/components/ui/v2/button";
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
  "h-control w-32 shrink-0 rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent";

/**
 * The membership editor.
 *
 * The caller owns `open` and closes the dialog itself once the write lands, so a
 * failed write can leave the editor up with the error toasted instead of
 * vanishing under the operator. The DRAFT is this component's: it is seeded from
 * `members` every time the dialog opens, so a cancelled edit leaves nothing
 * behind and a reload while the dialog is open cannot clobber what was typed.
 */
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
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent/10 text-accent">
            <Users className="size-4" />
          </span>
          <div className="min-w-0">
            <DialogTitle>Council seats</DialogTitle>
            <DialogDescription>Pick the named models that deliberate as a panel.</DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="grid gap-field-gap">
          {draft.map((m, i) => (
            <div key={i} className="flex flex-wrap items-center gap-row-gap">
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
                title="Remove member"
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
            <Badge tone="neutral" className="ml-auto">
              {draft.length} seats
            </Badge>
          </div>

          {!valid && (
            <p className="text-xs text-ink-muted">
              {draft.length === 0
                ? "A council needs at least one seat — add one and give it a model."
                : "Each seat must have a model selected."}
            </p>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onSave(draft)} disabled={saving || !valid}>
            {saving ? <RefreshCw className="size-3.5 animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
