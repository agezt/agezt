// The form that adds or changes one record. Its fields are the collection's own; the values
// are turned into the declared type when it is saved.
import * as React from "react";
import { Button } from "@/components/ui/v2/button";
import { Checkbox } from "@/components/ui/v2/controls";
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
  coerceField,
  dataRecordDialogTitle,
  recordFieldDefs,
  recordFormValues,
  truthy,
  type Collection,
  type DataRecord,
  type FieldDef,
} from "@/lib/data";
import { capital } from "./words";

function RecordForm({
  collection,
  record,
  onCancel,
  onSave,
}: {
  collection: Collection;
  record: DataRecord | null;
  onCancel: () => void;
  onSave: (fields: Record<string, unknown>, id?: string) => void;
}) {
  const defs = recordFieldDefs(collection, record);
  const [start] = React.useState(() => recordFormValues(defs, record));
  const [vals, setVals] = React.useState<Record<string, string>>(start);
  const set = (name: string, value: string) => setVals((v) => ({ ...v, [name]: value }));

  function submit() {
    const fields: Record<string, unknown> = {};
    for (const f of defs) fields[f.name] = coerceField(f, vals[f.name] ?? "");
    onSave(fields, record?.id);
  }

  return (
    <>
      <DialogBody className="grid gap-block">
        {defs.map((f) => (
          <FieldInput
            key={f.name}
            id={`data-field-${collection.name}-${f.name}`}
            def={f}
            start={start[f.name] ?? ""}
            value={vals[f.name] ?? ""}
            onChange={(v) => set(f.name, v)}
          />
        ))}
        {record && <p className="break-all text-xs text-ink-muted">Record ID {record.id}</p>}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" onClick={submit}>
          {record ? "Save" : "Add"}
        </Button>
      </DialogFooter>
    </>
  );
}

function FieldInput({
  id,
  def,
  start,
  value,
  onChange,
}: {
  id: string;
  def: FieldDef;
  start: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const label = capital(def.label || def.name);
  if (def.type === "bool") {
    return (
      <div className="flex items-center gap-field-gap">
        <Checkbox id={id} checked={truthy(value)} onCheckedChange={(on) => onChange(on === true ? "true" : "false")} />
        <label htmlFor={id} className="cursor-pointer text-sm text-ink-primary">
          {label}
        </label>
      </div>
    );
  }
  if (def.type === "note") {
    return (
      <Field id={id} label={label}>
        <textarea
          rows={4}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full resize-y rounded-control border border-line-control bg-surface-raised px-inline py-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
      </Field>
    );
  }
  // A date picker shows nothing for a day written in another spelling, and the person
  // would save an empty one; such a value is edited as text.
  const picker = def.type === "date" && (start === "" || /^\d{4}-\d{2}-\d{2}$/.test(start));
  return (
    <Field id={id} label={label} description={def.type === "tags" ? "Separate them with commas." : undefined}>
      <Input
        type={picker ? "date" : "text"}
        inputMode={def.type === "number" || def.type === "money" ? "decimal" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
      />
    </Field>
  );
}

export function DataRecordDialog({
  open,
  collection,
  record,
  attribution = "",
  onOpenChange,
  onSave,
}: {
  open: boolean;
  collection: Collection | null;
  record: DataRecord | null;
  /** Who added the record and who changed it last. */
  attribution?: string;
  onOpenChange: (open: boolean) => void;
  onSave: (fields: Record<string, unknown>, id?: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {collection ? (
        <DialogContent size="md">
          <DialogHeader>
            <div className="min-w-0 flex-1 pr-gutter">
              <DialogTitle className="break-words">{dataRecordDialogTitle(collection, record)}</DialogTitle>
              <DialogDescription>{attribution || "What you leave empty stays empty."}</DialogDescription>
            </div>
          </DialogHeader>
          <RecordForm
            key={`${collection.name}:${record?.id ?? "new"}`}
            collection={collection}
            record={record}
            onCancel={() => onOpenChange(false)}
            onSave={onSave}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
