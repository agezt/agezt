// The Skills author dialog — ONE implementation, both shells.
//
// WHY THIS EXISTS
//
// The legacy page drew its author form inside a hand-rolled `role="dialog"`
// (`SkillModal`), and it was the last hand-rolled dialog on the Skills surface —
// the one entry `src/ds.v2.test.ts` still carried for this file. A dialog written
// by hand is a dialog that owns its own focus trap, its own Escape handling, its
// own scroll lock and its own focus restore, and none of that is shared with the
// other 24 sites that did the same.
//
// So the form is a Radix Dialog on the V2 skin, written once, and BOTH shells
// open it: the V2 row (`components/v2/fleet/skills.tsx`) and the legacy page
// (`features/skills/components/page.tsx`), which the console still serves while
// the V2 flag is off.
//
// THE FOLDS ARE GONE, ON PURPOSE
//
// The legacy form grouped its six fields into four folds — Identity, Procedure,
// Matching and ownership, Lifecycle — inside a dialog that was already the fold.
// A fold inside a dialog is a second disclosure the operator has to open before
// they can type, and a labelled region that shares a name with the control
// inside it is an accessible name that answers to two elements. Six fields do
// not need a hierarchy, so they are drawn flat.
//
// Every sentence, threshold and payload this dialog draws with comes from
// `lib/skills.ts`; this file is presentation only.
import * as React from "react";
import { Pencil, Plus, RefreshCw, Sparkles } from "lucide-react";
import { postJSON } from "@/app/api";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Badge, Button } from "@/components/ui/v2/button";
import { Field } from "@/components/ui/v2/field";
import {
  skillDraftFrom,
  skillDraftMatched,
  skillEmptyDraft,
  skillImportPayload,
  skillImportValid,
  type Skill,
  type SkillDraft,
} from "@/lib/skills";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

const TEXTAREA_CLASS =
  "min-h-[8rem] w-full resize-y rounded-control border border-line-control bg-surface-inset p-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

/**
 * The author/revise form.
 *
 * It posts to `skill_import`, which lands the skill as a DRAFT (auto-staged to
 * shadow when it is well formed) — never auto-active, so a hand-authored skill
 * goes through the same promote lifecycle as a learned one.
 *
 * `initial` is what "Revise" opens: re-authoring the same name with a changed
 * body creates a NEW version with the lineage tracked, and an unchanged body
 * dedupes, so revising is always safe.
 */
export function SkillAuthorDialog({
  open,
  onOpenChange,
  initial,
  onCreated,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The skill being revised, or null when a new one is being authored. */
  initial: Skill | null;
  onCreated: (name: string, status: string) => void;
  onError: (message: string) => void;
}) {
  const editing = !!initial;
  const [draft, setDraft] = React.useState<SkillDraft>(() =>
    initial ? skillDraftFrom(initial) : skillEmptyDraft(),
  );
  const [submitting, setSubmitting] = React.useState(false);

  // A dialog that keeps the previous skill's text after the operator closed it
  // and opened "Author skill" again is a dialog that silently revises the wrong
  // thing. The draft is rebuilt from what the dialog was opened WITH.
  React.useEffect(() => {
    if (open) setDraft(initial ? skillDraftFrom(initial) : skillEmptyDraft());
  }, [open, initial]);

  const valid = skillImportValid(draft);
  const matched = skillDraftMatched(draft);

  function set(field: keyof SkillDraft, value: string) {
    setDraft((d) => ({ ...d, [field]: value }));
  }

  async function create() {
    if (!valid) return;
    setSubmitting(true);
    try {
      const r = await postJSON("/api/skill/import", skillImportPayload(draft));
      onCreated(r.name || draft.name.trim(), r.status || "draft");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          {editing ? (
            <Pencil className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          ) : (
            <Sparkles className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          )}
          <div className="min-w-0 flex-1">
            <DialogTitle>{editing ? `Revise ${initial?.name || "skill"}` : "Author skill"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "A changed procedure becomes a new version and leaves the current skill untouched until it is promoted."
                : "A new skill enters the library as draft or shadow, and goes active only after promotion."}
            </DialogDescription>
          </div>
          <Badge tone={valid ? "good" : "warn"}>{valid ? "ready" : "needs name/body"}</Badge>
          <Badge tone={matched ? "accent" : "neutral"}>{matched ? "matched" : "manual"}</Badge>
          {draft.agent.trim() && <Badge tone="accent">agent {draft.agent.trim()}</Badge>}
        </DialogHeader>

        <DialogBody className="space-y-block">
          <div className="grid gap-field-gap sm:grid-cols-2">
            <Field id="skill-name" label="Skill name" required description="What the agent calls it.">
              <input
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="e.g. deploy-release"
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="skill-description" label="Description" description="One line, used for recall.">
              <input
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="one line, used for recall"
                className={INPUT_CLASS}
              />
            </Field>
          </div>

          <Field
            id="skill-body"
            label="Body (the procedure)"
            required
            description="Concrete, reusable steps the agent should follow when this skill applies."
          >
            <textarea
              value={draft.body}
              onChange={(e) => set("body", e.target.value)}
              placeholder="Concrete, reusable steps the agent should follow when this skill applies..."
              className={TEXTAREA_CLASS}
            />
          </Field>

          <div className="grid gap-field-gap sm:grid-cols-2">
            <Field
              id="skill-triggers"
              label="Triggers"
              description="Comma-separated phrases that surface it in recall."
            >
              <input
                value={draft.triggers}
                onChange={(e) => set("triggers", e.target.value)}
                placeholder="deploy, ship, release"
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="skill-tools" label="Tools required" description="Comma-separated tool names.">
              <input
                value={draft.tools}
                onChange={(e) => set("tools", e.target.value)}
                placeholder="shell, file"
                className={INPUT_CLASS}
              />
            </Field>
            <Field
              id="skill-agent"
              className="sm:col-span-2"
              label="Private to agent"
              description="A roster slug. Empty means every agent retrieves it."
            >
              <input
                value={draft.agent}
                onChange={(e) => set("agent", e.target.value)}
                placeholder="roster slug — empty = shared with every agent"
                className={INPUT_CLASS}
              />
            </Field>
          </div>
        </DialogBody>

        <DialogFooter>
          <span className="mr-auto text-xs text-ink-muted">
            {valid ? (editing ? "Saves as a new version." : "Lands as draft or shadow.") : "A name and a body are required."}
          </span>
          <Button
            variant="primary"
            size="sm"
            disabled={!valid || submitting}
            onClick={() => void create()}
            title={editing ? "Save as new version" : "Create skill"}
          >
            {submitting ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : editing ? (
              <Pencil className="size-3.5" />
            ) : (
              <Plus className="size-3.5" />
            )}
            {editing ? "Save as new version" : "Create skill"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
