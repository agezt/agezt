// V2 standing order form — one form, written once, used by both surfaces.
//
// WHY THIS EXISTS
//
// The legacy Standing view carried TWO forms in one 1,030-line page: a
// `NewOrderForm` (name, trigger, plan, mode, agent, cooldown) and an
// `EditOrderForm` (name, plan, mode, agent, assure, cooldown) that posted a
// DIFFERENT body to a DIFFERENT endpoint — plus a hand-rolled `role="dialog"`
// modal around each. Two forms for one order is two places for the rules to
// drift, and the hand-rolled modal is the one entry the `ds.v2` ledger still
// carries for that file.
//
// So the form moves here, onto the V2 primitives:
//
//   - the modal is a Radix Dialog (focus trap, Escape, scroll lock, focus
//     restore) instead of a div with `role="dialog"`;
//   - the trigger kind and the autonomy mode are Radix ToggleGroups (real
//     radiogroups) instead of styled button grids with `aria-pressed`;
//   - the roster agent is a Radix Select (a real listbox) instead of the
//     legacy picker;
//   - every field is a `Field` (label + description + error wired with
//     `aria-describedby`, invalid marked with `aria-invalid`).
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The legacy console page and the V2 table both render THIS form. The legacy
// page is not deleted in this slice — the legacy console still has its own
// Standing orders row — but its forms ARE this component, so the two surfaces
// cannot drift apart and there is no copy of the create/edit logic anywhere in
// the tree.
//
// THE TWO MODES, ONE BODY
//
// The create and the edit post different bodies to different endpoints, and
// the daemon's contracts differ: the edit posts the FULL editable state (an
// empty value CLEARS the field) and does not touch the triggers, while the
// create posts a fresh order with exactly one wake rule. So the form has two
// modes, and the mode decides:
//
//   - which fields are editable (the triggers are not editable in an edit);
//   - which endpoint the body goes to;
//   - which body shape it is.
//
// What did NOT change: the daemon arguments, the field names, the mailbox
// presets, and the guarantee that an empty value in an edit CLEARS the field
// rather than leaving it alone.
//
// The derivations the form needs (the initiative enforcement sentence, the
// roster's verdict on an agent) live in `lib/standing.ts`, so a feature and a
// V2 surface can both reach them without importing each other
// (src/boundaries.test.ts, R2).
import * as React from "react";
import { Anchor, Clock, Plus, RefreshCw, Save, Users, Zap } from "lucide-react";
import { postJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field, Form } from "@/components/ui/v2/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import {
  INITIATIVE_MODES,
  initiativeEnforcement,
  standingInitiativeMode,
  standingInitiativeWire,
  standingResumeIssue,
  type StandingAgent,
  type StandingTrigger,
  type StandingTriggerType,
} from "@/lib/standing";

/**
 * The "nothing is selected" value.
 *
 * Radix Select refuses an empty item value, so the empty choice is a
 * sentinel the form maps back to "" — an order that runs as no roster agent.
 */
const NONE = "__none__";

export interface StandingFormProps {
  /** Called after the daemon accepted the order, with its name. */
  onSaved: (name: string) => void;
  /** Called with the message the operator needs to see. */
  onError: (msg: string) => void;
  /** When set, the form edits this order instead of creating a new one. */
  editId?: string;
  initialName?: string;
  initialPlan?: string;
  initialMode?: string;
  initialAgent?: string;
  initialAssure?: number;
  initialCooldownSec?: number;
  /** The wake rule a new order starts with. */
  initialTriggerType?: StandingTriggerType;
  initialTriggerValue?: string;
  /** The wake rules of an edited order — shown, never changed. */
  readonlyTriggers?: StandingTrigger[];
  agents?: StandingAgent[];
}

/**
 * A Radix Select that takes the Field's wiring.
 *
 * The `Field` contract hands its child an `id`, an `aria-describedby`, an
 * `aria-invalid` and an `aria-required` — but a Radix Select's CONTROL is
 * its trigger, not its root, and the root swallows unknown props. So the
 * field's child is this: it receives the wiring and puts it where the
 * browser and the screen reader will find it, on the trigger.
 */
function FieldSelect({
  value,
  onValueChange,
  placeholder,
  children,
  id,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  "aria-required": required,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  children: React.ReactNode;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

/**
 * The standing order form, as a dialog.
 *
 * The caller owns the open state, because the open state belongs to the
 * surface that owns the button that opens it: the V2 table's "New order"
 * action and the legacy page's own "New order" button.
 */
export function StandingFormDialog({
  open,
  onOpenChange,
  title,
  description,
  onCancel,
  ...form
}: StandingFormProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  onCancel?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </div>
        </DialogHeader>
        <StandingForm {...form} onCancel={onCancel} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The form itself.
 *
 * It owns every field, the order it will post, and the validation that
 * decides whether the order may be saved. The submit button lives in the
 * dialog's footer, so the form element wraps both the body and the footer.
 */
export function StandingForm({
  onSaved,
  onError,
  onCancel,
  editId,
  initialName,
  initialPlan,
  initialMode,
  initialAgent,
  initialAssure,
  initialCooldownSec,
  initialTriggerType,
  initialTriggerValue,
  readonlyTriggers,
  agents = [],
}: StandingFormProps & { onCancel?: () => void }) {
  const uid = React.useId();
  const editing = !!editId;
  const [name, setName] = React.useState(initialName ?? "");
  const [plan, setPlan] = React.useState(initialPlan ?? "");
  const [mode, setMode] = React.useState(standingInitiativeMode(initialMode));
  const [agent, setAgent] = React.useState(initialAgent ?? "");
  const [assure, setAssure] = React.useState(String(initialAssure ?? 0));
  const [cooldownSec, setCooldownSec] = React.useState(String(initialCooldownSec ?? 0));
  const [triggerType, setTriggerType] = React.useState<StandingTriggerType>(
    initialTriggerType ?? "cron",
  );
  const [triggerValue, setTriggerValue] = React.useState(initialTriggerValue ?? "");
  const [submitting, setSubmitting] = React.useState(false);

  const agentBySlug = React.useMemo(
    () => new Map(agents.map((a) => [a.slug, a])),
    [agents],
  );

  // The roster's verdict on the bound agent — the same refusal the list shows
  // on the row. It is a WARNING here, not a refusal: the legacy form let a
  // managed sub-agent be bound, and the order then shows why it cannot fire.
  // Changing that would be a rule change, and this slice changes no rules.
  const agentIssue = agent.trim()
    ? standingResumeIssue({ id: editId ?? "", agent: agent.trim() }, agentBySlug)
    : "";

  const triggerReady = editing || triggerValue.trim() !== "";
  const valid = name.trim() !== "" && triggerReady;

  function applyMailboxPreset(kind: "dm" | "help") {
    const slug = agent.trim();
    if (!slug) return;
    setTriggerType("event");
    setTriggerValue(kind === "dm" ? `board.dm.${slug}` : `board.help.${slug}`);
    if (!name.trim()) setName(kind === "dm" ? `${slug} mailbox` : `${slug} help queue`);
    if (!plan.trim()) {
      setPlan(
        kind === "dm"
          ? "Read the triggering board message by id from the trigger payload, handle the request, reply if a reply is needed, then ack the message."
          : "Read the triggering help request by id from the trigger payload, resolve or route it, reply with the outcome, then stop.",
      );
    }
  }

  async function save() {
    if (!valid) return;
    setSubmitting(true);
    try {
      if (editing) {
        // The edit posts the FULL editable state: each key present means
        // "set to this". An empty mode clears it to the default; an empty
        // plan/agent clears it — both valid. The triggers are NOT here: they
        // are not editable, and the daemon keeps them as they are.
        await postJSON("/api/standing/edit", {
          id: editId,
          name: name.trim(),
          plan: plan.trim(),
          agent: agent.trim(),
          mode: standingInitiativeWire(mode),
          assure: Math.max(0, Math.floor(Number(assure) || 0)),
          cooldown_sec: Math.max(0, Math.floor(Number(cooldownSec) || 0)),
        });
      } else {
        const trigger =
          triggerType === "cron"
            ? { type: "cron", schedule: triggerValue.trim() }
            : { type: "event", subject: triggerValue.trim() };
        const order: Record<string, unknown> = { name: name.trim(), triggers: [trigger] };
        if (plan.trim()) order.plan = plan.trim();
        if (agent.trim()) order.agent = agent.trim();
        if (mode !== "inform") order.initiative = { mode };
        const cooldown = Math.max(0, Math.floor(Number(cooldownSec) || 0));
        if (cooldown > 0) order.cooldown_sec = cooldown;
        await postJSON("/api/standing/add", { order });
      }
      onSaved(name.trim());
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const agentOptions = agents.map((a) => ({
    value: a.slug,
    label: a.slug,
    disabled: false,
  }));

  return (
    <Form
      onSubmit={() => void save()}
      // The form validates ITSELF — a name, a wake rule, and the clamps — and
      // reports through the `Field` contract. The browser's own validation is
      // opted out of on purpose: a native bubble is a second, inconsistent
      // error channel, and it would BLOCK the legacy contract that a negative
      // assure is clamped to 0 rather than refused.
      noValidate
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <DialogBody className="flex flex-col gap-block">
        {/* IDENTITY */}
        <div className="grid gap-field-gap sm:grid-cols-2">
          <Field
            id={`${uid}-name`}
            label="Order name"
            required
            description="What the operator calls this wake rule."
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Morning briefing"
              className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
            />
          </Field>

          <div className="grid gap-field-gap">
            <span id={`${uid}-mode-label`} className="text-xs font-medium text-ink-primary">
              Initiative mode
            </span>
            <ToggleGroup
              type="single"
              value={mode}
              onValueChange={(value) => value && setMode(value)}
              aria-labelledby={`${uid}-mode-label`}
            >
              {INITIATIVE_MODES.map((m) => (
                <ToggleGroupItem key={m.value} value={m.value}>
                  {m.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="text-xs text-ink-muted">{initiativeEnforcement(mode)}</span>
          </div>
        </div>

        {/* THE WAKE RULE */}
        <div className="grid gap-field-gap">
          <span id={`${uid}-trigger-label`} className="text-xs font-medium text-ink-primary">
            Trigger type
          </span>
          {editing ? (
            // The triggers are not editable in an edit — the daemon keeps them
            // as they are — so they are SHOWN, not offered.
            <div className="flex flex-wrap items-center gap-field-gap">
              {(readonlyTriggers ?? []).map((t, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-row-gap rounded-full border border-line-subtle bg-surface-raised px-inline py-0.5 text-xs text-ink-secondary"
                >
                  {t.type === "event" ? (
                    <Zap className="size-3 text-accent" />
                  ) : (
                    <Clock className="size-3 text-accent" />
                  )}
                  {t.type === "event" ? t.subject : t.schedule}
                </span>
              ))}
              <span className="text-xs text-ink-muted">
                The wake rule is not editable here — remove and recreate the order to change it.
              </span>
            </div>
          ) : (
            <>
              <ToggleGroup
                type="single"
                value={triggerType}
                onValueChange={(value) => value && setTriggerType(value as StandingTriggerType)}
                aria-labelledby={`${uid}-trigger-label`}
              >
                <ToggleGroupItem value="cron">schedule</ToggleGroupItem>
                <ToggleGroupItem value="event">event</ToggleGroupItem>
              </ToggleGroup>
              <Field
                id={`${uid}-trigger`}
                label="Trigger value"
                required
                description={
                  triggerType === "cron"
                    ? "A cron expression, e.g. 0 9 * * *"
                    : "A journal event subject, e.g. run.failed"
                }
              >
                <input
                  value={triggerValue}
                  onChange={(e) => setTriggerValue(e.target.value)}
                  placeholder={triggerType === "cron" ? "0 9 * * *" : "run.failed"}
                  className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap font-mono text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
                />
              </Field>
            </>
          )}
        </div>

        {/* THE EXECUTION */}
        <div className="grid gap-field-gap">
          <Field
            id={`${uid}-agent`}
            label="Run as agent"
            description="The roster identity the firing runs as — it uses that profile's soul, model chain, memory and budget."
            error={agentIssue || undefined}
          >
            <FieldSelect
              value={agent || NONE}
              onValueChange={(v) => setAgent(v === NONE ? "" : v)}
              placeholder="No roster agent"
            >
              <SelectItem value={NONE}>No roster agent</SelectItem>
              {agentOptions.map((a) => (
                <SelectItem key={a.value} value={a.value} disabled={a.disabled}>
                  {a.label}
                </SelectItem>
              ))}
              {initialAgent && !agents.some((a) => a.slug === initialAgent) && (
                <SelectItem value={initialAgent}>{initialAgent}</SelectItem>
              )}
            </FieldSelect>
          </Field>

          {!editing && (
            <div className="flex flex-wrap items-center gap-field-gap">
              <span className="text-xs text-ink-muted">Mailbox trigger</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!agent.trim()}
                title={agent.trim() ? `Use board.dm.${agent.trim()}` : "Select an agent first"}
                onClick={() => applyMailboxPreset("dm")}
              >
                <Anchor className="size-3.5" /> DM
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!agent.trim()}
                title={agent.trim() ? `Use board.help.${agent.trim()}` : "Select an agent first"}
                onClick={() => applyMailboxPreset("help")}
              >
                <Users className="size-3.5" /> Help
              </Button>
            </div>
          )}

          <Field
            id={`${uid}-plan`}
            label="Order plan"
            description="What the agent should do each time this fires."
          >
            <textarea
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              placeholder="What the agent should do each time this fires..."
              rows={4}
              className="w-full resize-y rounded-control border border-line-default bg-surface-sunken p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
            />
          </Field>
        </div>

        {/* THE RELIABILITY */}
        <div className="grid gap-field-gap sm:grid-cols-2">
          <Field
            id={`${uid}-cooldown`}
            label="Event cooldown (seconds)"
            description="The smallest gap between event-triggered firings. 0 uses the daemon default."
          >
            <input
              type="number"
              min={0}
              value={cooldownSec}
              onChange={(e) => setCooldownSec(e.target.value)}
              className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
            />
          </Field>

          {editing && (
            <Field
              id={`${uid}-assure`}
              label="Assure (retries)"
              description="Do-it-for-sure: each firing verifies completion and retries the gap up to this many times. 0 is a single pass."
            >
              <input
                type="number"
                min={0}
                value={assure}
                onChange={(e) => setAssure(e.target.value)}
                className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
              />
            </Field>
          )}
        </div>
      </DialogBody>

      <DialogFooter>
        {onCancel && (
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary" size="sm" disabled={!valid || submitting}>
          {submitting ? (
            <RefreshCw className="size-3.5 animate-spin" />
          ) : editing ? (
            <Save className="size-3.5" />
          ) : (
            <Plus className="size-3.5" />
          )}
          {editing ? "Save changes" : "Create order"}
        </Button>
      </DialogFooter>
    </Form>
  );
}
