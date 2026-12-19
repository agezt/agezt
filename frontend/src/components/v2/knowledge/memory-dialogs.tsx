// The Memory write forms — ONE implementation, both shells (V2-3f-5).
//
// WHY THIS EXISTS
//
// Memory is the one Knowledge surface that writes: teach the agent a fact and
// revise (supersede) an existing one sat inside a hand-rolled `role="dialog"`
// (`MemoryModal`) on the legacy page — its own Escape listener, its own
// overlay and close button, and a legacy `Disclosure` block (`MemoryFormBlock`)
// that repeated the same title/meta/badge header for every field group. That
// modal was the one debt `src/ds.v2.test.ts` still carried for
// `features/memory/components/page.tsx`.
//
// So the two forms are Radix Dialogs on the V2 skin, written ONCE, and BOTH
// shells open them: the V2 row (`components/v2/knowledge/memory.tsx`) and the
// legacy page (`features/memory/components/page.tsx`), which the console still
// serves while the V2 flag is off. The legacy modal, its disclosure blocks and
// its type picker are gone; the ledger entry left with them.
//
// THE FOLDS ARE GONE, ON PURPOSE (the same call as world-dialogs): a dialog is
// already the thing the operator opened, so each form is a flat stack of two
// labelled fields and the type picker.
//
// The rules — the payload builders, the headings, the type vocabulary, the
// confirm/toast sentences — come from `lib/memory.ts`; this file is
// presentation and the two posts.
import * as React from "react";
import { Brain, Pencil, Plus, RefreshCw, Save } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field } from "@/components/ui/v2/field";
import {
  MEMORY_TEACH_TITLE,
  MEM_TYPE_META,
  memoryReviseHeading,
  memoryReviseTitle,
  memorySupersedePayload,
  memoryTeachPayload,
  type MemRecord,
} from "@/lib/memory";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

const TEXTAREA_CLASS =
  "min-h-20 w-full resize-y rounded-control border border-line-control bg-surface-inset px-inline py-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

/**
 * The record-type picker: three pressed-buttons, one of which is on.
 *
 * It is a toggle group by semantics (`aria-pressed` on each button inside one
 * named group), not a radio group: the control says "these are the three types
 * you can pick", and the test — like the legacy picker — reads `aria-pressed`
 * off the chosen button.
 */
function MemoryTypePicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-field-gap" role="group" aria-label={label}>
      {MEM_TYPE_META.map((m) => {
        const Icon = m.icon;
        const on = value === m.type;
        return (
          <button
            key={m.type}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(m.type)}
            className={cn(
              "inline-flex h-7 items-center gap-field-gap rounded-control border px-row-gap text-xs font-medium transition-colors",
              "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
              on
                ? "border-accent bg-accent/10 text-accent"
                : "border-line-default text-ink-muted hover:border-line-control hover:text-ink-primary",
            )}
          >
            <Icon className="size-3.5" />
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

// TeachFactForm lets the owner teach the agent a durable fact or preference from
// the UI (M718) — the write side of the knowledge browser. It posts to memory_add
// (tagged source=operator) so the fact is recalled into future runs like any other.
export function TeachFactForm({
  onAdded,
  onError,
}: {
  onAdded: (subject: string) => void;
  onError: (msg: string) => void;
}) {
  const [subject, setSubject] = React.useState("");
  const [content, setContent] = React.useState("");
  const [type, setType] = React.useState("FACT");
  const [submitting, setSubmitting] = React.useState(false);

  const valid = content.trim() !== "";

  async function add() {
    if (!valid) return;
    setSubmitting(true);
    try {
      await postJSON("/api/memory/add", memoryTeachPayload(content, subject, type));
      onAdded(subject.trim());
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-block">
      <div className="flex flex-wrap items-center justify-between gap-row-gap">
        <div className="flex min-w-0 items-center gap-field-gap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-accent/30 bg-accent/10 text-accent">
            <Brain className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink-primary">
              {subject.trim() || "New memory"}
            </div>
            <div className="text-[11px] text-ink-muted">{type.toLowerCase()} record</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-field-gap">
          <Badge tone={valid ? "good" : "warn"}>{valid ? "content ready" : "needs content"}</Badge>
          <Badge tone={type === "PREFERENCE" ? "accent" : "neutral"}>{type.toLowerCase()}</Badge>
        </div>
      </div>

      <Field id="memory-teach-content" label="Memory content" required>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="The fact to remember"
          className={TEXTAREA_CLASS}
        />
      </Field>

      <Field id="memory-teach-subject" label="Memory subject">
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (optional, e.g. Owner's timezone)"
          className={INPUT_CLASS}
        />
      </Field>

      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Memory type</span>
        <MemoryTypePicker value={type} onChange={setType} label="Memory type" />
      </div>

      <div className="flex items-center justify-end">
        <Button variant="primary" size="sm" onClick={() => void add()} disabled={!valid || submitting}>
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Remember it
        </Button>
      </div>
    </div>
  );
}

// ReviseFactForm revises a stored fact (M731). Memory is content-addressed and
// immutable, so "editing" means SUPERSEDING: a new record is written and the old
// one's superseded_by points to it (history retained; recall uses the new one). The
// form prefills the current subject/type/content; Save posts memory_supersede with
// the old id. Revising to identical content is a backend no-op.
export function ReviseFactForm({
  record,
  onRevised,
  onError,
}: {
  record: MemRecord;
  onRevised: () => void;
  onError: (msg: string) => void;
}) {
  const [subject, setSubject] = React.useState(record.subject ?? "");
  const [content, setContent] = React.useState(record.content ?? "");
  const [type, setType] = React.useState((record.type || "FACT").toUpperCase());
  const [submitting, setSubmitting] = React.useState(false);

  const valid = content.trim() !== "";

  async function save() {
    if (!valid || !record.id) return;
    setSubmitting(true);
    try {
      await postJSON("/api/memory/supersede", memorySupersedePayload(record, content, subject, type));
      onRevised();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-block">
      <div className="flex flex-wrap items-center justify-between gap-row-gap">
        <div className="flex min-w-0 items-center gap-field-gap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-accent/30 bg-accent/10 text-accent">
            <Pencil className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink-primary">
              {memoryReviseHeading({ id: record.id, subject })}
            </div>
            <div className="text-[11px] text-ink-muted">supersedes current record</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-field-gap">
          <Badge tone={valid ? "good" : "warn"}>{valid ? "revision ready" : "needs content"}</Badge>
          {record.confidence != null ? (
            <Badge tone="accent">{Math.round(record.confidence * 100)}%</Badge>
          ) : null}
        </div>
      </div>

      <Field id="memory-revise-content" label="Revise memory content" required>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className={TEXTAREA_CLASS}
        />
      </Field>

      <Field id="memory-revise-subject" label="Revise memory subject">
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (optional)"
          className={INPUT_CLASS}
        />
      </Field>

      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Revise memory type</span>
        <MemoryTypePicker value={type} onChange={setType} label="Revise memory type" />
      </div>

      <p className="text-xs text-ink-muted">
        A revision writes a replacement record and keeps the previous version for audit.
      </p>

      <div className="flex items-center justify-end">
        <Button variant="primary" size="sm" onClick={() => void save()} disabled={!valid || submitting}>
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save revision
        </Button>
      </div>
    </div>
  );
}

/** Teach the agent a durable fact or preference — the shared dialog. */
export function TeachFactDialog({
  open,
  onOpenChange,
  onAdded,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (subject: string) => void;
  onError: (msg: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
            <Brain className="size-4 text-ink-muted" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{MEMORY_TEACH_TITLE}</DialogTitle>
            <DialogDescription>
              Memory is content-addressed — teaching the same fact twice dedupes.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <TeachFactForm onAdded={onAdded} onError={onError} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Revise a stored memory by superseding it — the shared dialog. */
export function ReviseFactDialog({
  record,
  onOpenChange,
  onRevised,
  onError,
}: {
  record: MemRecord | null;
  onOpenChange: (open: boolean) => void;
  onRevised: () => void;
  onError: (msg: string) => void;
}) {
  return (
    <Dialog open={record !== null} onOpenChange={onOpenChange}>
      {record ? (
        <DialogContent size="md">
          <DialogHeader>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
              <Pencil className="size-4 text-ink-muted" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle>{memoryReviseTitle(record)}</DialogTitle>
              <DialogDescription>A revision writes a replacement record and keeps the previous version for audit.</DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody>
            <ReviseFactForm
              key={record.id ?? "memory"}
              record={record}
              onRevised={onRevised}
              onError={onError}
            />
          </DialogBody>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
