// Write a skill, or write a new version of one. It lands as a draft, or goes straight to
// testing when it is well formed; it is never used before it was approved.
import * as React from "react";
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
import { Button } from "@/components/ui/v2/button";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import {
  skillDraftFrom,
  skillEmptyDraft,
  skillImportPayload,
  skillImportValid,
  type Skill,
  type SkillDraft,
} from "@/lib/skills";

const TEXTAREA_CLASS =
  "min-h-[8rem] w-full resize-y rounded-control border border-line-control bg-surface-raised p-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

/** The same name with changed steps makes a new version; the same steps change nothing. */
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

  // Never keep the text of the skill that was open before.
  React.useEffect(() => {
    if (open) setDraft(initial ? skillDraftFrom(initial) : skillEmptyDraft());
  }, [open, initial]);

  const valid = skillImportValid(draft);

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
          <div className="min-w-0 flex-1">
            <DialogTitle>{editing ? `Revise ${initial?.name || "skill"}` : "New skill"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "This becomes a new version. The one in use stays until you approve it."
                : "It is tested first. Agents use it once you approve it."}
            </DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <div className="grid gap-field-gap sm:grid-cols-2">
            <Field id="skill-name" label="Skill name" required description="What the agents call it.">
              <Input
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="deploy-release"
              />
            </Field>
            <Field id="skill-description" label="Description" description="One line, so an agent can find it.">
              <Input
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Ship a tagged build"
              />
            </Field>
          </div>

          <Field
            id="skill-body"
            label="Steps"
            required
            description="What the agent does, step by step."
          >
            <textarea
              value={draft.body}
              onChange={(e) => set("body", e.target.value)}
              className={TEXTAREA_CLASS}
            />
          </Field>

          <div className="grid gap-field-gap sm:grid-cols-2">
            <Field
              id="skill-triggers"
              label="Used for"
              description="Words that call for it, with commas between."
            >
              <Input
                value={draft.triggers}
                onChange={(e) => set("triggers", e.target.value)}
                placeholder="deploy, ship, release"
              />
            </Field>
            <Field id="skill-tools" label="Tools it needs" description="Tool names, with commas between.">
              <Input
                value={draft.tools}
                onChange={(e) => set("tools", e.target.value)}
                placeholder="shell, file"
              />
            </Field>
            <Field
              id="skill-agent"
              className="sm:col-span-2"
              label="Only for one agent"
              description="The short name of an agent. Leave it empty for every agent."
            >
              <Input
                value={draft.agent}
                onChange={(e) => set("agent", e.target.value)}
                placeholder="release-bot"
              />
            </Field>
          </div>
        </DialogBody>

        <DialogFooter>
          <span className="mr-auto text-xs text-ink-muted">
            {!valid && "It needs a name and its steps."}
          </span>
          <Button
            variant="primary"
            disabled={!valid || submitting}
            onClick={() => void create()}
          >
            {editing ? "Save as new version" : "Create skill"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
