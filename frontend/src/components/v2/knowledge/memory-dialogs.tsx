// The two forms that write a note: teach a new one, change an old one.
//
// A stored note never changes. Changing it writes a new one and marks the old one as
// replaced, so the old text stays in the history.
import * as React from "react";
import { postJSON } from "@/app/api";
import { cn, fmtDateTime } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import {
  MEMORY_TEACH_TITLE,
  MEM_TYPE_META,
  memoryRecordScope,
  memoryReviseTitle,
  memorySupersedePayload,
  memoryTeachPayload,
  type MemRecord,
} from "@/lib/memory";
import { whoName, type AgentNames } from "./who";
import { capital } from "./words";

const NO_NAMES: AgentNames = new Map();

function TypePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="grid gap-field-gap">
      <span className="text-xs font-medium text-ink-primary">Kind of note</span>
      <div className="flex flex-wrap items-center gap-field-gap" role="group" aria-label="Kind of note">
        {MEM_TYPE_META.map((m) => {
          const on = value === m.type;
          return (
            <button
              key={m.type}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(m.type)}
              className={cn(
                "inline-flex h-8 items-center rounded-full px-inline text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring",
                on ? "bg-ink-primary font-medium text-ink-inverted" : "bg-surface-inset text-ink-secondary hover:text-ink-primary",
              )}
            >
              {capital(m.label)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The fields both forms share, and the one button that saves them. */
function NoteForm({
  start,
  submit,
  placeholder,
  onSave,
  onError,
  children,
}: {
  start: { content: string; subject: string; type: string };
  submit: string;
  placeholder?: string;
  onSave: (content: string, subject: string, type: string) => Promise<void>;
  onError: (msg: string) => void;
  children?: React.ReactNode;
}) {
  const [content, setContent] = React.useState(start.content);
  const [subject, setSubject] = React.useState(start.subject);
  const [type, setType] = React.useState(start.type);
  const [saving, setSaving] = React.useState(false);
  const valid = content.trim() !== "";
  const id = React.useId();

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      await onSave(content, subject, type);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <DialogBody className="flex flex-col gap-block">
        <Field id={`${id}-text`} label="Note" required>
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={placeholder}
            className="w-full resize-y rounded-control border border-line-control bg-surface-raised px-inline py-row-gap text-base text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
        </Field>
        <Field id={`${id}-subject`} label="What it is about" description="Optional. A few words, such as “report format”.">
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <TypePicker value={type} onChange={setType} />
        {children}
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" onClick={() => void save()} disabled={!valid || saving}>
          {saving ? "Saving…" : submit}
        </Button>
      </DialogFooter>
    </>
  );
}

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
          <div className="min-w-0 flex-1">
            <DialogTitle>{MEMORY_TEACH_TITLE}</DialogTitle>
            <DialogDescription>Every agent can use it from its next piece of work on.</DialogDescription>
          </div>
        </DialogHeader>
        <NoteForm
          start={{ content: "", subject: "", type: "FACT" }}
          submit="Remember it"
          placeholder="I want weekly reports as three short paragraphs."
          onSave={async (content, subject, type) => {
            await postJSON("/api/memory/add", memoryTeachPayload(content, subject, type));
            onAdded(subject.trim());
          }}
          onError={onError}
        />
      </DialogContent>
    </Dialog>
  );
}

export function ReviseFactDialog({
  record,
  names = NO_NAMES,
  onOpenChange,
  onRevised,
  onError,
}: {
  record: MemRecord | null;
  names?: AgentNames;
  onOpenChange: (open: boolean) => void;
  onRevised: () => void;
  onError: (msg: string) => void;
}) {
  return (
    <Dialog open={record !== null} onOpenChange={onOpenChange}>
      {record ? (
        <DialogContent size="md">
          <DialogHeader>
            <div className="min-w-0 flex-1 pr-gutter">
              <DialogTitle className="break-words">{memoryReviseTitle(record)}</DialogTitle>
              <DialogDescription>Your text takes its place. The old one stays in the history.</DialogDescription>
            </div>
          </DialogHeader>
          <NoteForm
            key={record.id ?? "memory"}
            start={{
              content: record.content ?? "",
              subject: record.subject ?? "",
              type: (record.type || "FACT").toUpperCase(),
            }}
            submit="Save"
            onSave={async (content, subject, type) => {
              if (!record.id) return;
              await postJSON("/api/memory/supersede", memorySupersedePayload(record, content, subject, type));
              onRevised();
            }}
            onError={onError}
          >
            <Disclosure summary="Details">
              <Details record={record} names={names} />
            </Disclosure>
          </NoteForm>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function Details({ record: r, names }: { record: MemRecord; names: AgentNames }) {
  const rows: [string, string | undefined][] = [
    ["Written by", whoName(r.added_by, names)],
    ["Written", fmtDateTime(r.created_ms)],
    ["Last changed by", r.updated_by && r.updated_by !== r.added_by ? whoName(r.updated_by, names) : undefined],
    ["Last used or confirmed", fmtDateTime(r.last_seen_ms)],
    ["How sure", r.confidence == null ? undefined : `${Math.round(r.confidence * 100)}%`],
    ["Used by", memoryRecordScope(r) ? `only ${whoName(memoryRecordScope(r), names)}` : "every agent"],
    ...Object.entries(r.tags ?? {})
      .filter(([k]) => k !== "scope")
      .map(([k, v]): [string, string] => [capital(k), String(v)]),
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-block gap-y-1 px-field-gap pb-field-gap text-sm">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-ink-muted">{k}</dt>
            <dd className="min-w-0 break-words text-ink-primary">{v}</dd>
          </React.Fragment>
        ))}
      {r.id && (
        <>
          <dt className="text-ink-muted">Note ID</dt>
          <dd className="min-w-0 break-all font-mono text-xs text-ink-primary">{r.id}</dd>
        </>
      )}
    </dl>
  );
}
