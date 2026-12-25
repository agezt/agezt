// One setting: a row that says what it is and what it is set to, and the form that changes
// it. A stored secret is never shown and never filled in again: the form starts empty, and
// an empty form cannot be saved, so a secret is removed only with its own button.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { postJSON } from "@/app/api";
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
import { Field as FormField } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { SecretInput } from "@/components/v2/connect/secret-input";
import {
  configClearedToast,
  configFieldDirty,
  configFieldEffect,
  configFieldLocked,
  configFieldManaged,
  configFieldManagedReason,
  configFieldOriginal,
  configFieldValue,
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

export function FieldRow({ field, entry, onSaved, toast }: FieldRowProps) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const managed = configFieldManaged(field, entry);
  const value = configFieldValue(field, entry);
  const isSet = !!entry?.set;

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
    <li aria-label={field.label} className="flex flex-wrap items-start gap-x-block gap-y-field-gap py-inline">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium text-ink-primary">{field.label}</p>
        {field.help && <p className="max-w-prose text-sm text-ink-muted">{field.help}</p>}
        <code className="break-all font-mono text-xs text-ink-muted">{field.env}</code>
      </div>
      <div className="flex w-full items-center justify-between gap-inline sm:w-72">
        <div className="min-w-0">
          <p className={isSet || managed ? "line-clamp-3 break-all text-sm text-ink-primary" : "text-sm text-ink-muted"} title={field.secret ? undefined : entry?.value || undefined}>
            {value}
          </p>
          {managed && <p className="text-xs text-ink-muted">{configFieldManagedReason(field, entry)}</p>}
        </div>
        {!managed && (
          <div className="flex shrink-0 items-center gap-1">
            {field.secret && isSet && !configFieldLocked(field) && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void clear()} aria-label={`Remove ${field.label}`}>
                Remove
              </Button>
            )}
            <Button size="sm" onClick={() => setOpen(true)} disabled={busy} aria-label={`Change ${field.label}`}>
              Change
            </Button>
          </div>
        )}
      </div>
      {open && <FieldEditDialog field={field} entry={entry} onSaved={onSaved} toast={toast} onClose={() => setOpen(false)} />}
    </li>
  );
}

function FieldEditDialog({ field, entry, onSaved, toast, onClose }: FieldRowProps & { onClose: () => void }) {
  const isSet = !!entry?.set;
  const [draft, setDraft] = React.useState(() => configFieldOriginal(field, entry));
  const [busy, setBusy] = React.useState(false);
  const dirty = configFieldDirty(field, draft, entry);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty || busy) return;
    setBusy(true);
    try {
      const r = (await postJSON("/api/config/set", configSaveBody(field.env, draft))) as SetResult;
      await onSaved();
      const t = configSaveToast(field.label, r);
      toast(t.text, t.kind);
      onClose();
    } catch (err) {
      toast((err as Error).message, "error");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{field.label}</DialogTitle>
            <DialogDescription>
              {field.help && <>{field.help} </>}
              {configFieldEffect(field)}
            </DialogDescription>
          </div>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="contents">
          <DialogBody>
            <div className="flex flex-col gap-row-gap">
              <FieldInput field={field} value={draft} setValue={setDraft} isSet={isSet} disabled={busy} />
              <code className="break-all font-mono text-xs text-ink-muted">{field.env}</code>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!dirty || busy}>
              {busy && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldInput({
  field,
  value,
  setValue,
  isSet,
  disabled,
}: {
  field: Field;
  value: string;
  setValue: (v: string) => void;
  isSet: boolean;
  disabled: boolean;
}) {
  if (field.type === "bool" || field.type === "select") {
    const options: [string, string][] =
      field.type === "bool"
        ? [["", "Not set"], ["on", "On"], ["off", "Off"]]
        : (field.options || []).map((o) => [o, o || "Not set"]);
    return (
      <div className="flex flex-wrap gap-field-gap" role="group" aria-label={field.label}>
        {options.map(([v, label]) => (
          <Button key={v} variant={value === v ? "primary" : "secondary"} disabled={disabled} aria-pressed={value === v} onClick={() => setValue(v)}>
            {label}
          </Button>
        ))}
      </div>
    );
  }
  const props = {
    value,
    disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value),
  };
  return (
    <FormField
      id="config-value"
      label="Value"
      description={
        field.secret && isSet
          ? "One is stored. What you type here replaces it."
          : field.type === "csv"
            ? "Several values are separated by commas."
            : undefined
      }
    >
      {field.secret || field.type === "password" ? (
        <SecretInput {...props} what={field.label} />
      ) : (
        <Input {...props} type={field.type === "number" ? "number" : "text"} autoComplete="off" />
      )}
    </FormField>
  );
}
