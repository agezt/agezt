// The form for a standing order, new or existing. An edit sends the whole state (an empty
// field clears it) and leaves alone what wakes the order: the daemon does not change that.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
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
import { CHOICE } from "@/components/v2/automate/parts";
import { triggerWords } from "@/components/v2/automate/rhythm";
import { cronWords, sentence } from "@/components/v2/observe/words";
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

/** What an order may do, by the mode the daemon enforces. */
const MODES: Record<string, { label: string; says: string }> = {
  inform: { label: "Only report", says: "It uses no tools. It thinks and tells you." },
  ask: { label: "Ask first", says: "Everything but reading needs your yes." },
  act_or_ask: { label: "Act, ask when unsure", says: "It acts as far as it is trusted, and asks beyond that." },
};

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

/** The form in a dialog. The page that opens it owns whether it is open. */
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
  // With asking switched off on the Policy page, "Ask first" would promise too much.
  const [asking, setAsking] = React.useState("");
  React.useEffect(() => {
    let gone = false;
    getJSON("/api/edict_show").then((d) => !gone && setAsking(d.ask_policy || ""), () => {});
    return () => {
      gone = true;
    };
  }, []);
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

  // A warning, not a refusal: the order may be kept, and its row says why it cannot run.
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
        order.initiative = { mode: standingInitiativeWire(mode) };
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

  const nameOf = (slug: string) => agentBySlug.get(slug)?.name || slug;

  const agentOptions = agents.map((a) => ({
    value: a.slug,
    label: a.name && a.name !== a.slug ? `${a.name} (${a.slug})` : a.slug,
    disabled: false,
  }));

  return (
    <Form
      onSubmit={() => void save()}
      // The fields say themselves what is wrong. The browser's own check would also stop a
      // negative number of tries, which is taken as none.
      noValidate
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <DialogBody className="flex flex-col gap-block">
        {/* IDENTITY */}
        <div className="grid gap-block">
          <Field
            id={`${uid}-name`}
            label="Name"
            required
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Morning briefing"
              className="h-control w-full rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>

          <div className="grid gap-field-gap">
            <span id={`${uid}-mode-label`} className="text-xs font-medium text-ink-primary">
              What it may do
            </span>
            <ToggleGroup
              type="single"
              value={mode}
              onValueChange={(value) => value && setMode(value)}
              aria-labelledby={`${uid}-mode-label`}
            >
              {INITIATIVE_MODES.map((m) => (
                <ToggleGroupItem key={m.value} value={m.value} className={CHOICE}>
                  {MODES[m.value]?.label ?? m.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="text-xs text-ink-muted">{MODES[mode]?.says ?? initiativeEnforcement(mode)}</span>
            {mode === "ask" && asking === "allow" && (
              <span className="text-xs text-status-warn">Asking is switched off on the Policy page, so it would act without your yes.</span>
            )}
          </div>
        </div>

        {/* THE WAKE RULE */}
        <div className="grid gap-field-gap">
          <span id={`${uid}-trigger-label`} className="text-xs font-medium text-ink-primary">
            What wakes it
          </span>
          {editing ? (
            // The triggers are not editable in an edit — the daemon keeps them
            // as they are — so they are SHOWN, not offered.
            <div className="flex flex-wrap items-center gap-field-gap">
              {(readonlyTriggers ?? []).map((t, i) => (
                <span key={i} className="text-sm text-ink-primary">
                  {sentence(triggerWords(t, nameOf).words)} <code className="font-mono text-xs text-ink-muted">{t.type === "event" ? t.subject : t.schedule}</code>
                </span>
              ))}
              <span className="text-xs text-ink-muted">
                To change this, remove the order and make a new one.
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
                <ToggleGroupItem value="cron" className={CHOICE}>A time</ToggleGroupItem>
                <ToggleGroupItem value="event" className={CHOICE}>Something that happens</ToggleGroupItem>
              </ToggleGroup>
              <Field
                id={`${uid}-trigger`}
                label={triggerType === "cron" ? "When (cron)" : "Which event"}
                required
                description={
                  triggerType === "cron"
                    ? cronWords(triggerValue) ? `It wakes ${cronWords(triggerValue)}.` : "Minute, hour, day, month, weekday. 0 9 * * * is every day at 09:00."
                    : "The subject of the event, as the Live Stream shows it."
                }
              >
                <input
                  value={triggerValue}
                  onChange={(e) => setTriggerValue(e.target.value)}
                  placeholder={triggerType === "cron" ? "0 9 * * *" : "task.failed"}
                  className="h-control w-full rounded-control border border-line-control bg-surface-raised px-row-gap font-mono text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
              </Field>
            </>
          )}
        </div>

        {/* THE EXECUTION */}
        <div className="grid gap-field-gap">
          <Field
            id={`${uid}-agent`}
            label="Agent"
            description="It does the work with its own character, model, memory and budget."
            error={agentIssue || undefined}
          >
            <FieldSelect
              value={agent || NONE}
              onValueChange={(v) => setAgent(v === NONE ? "" : v)}
              placeholder="No agent in particular"
            >
              <SelectItem value={NONE}>No agent in particular</SelectItem>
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
              <span className="text-xs text-ink-muted">Or wake it when it gets</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!agent.trim()}
                title={agent.trim() ? `Use board.dm.${agent.trim()}` : "Choose an agent first"}
                onClick={() => applyMailboxPreset("dm")}
              >
                A message
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!agent.trim()}
                title={agent.trim() ? `Use board.help.${agent.trim()}` : "Choose an agent first"}
                onClick={() => applyMailboxPreset("help")}
              >
                A call for help
              </Button>
            </div>
          )}

          <Field
            id={`${uid}-plan`}
            label="What it does then"
          >
            <textarea
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              placeholder="Read what failed, find out why and tell me."
              rows={4}
              className="w-full resize-y rounded-control border border-line-control bg-surface-raised p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
        </div>

        {/* THE RELIABILITY */}
        <div className="grid gap-field-gap sm:grid-cols-2">
          <Field
            id={`${uid}-cooldown`}
            label="Pause between two events (seconds)"
            description="Events that come sooner do not wake it. 0 uses the usual pause."
          >
            <input
              type="number"
              min={0}
              value={cooldownSec}
              onChange={(e) => setCooldownSec(e.target.value)}
              className="h-control w-full rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>

          {editing && (
            <Field
              id={`${uid}-assure`}
              label="Extra tries"
              description="The result is checked, and what is missing is tried again this many times. 0 means it is done once."
            >
              <input
                type="number"
                min={0}
                value={assure}
                onChange={(e) => setAssure(e.target.value)}
                className="h-control w-full rounded-control border border-line-control bg-surface-raised px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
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
          {submitting && <RefreshCw className="size-3.5 animate-spin" />}
          {editing ? "Save changes" : "Create order"}
        </Button>
      </DialogFooter>
    </Form>
  );
}
