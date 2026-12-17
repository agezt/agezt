// The World forms — ONE implementation, both shells (V2-3f-2).
//
// WHY THIS EXISTS
//
// The World row's three writes — teach the model a new entity, connect two
// known entities, tune an entity's aliases and attributes — sat inside a
// hand-rolled `role="dialog"` (`WorldModal`) on the legacy page: its own
// focus trap, its own Escape handling, its own scroll lock, and a
// `WorldChipPicker` that re-implemented the pressed-button picker for every
// field. That modal was the one debt `src/ds.v2.test.ts` still carried for
// `features/world/components/page.tsx`.
//
// So the three forms are Radix Dialogs on the V2 skin, written ONCE, and BOTH
// shells open them: the V2 row (`components/v2/knowledge/world.tsx`) and the
// legacy page (`features/world/components/page.tsx`), which the console still
// serves while the V2 flag is off. The legacy modal and its chip picker are
// gone; the ledger entry left with them.
//
// THE FOLDS ARE GONE, ON PURPOSE
//
// The legacy edit form folded aliases and attributes behind two disclosures
// inside a dialog that was already the thing the operator opened. Each section
// is drawn flat now — a dialog is fold enough, and a labelled region that
// shares a name with the control inside it is an accessible name that answers
// to two elements.
//
// The rules — the kinds and verbs, the alias split, the attrs merge, the fact
// count, the relate validity, the sentence a relation toast prints — come from
// `lib/world.ts`; this file is presentation and the four posts.
import * as React from "react";
import { Globe, Pencil, Plus, RefreshCw, Save, SlidersHorizontal, Tags, X } from "lucide-react";
import { postAction, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { Field } from "@/components/ui/v2/field";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import {
  WORLD_KINDS,
  WORLD_VERBS,
  worldAliases,
  worldAttrs,
  worldFactCount,
  worldRelateLabel,
  worldRelateValid,
  type WorldEntity,
} from "@/lib/world";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Teach the world model an entity — a person, project, device, …
 *
 * Name + kind post to `world_add`; the entity then participates in recall and
 * relations like any other. Name is required; Enter in the field adds it too.
 */
export function WorldAddForm({ onAdded }: { onAdded: () => void }) {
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
      toast(`Added ${kind} “${name.trim()}”`, "success");
      setName("");
      onAdded();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-block">
      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Entity kind</span>
        <FilterChips
          ariaLabel="Entity kind"
          items={WORLD_KINDS.map((k) => ({ id: k, label: k }))}
          value={kind}
          onChange={setKind}
        />
      </div>
      <Field id="world-add-name" label="Entity name">
        <input
          id="world-add-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
          placeholder="Name (e.g. Acme Corp, my-repo, Ada)"
          className={INPUT_CLASS}
        />
      </Field>
      <div className="flex justify-end">
        <Button
          variant="primary"
          size="sm"
          onClick={() => void add()}
          disabled={!valid || submitting}
          title="Add entity"
        >
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add entity
        </Button>
      </div>
    </div>
  );
}

/**
 * Connect two entities with a verb — building the knowledge GRAPH from the UI,
 * not just its nodes. from/verb/to post to `world_relate`; from and to may not
 * be the same entity (a self-edge is not a relation the model wants).
 */
export function WorldRelateForm({ names, onRelated }: { names: string[]; onRelated: () => void }) {
  const { toast } = useUI();
  const [from, setFrom] = React.useState(names[0] || "");
  const [verb, setVerb] = React.useState("relates_to");
  const [to, setTo] = React.useState(names[1] || "");
  const [submitting, setSubmitting] = React.useState(false);
  const valid = worldRelateValid(from, to);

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
    <div className="flex flex-col gap-block">
      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Relation from</span>
        <FilterChips
          ariaLabel="Relation from"
          items={names.map((n) => ({ id: n, label: n }))}
          value={from}
          onChange={setFrom}
        />
      </div>
      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Relation verb</span>
        <FilterChips
          ariaLabel="Relation verb"
          items={WORLD_VERBS.map((v) => ({ id: v, label: v.replace(/_/g, " ") }))}
          value={verb}
          onChange={setVerb}
        />
      </div>
      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Relation to</span>
        <FilterChips
          ariaLabel="Relation to"
          items={names.map((n) => ({ id: n, label: n }))}
          value={to}
          onChange={setTo}
        />
      </div>
      <div className="flex justify-end">
        <Button
          variant="primary"
          size="sm"
          onClick={() => void relate()}
          disabled={!valid || submitting}
          title="Relate entities"
        >
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Relate
        </Button>
      </div>
    </div>
  );
}

/**
 * Edit an entity's aliases and attributes in place (M730) — the "tune what the
 * agent knows about X" surface. Identity (kind/name) is content-addressed and
 * immutable, so it is read-only here; aliases (comma-separated) and attrs
 * (key/value rows, add/remove) are the full editable state and post to
 * `world_edit`, which REPLACES them (so removing one sticks, unlike a re-add).
 */
export function WorldEditForm({ entity, onSaved }: { entity: WorldEntity; onSaved: () => void }) {
  const { toast } = useUI();
  const [aliases, setAliases] = React.useState<string>((entity.aliases || []).join(", "));
  const [pairs, setPairs] = React.useState<{ k: string; v: string }[]>(
    Object.entries(entity.attrs || {}).map(([k, v]) => ({ k, v: String(v) })),
  );
  const [submitting, setSubmitting] = React.useState(false);
  const facts = worldFactCount(pairs, aliases);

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
    <div className="flex flex-col gap-block">
      <div className="flex flex-wrap items-center justify-between gap-field-gap">
        <div className="flex min-w-0 items-center gap-field-gap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
            <Globe className="size-4 text-ink-muted" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink-primary">
              {entity.name || entity.id || "Entity"}
            </div>
            <div className="text-[11px] text-ink-muted">
              {pairs.length} attribute{pairs.length === 1 ? "" : "s"} ·{" "}
              {aliases.trim() ? "aliases set" : "no aliases"}
            </div>
          </div>
        </div>
        <Badge tone={pairs.length > 0 || aliases.trim() ? "accent" : "neutral"}>{facts} facts</Badge>
      </div>

      <section className="rounded-control border border-line-subtle bg-surface-sunken p-inline">
        <h3 className="flex items-center gap-field-gap text-xs font-semibold text-ink-primary">
          <Tags className="size-3.5 text-accent" /> Aliases
        </h3>
        <p className="mt-0.5 truncate text-[11px] text-ink-muted">{aliases.trim() || "no aliases"}</p>
        <Field id="world-edit-aliases" label="Aliases (comma-separated)" className="mt-field-gap">
          <input
            id="world-edit-aliases"
            aria-label="Edit entity aliases"
            value={aliases}
            onChange={(e) => setAliases(e.target.value)}
            placeholder="e.g. the portfolio, the repos"
            className={INPUT_CLASS}
          />
        </Field>
      </section>

      <section className="rounded-control border border-line-subtle bg-surface-sunken p-inline">
        <h3 className="flex items-center gap-field-gap text-xs font-semibold text-ink-primary">
          <SlidersHorizontal className="size-3.5 text-accent" /> Attributes
        </h3>
        <p className="mt-0.5 text-[11px] text-ink-muted">
          {pairs.length ? `${pairs.length} configured` : "none"}
        </p>
        <div className="mt-field-gap flex flex-col gap-field-gap">
          {pairs.length === 0 && (
            <span className="text-[11px] italic text-ink-muted">none - add a preference or constraint</span>
          )}
          {pairs.map((p, i) => (
            <div key={i} className="flex items-center gap-field-gap">
              <input
                value={p.k}
                onChange={(e) => setPair(i, "k", e.target.value)}
                placeholder="key"
                aria-label={`Attribute key ${i + 1}`}
                className={cn(INPUT_CLASS, "w-32")}
              />
              <input
                value={p.v}
                onChange={(e) => setPair(i, "v", e.target.value)}
                placeholder="value"
                aria-label={`Attribute value ${i + 1}`}
                className={cn(INPUT_CLASS, "min-w-0 flex-1")}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => removePair(i)}
                title="Remove attribute"
                aria-label={`Remove attribute ${i + 1}`}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="w-fit" onClick={addPair}>
            <Plus className="size-3" /> add attribute
          </Button>
        </div>
      </section>

      <div className="flex items-center justify-end">
        <Button
          variant="primary"
          size="sm"
          onClick={() => void save()}
          disabled={submitting}
          title="Save aliases & attributes"
        >
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save
        </Button>
      </div>
    </div>
  );
}

/** The dialog header: an icon plate beside the title and its sentence. */
function DialogHead({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <DialogHeader>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
        <Icon className="size-4 text-ink-muted" />
      </span>
      <div className="min-w-0 flex-1">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
    </DialogHeader>
  );
}

/** Add an entity — the shared dialog. */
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
        <DialogHead
          icon={Plus}
          title="Add entity"
          description="Teach the world model a new entity — a person, project, device or idea."
        />
        <DialogBody>
          <WorldAddForm onAdded={onAdded} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Relate two entities — the shared dialog. */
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
      <DialogContent size="md">
        <DialogHead
          icon={Globe}
          title="Relate entities"
          description="Connect two known entities with a verb — the edge joins the graph immediately."
        />
        <DialogBody>
          <WorldRelateForm names={names} onRelated={onRelated} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Tune one entity's aliases and attributes — the shared dialog. */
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
      <DialogContent size="lg">
        <DialogHead
          icon={Pencil}
          title={`Edit ${entity?.name || "entity"}`}
          description="Tune aliases and attributes without cluttering the entity list."
        />
        <DialogBody>{entity ? <WorldEditForm entity={entity} onSaved={onSaved} /> : null}</DialogBody>
      </DialogContent>
    </Dialog>
  );
}
