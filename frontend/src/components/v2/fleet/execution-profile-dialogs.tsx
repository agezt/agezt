// The two forms behind Execution Profiles: which places a run may use, and how each is set up.
// A value that comes from the environment is shown but cannot be changed here.
import * as React from "react";
import { ChevronDown } from "lucide-react";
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
import { Input } from "@/components/ui/v2/input";
import { count } from "@/components/v2/fleet/words";
import { Label, Switch } from "@/components/ui/v2/controls";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/v2/controls";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import {
  EXECUTION_BACKEND_SECTIONS,
  executionProfileBackendBadges,
  executionProfileBackendWrites,
  executionProfilePolicyLocked,
  executionProfilePolicyWrites,
  executionProfileSelectableSentence,
  type ExecutionBackendField,
  type ExecutionBackendSection,
  type ExecutionProfileBackendValues,
  type ExecutionProfilePolicyValues,
} from "@/lib/executionprofiles";

/** Radix `Select` has no empty value, and empty is how the daemon spells its default. */
const BLANK = "__default__";

/** Said on a value that the environment sets. */
function Fixed({ on }: { on: boolean }) {
  return on ? <Badge>Set outside</Badge> : null;
}

/** One text control, wired to the field contract. */
function TextField({
  id,
  field,
  value,
  pinned,
  onChange,
}: {
  id: string;
  field: ExecutionBackendField;
  value: string;
  pinned: boolean;
  onChange: (next: string) => void;
}) {
  return (
    <Field
      id={id}
      label={
        <span className="flex items-center gap-field-gap">
          {field.label}
          <Fixed on={pinned} />
        </span>
      }
    >
      <Input
        value={value}
        disabled={pinned}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

/** One switch, wired to its label. */
function ToggleField({
  id,
  field,
  value,
  pinned,
  onChange,
}: {
  id: string;
  field: ExecutionBackendField;
  value: boolean;
  pinned: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex min-h-control items-center gap-field-gap">
      <Switch id={id} checked={value} disabled={pinned} onCheckedChange={onChange} />
      <Label htmlFor={id} className="flex items-center gap-field-gap">
        {field.label}
        <Fixed on={pinned} />
      </Label>
    </div>
  );
}

/** One choice, with the daemon's blank default named for what it means. */
function ChoiceField({
  id,
  field,
  value,
  pinned,
  onChange,
}: {
  id: string;
  field: ExecutionBackendField;
  value: string;
  pinned: boolean;
  onChange: (next: string) => void;
}) {
  const choices = field.choices ?? [""];
  // A value the daemon holds that this list does not offer must still be
  // visible: a select that silently shows the default for a value it does not
  // know is a select that hides the daemon's state.
  const all = choices.includes(value) ? choices : [...choices, value];
  return (
    <div className="grid gap-field-gap">
      <Label htmlFor={id} className="flex items-center gap-field-gap">
        {field.label}
        <Fixed on={pinned} />
      </Label>
      <Select
        value={value === "" ? BLANK : value}
        disabled={pinned}
        onValueChange={(next) => onChange(next === BLANK ? "" : next)}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {all.map((choice) => (
            <SelectItem key={choice || BLANK} value={choice === "" ? BLANK : choice}>
              {choice === "" ? (field.blankLabel ?? "default") : choice}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function ExecutionPolicyDialog({
  open,
  onOpenChange,
  policy,
  draft,
  onDraft,
  saving,
  onSave,
  selectable,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policy: ExecutionProfilePolicyValues;
  draft: { allow: string; deny: string };
  onDraft: (next: { allow: string; deny: string }) => void;
  saving: boolean;
  onSave: () => void;
  selectable: string[];
}) {
  const writes = executionProfilePolicyWrites(policy, draft);
  const locked = executionProfilePolicyLocked(policy);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Run policy</DialogTitle>
            <DialogDescription>{executionProfileSelectableSentence(selectable)}</DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <p className="text-sm text-ink-muted">
            Write profile IDs with commas between. An empty list changes nothing: the system decides where a run goes.
          </p>
          <div className="grid gap-block sm:grid-cols-2">
            <Field
              id="exec-policy-allow"
              label={
                <span className="flex items-center gap-field-gap">
                  Allow
                  <Fixed on={policy.allowPinned} />
                </span>
              }
            >
              <Input
                value={draft.allow}
                disabled={policy.allowPinned}
                placeholder="local, warden, docker, ssh, k8s, modal, daytona"
                onChange={(e) => onDraft({ ...draft, allow: e.target.value })}
              />
            </Field>
            <Field
              id="exec-policy-deny"
              label={
                <span className="flex items-center gap-field-gap">
                  Deny
                  <Fixed on={policy.denyPinned} />
                </span>
              }
            >
              <Input
                value={draft.deny}
                disabled={policy.denyPinned}
                placeholder="local, warden, docker, ssh, k8s, modal, daytona"
                onChange={(e) => onDraft({ ...draft, deny: e.target.value })}
              />
            </Field>
          </div>
        </DialogBody>

        <DialogFooter>
          <span className="mr-auto text-xs text-ink-muted">
            {writes.length === 0
              ? locked
                ? "Both are set outside this console."
                : "Nothing to save."
              : `${count(writes.length, "change")} to save`}
          </span>
          <Button
            variant="primary"
            disabled={writes.length === 0 || saving}
            onClick={onSave}
            aria-label="Save run policy"
            title="Save execution profile policy"
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** On, or on without the one value it cannot work without. Off says nothing. */
function SectionState({ section, draft }: { section: ExecutionBackendSection; draft: ExecutionProfileBackendValues }) {
  if (!section.opensWith || !(draft as unknown as Record<string, unknown>)[section.opensWith]) return null;
  const usable = executionProfileBackendBadges(draft).find((b) => b.id === section.id)?.tone !== "muted";
  return usable ? <Badge tone="good">On</Badge> : <Badge tone="warn">Not finished</Badge>;
}

/** Every value of every backend. The parts that are on start open. */
export function ExecutionBackendDialog({
  open,
  onOpenChange,
  backend,
  draft,
  onDraft,
  saving,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backend: ExecutionProfileBackendValues;
  draft: ExecutionProfileBackendValues;
  onDraft: (next: ExecutionProfileBackendValues) => void;
  saving: boolean;
  onSave: () => void;
}) {
  // `null` means "the operator has not touched a fold yet", which is what lets
  // the folds follow the draft's enabled flags instead of freezing at mount.
  const [touched, setTouched] = React.useState<string[] | null>(null);
  const followed = EXECUTION_BACKEND_SECTIONS.filter(
    (s) => s.opensWith && Boolean((draft as unknown as Record<string, unknown>)[s.opensWith]),
  ).map((s) => s.id);
  const openIds = touched ?? followed;

  const writes = executionProfileBackendWrites(backend, draft);

  function setField(f: ExecutionBackendField, next: unknown) {
    onDraft({ ...draft, [f.field]: next } as ExecutionProfileBackendValues);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Set up execution profiles</DialogTitle>
            <DialogDescription>
              What you save is used from the next run on.
            </DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <Accordion type="multiple" value={openIds} onValueChange={setTouched}>
            {EXECUTION_BACKEND_SECTIONS.map((section) => (
              <AccordionItem key={section.id} value={section.id}>
                <AccordionTrigger>
                  <span className="flex items-center gap-row-gap">
                    {section.title}
                    <SectionState section={section} draft={draft} />
                  </span>
                  <ChevronDown className="size-4 shrink-0 text-ink-muted" aria-hidden />
                </AccordionTrigger>
                <AccordionContent>
                  {section.id === "docker" && <p className="pb-field-gap">Changes here are used after agezt restarts.</p>}
                  <div className="grid gap-block sm:grid-cols-2">
                    {section.fields.map((f) => {
                      const id = `exec-${section.id}-${f.field}`;
                      const pinned = !!backend.pinned[f.env];
                      const raw = (draft as unknown as Record<string, unknown>)[f.field];
                      if (f.control === "toggle") {
                        return (
                          <ToggleField
                            key={f.env}
                            id={id}
                            field={f}
                            value={Boolean(raw)}
                            pinned={pinned}
                            onChange={(next) => setField(f, next)}
                          />
                        );
                      }
                      if (f.control === "select") {
                        return (
                          <ChoiceField
                            key={f.env}
                            id={id}
                            field={f}
                            value={String(raw ?? "")}
                            pinned={pinned}
                            onChange={(next) => setField(f, next)}
                          />
                        );
                      }
                      return (
                        <TextField
                          key={f.env}
                          id={id}
                          field={f}
                          value={String(raw ?? "")}
                          pinned={pinned}
                          onChange={(next) => setField(f, next)}
                        />
                      );
                    })}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </DialogBody>

        <DialogFooter>
          <span className="mr-auto text-xs text-ink-muted">
            {writes.length === 0
              ? "Nothing to save."
              : `${count(writes.length, "change")} to save`}
          </span>
          <Button
            variant="primary"
            disabled={writes.length === 0 || saving}
            onClick={onSave}
            aria-label="Save backend config"
            title="Save execution profile backend config"
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
