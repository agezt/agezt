// The three forms that write to the world: add something, connect two things, change
// what is known about one of them.
import * as React from "react";
import { Plus, X } from "lucide-react";
import { postAction, postJSON } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import {
  WORLD_KINDS,
  WORLD_VERBS,
  worldAliases,
  worldAttrs,
  worldRelateLabel,
  worldRelateValid,
  worldVerb,
  type WorldEntity,
} from "@/lib/world";
import { capital } from "./words";

function AddForm({ onAdded }: { onAdded: () => void }) {
  const { toast } = useUI();
  const [name, setName] = React.useState("");
  const [kind, setKind] = React.useState("person");
  const [submitting, setSubmitting] = React.useState(false);
  const valid = name.trim() !== "";

  async function add() {
    if (!valid) return;
    setSubmitting(true);
    try {
      await postJSON("/api/world/add", { name: name.trim(), kind });
      toast(`Added “${name.trim()}”`, "success");
      setName("");
      onAdded();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogBody className="flex flex-col gap-block">
        <Field id="world-add-name" label="Name">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
            }}
            placeholder="Ada, the blue car, the Lisbon trip"
            autoComplete="off"
          />
        </Field>
        <div className="grid gap-field-gap">
          <span className="text-xs font-medium text-ink-primary">What it is</span>
          <FilterChips
            ariaLabel="What it is"
            items={WORLD_KINDS.map((k) => ({ id: k, label: capital(k) }))}
            value={kind}
            onChange={setKind}
          />
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" onClick={() => void add()} disabled={!valid || submitting}>
          {submitting ? "Adding…" : "Add"}
        </Button>
      </DialogFooter>
    </>
  );
}

function RelateForm({ names, onRelated }: { names: string[]; onRelated: () => void }) {
  const { toast } = useUI();
  const [from, setFrom] = React.useState("");
  const [verb, setVerb] = React.useState("relates_to");
  const [to, setTo] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const valid = worldRelateValid(from, to);
  const choices = React.useMemo(() => [...new Set(names)].sort((a, b) => a.localeCompare(b)), [names]);

  async function relate() {
    if (!valid) return;
    setSubmitting(true);
    try {
      await postAction("/api/world/relate", { from, verb, to });
      toast(worldRelateLabel(from, verb, to), "success");
      onRelated();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogBody className="grid gap-block sm:grid-cols-3">
        <Pick label="First" value={from} onChange={setFrom} choices={choices} />
        <Pick label="How" value={verb} onChange={setVerb} choices={WORLD_VERBS} say={worldVerb} />
        <Pick label="Second" value={to} onChange={setTo} choices={choices} />
        <p className="text-sm text-ink-muted sm:col-span-3" aria-live="polite">
          {valid
            ? `It will say: ${worldRelateLabel(from, verb, to)}.`
            : from && from === to
              ? "Choose two different ones."
              : "Choose both."}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" onClick={() => void relate()} disabled={!valid || submitting}>
          {submitting ? "Connecting…" : "Connect"}
        </Button>
      </DialogFooter>
    </>
  );
}

function Pick({
  label,
  value,
  onChange,
  choices,
  say = (c) => c,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  choices: readonly string[];
  say?: (choice: string) => string;
}) {
  return (
    <div className="grid min-w-0 gap-field-gap">
      <span className="text-xs font-medium text-ink-primary" aria-hidden>
        {label}
      </span>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue placeholder="Choose one" />
        </SelectTrigger>
        <SelectContent>
          {choices.map((c) => (
            <SelectItem key={c} value={c}>
              {say(c)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * The name and the kind are what the daemon knows a thing by, so they cannot change here.
 * The other names and the facts are sent whole and replace what was there, which is why
 * removing one works.
 */
function EditForm({ entity, onSaved }: { entity: WorldEntity; onSaved: () => void }) {
  const { toast } = useUI();
  const [aliases, setAliases] = React.useState<string>((entity.aliases || []).join(", "));
  const [pairs, setPairs] = React.useState<{ k: string; v: string }[]>(
    Object.entries(entity.attrs || {}).map(([k, v]) => ({ k, v: String(v) })),
  );
  const [submitting, setSubmitting] = React.useState(false);

  const setPair = (i: number, field: "k" | "v", val: string) =>
    setPairs((p) => p.map((pair, j) => (j === i ? { ...pair, [field]: val } : pair)));
  const addPair = () => setPairs((p) => [...p, { k: "", v: "" }]);
  const removePair = (i: number) => setPairs((p) => p.filter((_, j) => j !== i));

  async function save() {
    if (!entity.id) return;
    setSubmitting(true);
    try {
      await postJSON("/api/world/edit", {
        id: entity.id,
        aliases: worldAliases(aliases),
        attrs: worldAttrs(pairs),
      });
      toast(`Updated “${entity.name || entity.id}”`, "success");
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <DialogBody className="flex flex-col gap-block">
        <Field id="world-edit-aliases" label="Other names" description="Separate them with commas.">
          <Input
            value={aliases}
            onChange={(e) => setAliases(e.target.value)}
            placeholder="the boss, Ada K."
            autoComplete="off"
          />
        </Field>
        <div className="flex flex-col gap-field-gap" role="group" aria-label="Facts">
          <span className="text-xs font-medium text-ink-primary">Facts</span>
          {pairs.length === 0 && <p className="text-sm text-ink-muted">None yet. For example: birthday, 12 May.</p>}
          {pairs.map((p, i) => (
            <div key={i} className="flex items-center gap-field-gap">
              <Input
                value={p.k}
                onChange={(e) => setPair(i, "k", e.target.value)}
                placeholder="What"
                aria-label={`Fact ${i + 1}, what`}
                className="w-2/5"
              />
              <Input
                value={p.v}
                onChange={(e) => setPair(i, "v", e.target.value)}
                placeholder="Value"
                aria-label={`Fact ${i + 1}, value`}
                className="min-w-0 flex-1"
              />
              <Button variant="ghost" size="icon" onClick={() => removePair(i)} title="Remove" aria-label={`Remove fact ${i + 1}`}>
                <X />
              </Button>
            </div>
          ))}
          <Button size="sm" className="w-fit" onClick={addPair}>
            <Plus className="size-3.5" /> Add a fact
          </Button>
        </div>
        <Disclosure summary="Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-block gap-y-1 px-field-gap pb-field-gap text-sm">
            <dt className="text-ink-muted">Kind</dt>
            <dd className="text-ink-primary">{capital(entity.kind || "not said")}</dd>
            {entity.weight != null && (
              <>
                <dt className="text-ink-muted">Weight</dt>
                <dd className="text-ink-primary">{entity.weight}; it grows when this comes up and fades when it does not</dd>
              </>
            )}
            <dt className="text-ink-muted">ID</dt>
            <dd className="min-w-0 break-all font-mono text-xs text-ink-primary">{entity.id}</dd>
          </dl>
        </Disclosure>
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" onClick={() => void save()} disabled={submitting}>
          {submitting ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}

function Head({ title, description }: { title: string; description: string }) {
  return (
    <DialogHeader>
      <div className="min-w-0 flex-1 pr-gutter">
        <DialogTitle className="break-words">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
    </DialogHeader>
  );
}

export function WorldAddDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <Head title="Add something" description="Someone or something your agents should know about." />
        <AddForm onAdded={onAdded} />
      </DialogContent>
    </Dialog>
  );
}

export function WorldRelateDialog({
  open,
  onOpenChange,
  names,
  onRelated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  names: string[];
  onRelated: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <Head title="Connect two" description="Say how one is related to the other." />
        <RelateForm names={names} onRelated={onRelated} />
      </DialogContent>
    </Dialog>
  );
}

export function WorldEditDialog({
  open,
  onOpenChange,
  entity,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entity: WorldEntity | null;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <Head title={entity?.name || "Change"} description="What your agents know." />
        {entity ? <EditForm entity={entity} onSaved={onSaved} /> : null}
      </DialogContent>
    </Dialog>
  );
}
