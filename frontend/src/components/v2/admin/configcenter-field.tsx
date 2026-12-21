// The Config Center field row — ONE implementation, both shells (V2-3h).
//
// WHY THIS EXISTS
//
// A setting row is the unit of the Config Center: the label, its apply-mode
// badge, the env name, the current state, the managed/external chip, the Edit
// button that opens the field's form, and the Clear button for a stored
// secret. In the legacy page all of that — plus the hand-rolled `ConfigModal`,
// the field input and the option group — lived inline in a 1,007-line file.
// The V2 Config Center needs the same row, and a second copy would be a second
// place where a setting is derived, posted and cleared.
//
// So the row is written ONCE here on the V2 primitives, and BOTH shells render
// it: the V2 surface (`components/v2/admin/configcenter.tsx`), the shared quick
// card (`-dialogs.tsx`) and the legacy page (`components/configcenter/page.tsx`)
// — which is also how the legacy page's hand-rolled `role="dialog"` modal is
// gone and its `ds.v2` ledger line is paid.
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// Every sentence, derivation, payload and toast comes from
// `lib/configcenter.ts`; this file is presentation plus the one request both
// shells make (`/api/config/set`).
import * as React from "react";
import { Check, Lock, RefreshCw, RotateCw, Save, SlidersHorizontal, Trash2, Zap } from "lucide-react";
import { cn } from "@/app/utils";
import { postJSON } from "@/app/api";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import {
  configClearedToast,
  configFieldDirty,
  configFieldLocked,
  configFieldManaged,
  configFieldOriginal,
  configFieldShortEnv,
  configFieldStatusText,
  configSaveBody,
  configSaveToast,
  type Field,
  type SetResult,
  type ValueEntry,
} from "@/lib/configcenter";

export type ConfigToastFn = (text: string, kind?: "success" | "error" | "info") => void;

export interface FieldRowProps {
  field: Field;
  entry?: ValueEntry;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
}

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline font-mono text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

/**
 * One setting row. The form itself opens in a Radix dialog; the row keeps the
 * status, the badges and the Edit / Clear controls.
 */
export function FieldRow({ field, entry, onSaved, toast }: FieldRowProps) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const pinned = !!entry?.env_pinned;
  const managed = configFieldManaged(field, entry);
  const locked = configFieldLocked(field);
  const isSet = !!entry?.set;
  const statusText = configFieldStatusText(field, entry);

  async function clear() {
    setBusy(true);
    try {
      await postJSON("/api/config/set", configSaveBody(field.env, ""));
      await onSaved();
      const t = configClearedToast(field.label);
      toast(t.text, t.kind);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-field-gap">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken text-ink-muted">
        {field.secret ? (
          <Lock className="size-3.5" />
        ) : field.apply === "live" ? (
          <Zap className="size-3.5" />
        ) : (
          <RotateCw className="size-3.5" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-field-gap">
          <span className="truncate text-xs font-medium text-ink-primary" title={field.env}>
            {field.label}
          </span>
          <Badge tone={field.apply === "live" ? "accent" : "neutral"}>
            {field.apply === "live" ? "live" : "restart"}
          </Badge>
          {locked && !managed && <Badge tone="warn">locked</Badge>}
          {managed && <Badge tone="neutral">{pinned ? "external" : "read-only"}</Badge>}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-row-gap text-[11px] text-ink-muted">
          <code className="truncate">{configFieldShortEnv(field.env)}</code>
          <span className={cn("truncate", isSet && !managed && "text-status-good")}>{statusText}</span>
        </div>
      </div>
      {managed ? (
        <ManagedValue field={field} entry={entry} chip={pinned ? "external" : "read-only"} />
      ) : (
        <>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setOpen(true)}
            disabled={busy}
            aria-label={`Edit ${field.label}`}
          >
            <SlidersHorizontal className="size-3.5" /> Edit
          </Button>
          {!locked && field.secret && isSet && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void clear()}
              title="Clear (remove from vault)"
              aria-label={`Clear ${field.label}`}
            >
              <Trash2 className="size-3.5 text-status-bad" />
            </Button>
          )}
        </>
      )}
      {open && (
        <FieldEditDialog
          field={field}
          entry={entry}
          onSaved={onSaved}
          toast={toast}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

/** The field's edit form — a Radix dialog, written once for both shells. */
function FieldEditDialog({
  field,
  entry,
  onSaved,
  toast,
  onClose,
}: {
  field: Field;
  entry?: ValueEntry;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
  onClose: () => void;
}) {
  const isSet = !!entry?.set;
  const original = configFieldOriginal(field, entry);
  const [draft, setDraft] = React.useState(original);
  const [busy, setBusy] = React.useState(false);
  const dirty = configFieldDirty(field, draft, entry);

  // Re-sync the draft when the upstream value changes (after a save/refresh),
  // but only for non-secret fields (secrets always start blank).
  React.useEffect(() => {
    if (!field.secret) setDraft(entry?.value ?? "");
  }, [entry?.value, field.secret]);

  async function save(value: string): Promise<boolean> {
    setBusy(true);
    try {
      const r = (await postJSON("/api/config/set", configSaveBody(field.env, value))) as SetResult;
      await onSaved();
      const t = configSaveToast(field.label, r);
      toast(t.text, t.kind);
      if (field.secret) setDraft("");
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!dirty) return;
    if (await save(draft)) onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{field.label}</DialogTitle>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-block">
            <div className="rounded-control border border-line-subtle bg-surface-sunken p-row-gap text-xs text-ink-muted">
              <div className="font-mono text-ink-primary">{field.env}</div>
              {field.help && <div className="mt-1 leading-relaxed">{field.help}</div>}
              {field.secret && isSet && (
                <div className="mt-2 inline-flex items-center gap-field-gap text-status-good">
                  <Check className="size-3" /> set — type a new value to replace
                </div>
              )}
            </div>
            <FieldInput
              field={field}
              value={draft}
              setValue={setDraft}
              isSet={isSet}
              disabled={busy}
              onEnter={() => void submit()}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={dirty ? "primary" : "ghost"}
            size="sm"
            disabled={!dirty || busy}
            onClick={() => void submit()}
            title="Save"
          >
            {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ManagedValue renders a non-editable field read-only — either externally pinned
// (the real process environment owns it) or schema read-only (system-managed, chip
// "read-only"). Secrets show presence text instead of the value.
function ManagedValue({ field, entry, chip }: { field: Field; entry?: ValueEntry; chip: string }) {
  return (
    <div className="hidden h-8 max-w-52 items-center gap-field-gap rounded-control border border-dashed border-line-default bg-surface-sunken px-inline text-xs text-ink-muted md:flex">
      <Lock className="size-3 shrink-0" />
      {field.secret ? (
        <span>{entry?.set ? "set (managed)" : "not set"}</span>
      ) : (
        <span className="truncate font-mono" title={entry?.value}>
          {entry?.value || "—"}
        </span>
      )}
      <span className="ml-auto rounded bg-surface-inset px-1 text-[9px] uppercase">{chip}</span>
    </div>
  );
}

function FieldInput({
  field,
  value,
  setValue,
  isSet,
  disabled,
  onEnter,
}: {
  field: Field;
  value: string;
  setValue: (v: string) => void;
  isSet: boolean;
  disabled: boolean;
  onEnter: () => void;
}) {
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
    }
  };

  if (field.type === "bool" || field.type === "select") {
    const options: [string, string][] =
      field.type === "bool"
        ? [["", "—"], ["on", "On"], ["off", "Off"]]
        : (field.options || []).map((o) => [o, o === "" ? "—" : o]);
    return (
      <div className="flex flex-wrap gap-field-gap" role="group" aria-label="Config option">
        {options.map(([v, label]) => (
          <Button
            key={v}
            size="sm"
            variant={value === v ? "primary" : "secondary"}
            disabled={disabled}
            aria-pressed={value === v}
            onClick={() => setValue(v)}
          >
            {label}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <input
      type={field.type === "password" ? "password" : field.type === "number" ? "number" : "text"}
      value={value}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={onKey}
      autoComplete={field.secret ? "new-password" : "off"}
      placeholder={
        field.secret ? (isSet ? "•••••••• (set)" : "not set") : field.type === "csv" ? "comma,separated" : ""
      }
      aria-label={field.label}
      className={INPUT_CLASS}
    />
  );
}
