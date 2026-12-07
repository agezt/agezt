// The two execution-profile dialogs — ONE implementation, both shells.
//
// WHY THIS EXISTS
//
// The legacy page drew its run policy and its backend configuration inline:
// seven folds, thirty-seven fields, a native `<select>` per choice and a
// checkbox standing in for a switch. It carried no ledger debt — there was no
// hand-rolled `role="dialog"` to pay off — but it carried the same shape of
// risk the marketplace's dialogs did: a form this long, written once per
// surface, is a form whose two copies drift the first time either is fixed.
//
// So both forms are dialogs, written once on the V2 Radix skin, and BOTH shells
// open them: the V2 row (`components/v2/fleet/execution-profiles.tsx`) and the
// legacy page (`features/execution-profiles/components/page.tsx`), which the
// console still serves while the V2 flag is off.
//
// Every sentence, tone, threshold and write decision these dialogs draw with
// comes from `lib/executionprofiles.ts`; this file is presentation only. The
// backend form is not even described here — `EXECUTION_BACKEND_SECTIONS` is
// the one list of thirty-seven fields, and the parser, the payload, the zero
// value and this form are all derived from it.
import * as React from "react";
import { RefreshCw, Save, Shield, Wrench } from "lucide-react";
import type { Tone } from "@/lib/tone";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Field } from "@/components/ui/v2/field";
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
  backendFieldCount,
  executionProfileBackendBadges,
  executionProfileBackendWrites,
  executionProfilePolicyLocked,
  executionProfilePolicyWrites,
  executionProfileSelectableSentence,
  type ExecutionBackendField,
  type ExecutionProfileBackendValues,
  type ExecutionProfilePolicyValues,
} from "@/lib/executionprofiles";

/** The V2 badge speaks its own vocabulary; a tone is a meaning, not a class. */
const BADGE_TONE: Record<Tone, BadgeTone> = {
  muted: "neutral",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

/**
 * Radix Select reserves the empty string, and the daemon's default for these
 * three envs IS the empty string. So the blank choice travels under a sentinel
 * and is mapped back at the edge — the alternative is a select that cannot
 * express the state it exists to express.
 */
const BLANK = "__default__";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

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
          {pinned && <Badge tone="neutral">external</Badge>}
        </span>
      }
    >
      <input
        value={value}
        disabled={pinned}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT_CLASS}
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
        {pinned && <Badge tone="neutral">external</Badge>}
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
        {pinned && <Badge tone="neutral">external</Badge>}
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

/**
 * The run policy: which profiles a run MAY use, and which it may not.
 *
 * A side the environment pinned is drawn disabled and says `external` — the
 * daemon is not asking this console's opinion, and a control that looks
 * editable and is not is a control that wastes the operator's time.
 */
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
          <Shield className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <DialogTitle>Run policy</DialogTitle>
            <DialogDescription>{executionProfileSelectableSentence(selectable)}</DialogDescription>
          </div>
          <Badge tone={locked ? "neutral" : "accent"}>{locked ? "external" : "live"}</Badge>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <p className="rounded-control border border-line-default bg-surface-sunken p-inline text-xs leading-relaxed text-ink-muted">
            Both lists are comma-separated profile ids. An empty list allows (or denies) nothing on its
            own — the daemon&apos;s own routing decides what a run may use.
          </p>
          <div className="grid gap-field-gap sm:grid-cols-2">
            <Field
              id="exec-policy-allow"
              label={
                <span className="flex items-center gap-field-gap">
                  Allow
                  {policy.allowPinned && <Badge tone="neutral">external</Badge>}
                </span>
              }
            >
              <input
                value={draft.allow}
                disabled={policy.allowPinned}
                placeholder="local, warden, docker, ssh, k8s, modal, daytona"
                onChange={(e) => onDraft({ ...draft, allow: e.target.value })}
                className={INPUT_CLASS}
              />
            </Field>
            <Field
              id="exec-policy-deny"
              label={
                <span className="flex items-center gap-field-gap">
                  Deny
                  {policy.denyPinned && <Badge tone="neutral">external</Badge>}
                </span>
              }
            >
              <input
                value={draft.deny}
                disabled={policy.denyPinned}
                placeholder="local, warden, docker, ssh, k8s, modal, daytona"
                onChange={(e) => onDraft({ ...draft, deny: e.target.value })}
                className={INPUT_CLASS}
              />
            </Field>
          </div>
        </DialogBody>

        <DialogFooter>
          <span className="mr-auto text-xs text-ink-muted">
            {writes.length === 0
              ? locked
                ? "Both sides are pinned by the environment."
                : "Nothing to save."
              : `${writes.length} value${writes.length === 1 ? "" : "s"} to save`}
          </span>
          <Button
            variant="primary"
            size="sm"
            disabled={writes.length === 0 || saving}
            onClick={onSave}
            aria-label="Save run policy"
            title="Save execution profile policy"
          >
            {saving ? <RefreshCw className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The backend configuration: thirty-seven values across seven folds.
 *
 * The folds follow the daemon's own enabled flags until the operator toggles
 * one — an enabled backend opens when its values arrive, and a disabled one
 * stays a single line — and a value the environment pinned is drawn disabled
 * rather than hidden, so the operator can see what the daemon holds.
 */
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
  const badges = executionProfileBackendBadges(draft);
  const fieldCount = backendFieldCount();

  function setField(f: ExecutionBackendField, next: unknown) {
    onDraft({ ...draft, [f.field]: next } as ExecutionProfileBackendValues);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <Wrench className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <DialogTitle>Backend configuration</DialogTitle>
            <DialogDescription>
              {fieldCount} configuration values — saved ones apply on the next run.
            </DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <div className="flex flex-wrap items-center gap-row-gap">
            {badges.map((b) => (
              <Badge key={b.id} tone={BADGE_TONE[b.tone]} title={b.title}>
                {b.label}
              </Badge>
            ))}
          </div>

          <Accordion type="multiple" value={openIds} onValueChange={setTouched}>
            {EXECUTION_BACKEND_SECTIONS.map((section) => (
              <AccordionItem key={section.id} value={section.id}>
                <AccordionTrigger>{section.title}</AccordionTrigger>
                <AccordionContent>
                  <div className="grid gap-field-gap sm:grid-cols-2">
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
              : `${writes.length} value${writes.length === 1 ? "" : "s"} to save`}
          </span>
          <Button
            variant="primary"
            size="sm"
            disabled={writes.length === 0 || saving}
            onClick={onSave}
            aria-label="Save backend config"
            title="Save execution profile backend config"
          >
            {saving ? <RefreshCw className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
