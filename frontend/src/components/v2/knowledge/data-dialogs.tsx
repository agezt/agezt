// The Data record editor — ONE implementation, both shells (V2-3f-3).
//
// WHY THIS EXISTS
//
// The Data Lake's one write form — add or edit a record in a collection — sat
// inside a hand-rolled `role="dialog"` (`RecordEditor`) on the legacy page: its
// own focus trap, its own Escape handling, its own scroll lock, and a
// `coerce()` helper the read side duplicated. That modal was the one debt
// `src/ds.v2.test.ts` still carried for `features/data/components/page.tsx`.
//
// So the form is a Radix Dialog on the V2 skin, written ONCE, and BOTH shells
// open it: the V2 row (`components/v2/knowledge/data.tsx`) and the legacy page
// (`features/data/components/page.tsx`), which the console still serves while
// the V2 flag is off. The legacy modal is gone; the ledger entry left with it.
//
// The rules — the fields the form draws, the initial values, the type
// coercion, the dialog title — come from `lib/data.ts`; this file is
// presentation and the save callback.
import * as React from "react";
import { Database, Save } from "lucide-react";
import { Button } from "@/components/ui/v2/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/v2/dialog";
import { Field } from "@/components/ui/v2/field";
import {
  coerceField,
  dataRecordDialogTitle,
  recordFieldDefs,
  recordFormValues,
  type Collection,
  type DataRecord,
  type FieldDef,
} from "@/lib/data";

const INPUT_CLASS =
  "w-full rounded-control border border-line-control bg-surface-inset px-inline py-1.5 text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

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
  const [vals, setVals] = React.useState<Record<string, string>>(() => recordFormValues(defs, record));

  function submit() {
    const fields: Record<string, unknown> = {};
    for (const f of defs) fields[f.name] = coerceField(f, vals[f.name] ?? "");
    onSave(fields, record?.id);
  }

  return (
    <>
      <DialogBody>
        <div className="grid gap-inline">
          {defs.map((f: FieldDef) => {
            const inputId = `data-field-${collection.name}-${f.name}`;
            return (
              <Field
                key={f.name}
                id={inputId}
                label={
                  <span className="flex items-center gap-field-gap">
                    <span className="min-w-0 flex-1 truncate">{f.label || f.name}</span>
                    {f.type && (
                      <span className="rounded-control bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                        {f.type}
                      </span>
                    )}
                  </span>
                }
              >
                {f.type === "note" ? (
                  <textarea
                    rows={3}
                    value={vals[f.name] ?? ""}
                    onChange={(e) => setVals((v) => ({ ...v, [f.name]: e.target.value }))}
                    className={INPUT_CLASS + " resize-y"}
                  />
                ) : (
                  <input
                    value={vals[f.name] ?? ""}
                    onChange={(e) => setVals((v) => ({ ...v, [f.name]: e.target.value }))}
                    placeholder={f.type === "bool" ? "true / false" : f.type === "tags" ? "comma,separated" : ""}
                    className={INPUT_CLASS}
                  />
                )}
              </Field>
            );
          })}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" onClick={submit}>
          <Save className="size-3.5" />
          {record ? "Save" : "Add"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Add or edit a record in a collection — the shared dialog. */
export function DataRecordDialog({
  open,
  collection,
  record,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  collection: Collection | null;
  record: DataRecord | null;
  onOpenChange: (open: boolean) => void;
  onSave: (fields: Record<string, unknown>, id?: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {collection ? (
        <DialogContent size="md">
          <DialogHeader>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
              <Database className="size-4 text-ink-muted" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle>{dataRecordDialogTitle(collection, record)}</DialogTitle>
              <DialogDescription>
                {collection.view || "table"} · {recordFieldDefs(collection, record).length} fields
                {record?.id ? ` · id ${record.id}` : ""}
              </DialogDescription>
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
