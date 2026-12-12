// V2 roster FORM — ONE implementation, both shells.
//
// WHY THIS EXISTS
//
// The roster's create/edit form was `features/agents/components/roster/form.tsx`:
// 714 lines carrying a hand-rolled overlay (`RosterModal` — a `fixed inset-0`
// div with no `role="dialog"`, so no focus trap, no Escape, no scroll lock, no
// focus restore, no portal), two components that built the same thirty-field
// payload argument twice, and three derivations computed once for the preview
// and once again for the payload. `src/boundaries.test.ts` holds R2 — the
// shared layer may not import a feature — so a form BOTH shells open cannot
// live in a feature.
//
// So the form is a Radix Dialog on the V2 skin, written once, and BOTH shells
// open it: the V2 row (`components/v2/fleet/roster.tsx`) and the legacy page
// (`features/agents/components/Roster.tsx`), which the console still serves
// while the V2 flag is off. Every rule it draws with — the wire shape, the
// draft, the three derivations — is `lib/rosterform.ts`; this file is
// presentation and the two writes.
//
// RENDER IT KEYED BY THE TARGET'S SLUG
//
// The dialog owns a DRAFT built from what it was opened WITH. A dialog that
// kept the previous identity's soul would quietly overwrite the wrong agent, so
// the caller renders it keyed by the slug (and only while a target exists),
// which remounts it for every new identity.
//
// WHY THE SOUL, THE RULES AND THE TASKS ARE NOT FOLDED
//
// The legacy form wrapped them in per-block disclosures and put the TASK
// CONTRACT PREVIEW inside the "Tools, tasks & overrides" fold — so the
// sentence describing what the operator is about to agree to was hidden behind
// a fold they had no reason to open. The V2 Skills form made the same call for
// the same reason ("a fold inside a dialog is a second disclosure the operator
// has to open before they can type"). The two groups that ARE folded here are
// the genuinely optional policy detail: retry/health/self-repair, and tool
// policy with runtime overrides.
//
// WHY THE MODEL PICKER ALLOWS CHAINS
//
// An agent's model may be a `@chain` reference rather than a model id, and a
// chain carries its own fallback ladder — `profileFields` drops per-agent
// fallbacks for exactly that reason, and this form hides the field rather than
// offering a value the daemon will ignore. The legacy picker offered chains;
// `components/v2/model-picker.tsx` did not until this slice, so the prop is
// additive and off by default.
import * as React from "react";
import {
  Activity,
  Archive,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  GitBranch,
  IdCard,
  ListTree,
  Pause,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { postJSON } from "@/app/api";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  RadioGroup,
  RadioGroupItem,
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/v2/controls";
import { Field, Form } from "@/components/ui/v2/field";
import { ModelPicker } from "@/components/v2/model-picker";
import { chainName, isChainRef } from "@/lib/chains";
import { slugOk, type AgentProfile } from "@/lib/agentshared";
import { agentTaskContractSummary } from "@/lib/rosterpassports";
import {
  agentFormDraft,
  profileFields,
  rosterDraftLifecycle,
  rosterDraftTasklist,
  rosterFormCounts,
  rosterFormInput,
} from "@/lib/rosterform";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

const TEXTAREA_CLASS =
  "min-h-[5rem] w-full resize-y rounded-control border border-line-control bg-surface-inset p-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

/** The two- and three-way choices, in the words the legacy form used. */
const DIRECT_CALL = [
  { value: "true", label: "Direct", detail: "Can be called from chat/API", icon: Zap },
  { value: "false", label: "Managed only", detail: "Owner or parent wakes it", icon: GitBranch },
];

const LIFECYCLE = [
  { value: "persistent", label: "Persistent", detail: "Stays alive after runs", icon: Activity },
  { value: "cycle", label: "Cycle", detail: "Repeats on wake", icon: RefreshCw },
  { value: "retire_on_complete", label: "One-shot", detail: "Retires on completion", icon: Archive },
];

const BACKOFF = [
  { value: "exponential", label: "Exponential", detail: "Back off harder each retry", icon: Activity },
  { value: "fixed", label: "Fixed", detail: "Same delay every retry", icon: CalendarClock },
];

const SELF_REPAIR = [
  { value: "false", label: "Off", detail: "Escalate manually", icon: Pause },
  { value: "true", label: "Enabled", detail: "Doctor can repair", icon: Wrench },
];

/** The five trust ceilings — a radio list, because five is too many for a segmented control. */
const TRUST_CEILINGS = [
  { value: "L4", label: "L4 allow", detail: "Autonomous inside policy" },
  { value: "L3", label: "L3 scoped", detail: "Ask on scoped risk" },
  { value: "L2", label: "L2 ask", detail: "Ask before risky work" },
  { value: "L1", label: "L1 gated", detail: "Ask almost always" },
  { value: "L0", label: "L0 deny", detail: "No autonomous action" },
];

/** One labelled text input, on the shared field contract. */
function TextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  description,
  error,
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  description?: string;
  error?: string;
  required?: boolean;
}) {
  return (
    <Field id={id} label={label} description={description} error={error} required={required}>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={INPUT_CLASS}
      />
    </Field>
  );
}

/** One labelled textarea, on the shared field contract. */
function TextAreaField({
  id,
  label,
  value,
  onChange,
  placeholder,
  description,
  rows,
  mono,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  description?: string;
  rows?: number;
  mono?: boolean;
}) {
  return (
    <Field id={id} label={label} description={description}>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows ?? 3}
        className={mono ? `${TEXTAREA_CLASS} font-mono text-xs` : TEXTAREA_CLASS}
      />
    </Field>
  );
}

/**
 * A two- or three-way choice.
 *
 * `Field` wires ONE control to its label; a radiogroup is a GROUP, so the
 * label is a span the group points at with `aria-labelledby` — the pattern
 * `components/v2/automate/standing-form.tsx` already uses. Clicking the label
 * cannot focus a group, and a `<label for>` pointing at a div is a `for` the
 * browser ignores.
 */
function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
  description,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; detail: string; icon: LucideIcon }[];
  description?: string;
}) {
  const labelId = `${id}-label`;
  return (
    <div className="grid gap-field-gap">
      <span id={labelId} className="text-xs font-medium text-ink-primary">
        {label}
      </span>
      <ToggleGroup
        type="single"
        value={value}
        onValueChange={(next) => {
          // Re-clicking the chosen option deselects it; these fields always
          // hold an answer, so an empty value is not one.
          if (next) onChange(next);
        }}
        aria-labelledby={labelId}
      >
        {options.map((option) => {
          const Icon = option.icon;
          return (
            <ToggleGroupItem
              key={option.value}
              value={option.value}
              className="h-auto items-start py-row-gap"
            >
              <Icon className="mt-0.5 shrink-0 text-ink-muted" />
              <span className="grid text-left">
                <span className="font-medium">{option.label}</span>
                <span className="text-[11px] text-ink-muted">{option.detail}</span>
              </span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      {description && <p className="text-xs text-ink-muted">{description}</p>}
    </div>
  );
}

/** A section heading: its name, and the count the form draws with. */
function Section({
  icon: Icon,
  title,
  summary,
  children,
}: {
  icon: LucideIcon;
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-field-gap">
      <div className="flex items-center gap-row-gap">
        <Icon className="size-3.5 shrink-0 text-ink-muted" />
        <h3 className="text-xs font-semibold uppercase tracking-normal text-ink-muted">{title}</h3>
        <span className="ml-auto truncate text-xs text-ink-muted">{summary}</span>
      </div>
      {children}
    </section>
  );
}

/**
 * Create or edit one identity.
 *
 * `profile` is the agent being edited, or null when a new one is being created.
 * The slug is the agent's ADDRESS — immutable, shown but not editable — so an
 * edit carries it in the payload's `ref` and a create carries it in the
 * profile. The dialog owns the draft and makes the write; the caller is told
 * what happened and closes the panel itself.
 */
export function AgentFormDialog({
  open,
  onOpenChange,
  profile,
  onSaved,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The identity being edited, or null when a new one is being created. */
  profile: AgentProfile | null;
  /** The slug that was written, and whether this write created it. */
  onSaved: (slug: string, created: boolean) => void;
  onError: (message: string) => void;
}) {
  const editing = !!profile;
  const uid = React.useId();
  const [draft, setDraft] = React.useState<Record<string, string>>(() =>
    profile ? agentFormDraft(profile) : {},
  );
  const [slug, setSlug] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  // Keyed by the caller, so a new identity is a new mount; this only covers the
  // case where the same dialog is pointed at a different slug in place. The
  // profile OBJECT is deliberately not a dependency: the roster polls, and a
  // dialog that rebuilt its draft on every poll would wipe what the operator
  // was typing.
  React.useEffect(() => {
    if (!open) return;
    setDraft(profile ? agentFormDraft(profile) : {});
    setSlug("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, profile?.slug]);

  function set(key: string, value: string) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  const trimmedSlug = slug.trim();
  const slugValid = editing || slugOk(trimmedSlug);
  const modelIsChain = isChainRef(draft.model || "");
  const counts = rosterFormCounts(draft);
  const contract = agentTaskContractSummary({
    lifecycle: rosterDraftLifecycle(draft),
    tasklist: rosterDraftTasklist(draft),
  });

  async function save() {
    if (!slugValid) return;
    const fields = profileFields(rosterFormInput(draft));
    if (typeof fields === "string") {
      onError(fields);
      return;
    }
    setSubmitting(true);
    try {
      if (profile) {
        await postJSON("/api/agents/edit", { ref: profile.slug, profile: fields });
        onSaved(profile.slug, false);
      } else {
        await postJSON("/api/agents/add", { profile: { slug: trimmedSlug, ...fields } });
        onSaved(trimmedSlug, true);
      }
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          {editing ? (
            <Pencil className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          ) : (
            <Plus className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          )}
          <div className="min-w-0 flex-1">
            <DialogTitle>{editing ? `Edit ${profile?.slug}` : "New agent"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "The slug is the agent's address — permanent, and not editable here. Everything else is."
                : "A named identity with its own soul, model, budget and memory scope. The slug is permanent."}
            </DialogDescription>
          </div>
          <Badge tone={slugValid ? "good" : "warn"}>{slugValid ? "ready" : "needs a slug"}</Badge>
        </DialogHeader>

        <Form onSubmit={() => void save()} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-block">
              <Section icon={IdCard} title="Identity" summary={editing ? profile?.slug ?? "" : "new"}>
                <div className="grid gap-field-gap sm:grid-cols-2">
                  {editing ? (
                    <p className="text-xs text-ink-muted sm:col-span-2">
                      Editing <span className="font-mono text-ink-primary">{profile?.slug}</span> (slug is
                      permanent)
                    </p>
                  ) : (
                    <div className="sm:col-span-2">
                      <TextField
                        id={`${uid}-slug`}
                        label="Agent slug"
                        value={slug}
                        onChange={setSlug}
                        placeholder="e.g. researcher"
                        required
                        description="The agent's permanent handle — lower-case letters, digits, dot, dash or underscore; it cannot be changed later."
                        error={
                          trimmedSlug !== "" && !slugValid
                            ? "use lower-case letters, digits, dot, dash or underscore — and start with a letter or digit"
                            : undefined
                        }
                      />
                    </div>
                  )}

                  <TextField
                    id={`${uid}-name`}
                    label="Agent name"
                    value={draft.name || ""}
                    onChange={(v) => set("name", v)}
                    placeholder="e.g. The Researcher"
                  />

                  {/* The model is a picker, not a text field: the catalog is
                      hundreds of rows, and a model whose provider has no key
                      cannot run. It is not a `Field` — its control is a trigger
                      that opens a second dialog, so the label is a span. */}
                  <div className="grid gap-field-gap">
                    <span className="text-xs font-medium text-ink-primary">Model</span>
                    <div className="flex h-control items-center">
                      <ModelPicker
                        value={draft.model || ""}
                        activeModel="daemon default"
                        onChange={(id) => set("model", id)}
                        allowChains
                        label="Choose the model for this agent"
                      />
                    </div>
                    <p className="text-xs text-ink-muted">
                      {modelIsChain
                        ? `chain is self-contained — fallbacks come from @${chainName(draft.model || "")}`
                        : "Blank uses the daemon's default."}
                    </p>
                  </div>

                  {/* A "@chain" model carries its own fallback ladder, so a
                      per-agent list here would be a value the daemon ignores. */}
                  {modelIsChain ? null : (
                    <TextField
                      id={`${uid}-fallbacks`}
                      label="Fallback models"
                      value={draft.fallbacks || ""}
                      onChange={(v) => set("fallbacks", v)}
                      placeholder="m1, m2"
                      description="Comma-separated, tried in order."
                    />
                  )}

                  <TextField
                    id={`${uid}-task-type`}
                    label="Task type"
                    value={draft.taskType || ""}
                    onChange={(v) => set("taskType", v)}
                    placeholder="e.g. research, code"
                  />
                  <TextField
                    id={`${uid}-max-cost`}
                    label="Max cost per run"
                    value={draft.maxCost || ""}
                    onChange={(v) => set("maxCost", v)}
                    placeholder="e.g. 0.50"
                    description="A dollar amount; blank means no cap."
                  />
                  <TextField
                    id={`${uid}-max-daily`}
                    label="Max cost per day"
                    value={draft.maxDaily || ""}
                    onChange={(v) => set("maxDaily", v)}
                    placeholder="e.g. 5.00"
                    description="A dollar amount; blank means no cap."
                  />
                  <TextField
                    id={`${uid}-memory-scope`}
                    label="Memory scope"
                    value={draft.memoryScope || ""}
                    onChange={(v) => set("memoryScope", v)}
                    placeholder="blank = the slug"
                  />
                  <TextField
                    id={`${uid}-workdir`}
                    label="Workdir"
                    value={draft.workdir || ""}
                    onChange={(v) => set("workdir", v)}
                    placeholder="e.g. research"
                    description="Workspace-relative."
                  />
                  <TextField
                    id={`${uid}-owner`}
                    label="Owner agent"
                    value={draft.ownerAgent || ""}
                    onChange={(v) => set("ownerAgent", v)}
                    placeholder="supervisor slug"
                  />
                  <TextField
                    id={`${uid}-parent`}
                    label="Parent agent"
                    value={draft.parentAgent || ""}
                    onChange={(v) => set("parentAgent", v)}
                    placeholder="leader slug for managed workers"
                  />
                  <TextField
                    id={`${uid}-description`}
                    label="Description"
                    value={draft.description || ""}
                    onChange={(v) => set("description", v)}
                    placeholder="what this agent is for"
                  />
                </div>

                <div className="mt-field-gap grid gap-field-gap sm:grid-cols-2">
                  <ChoiceField
                    id={`${uid}-direct`}
                    label="Direct call policy"
                    value={draft.directCallable || "true"}
                    onChange={(v) => set("directCallable", v)}
                    options={DIRECT_CALL}
                    description="A managed sub-agent needs an owner or a parent."
                  />
                  <ChoiceField
                    id={`${uid}-lifecycle`}
                    label="Agent lifecycle"
                    value={draft.lifecycleMode || "persistent"}
                    onChange={(v) => set("lifecycleMode", v)}
                    options={LIFECYCLE}
                  />
                  <TextField
                    id={`${uid}-max-cycles`}
                    label="Max cycles"
                    value={draft.lifecycleMaxCycles || ""}
                    onChange={(v) => set("lifecycleMaxCycles", v)}
                    placeholder="0 = unlimited"
                    description="A cap turns a persistent agent into a cycling one."
                  />
                </div>

                <div className="mt-field-gap grid gap-field-gap">
                  <span id={`${uid}-ceiling-label`} className="text-xs font-medium text-ink-primary">
                    Trust ceiling
                  </span>
                  <RadioGroup
                    value={draft.trustCeiling || "L4"}
                    onValueChange={(v) => set("trustCeiling", v)}
                    aria-labelledby={`${uid}-ceiling-label`}
                    className="sm:grid-cols-2 lg:grid-cols-5"
                  >
                    {TRUST_CEILINGS.map((ceiling) => (
                      <RadioGroupItem key={ceiling.value} value={ceiling.value} className="items-start">
                        <span className="grid">
                          <span className="font-medium">{ceiling.label}</span>
                          <span className="text-[11px] text-ink-muted">{ceiling.detail}</span>
                        </span>
                      </RadioGroupItem>
                    ))}
                  </RadioGroup>
                </div>
              </Section>

              <Section
                icon={IdCard}
                title="Identity core"
                summary={(draft.soul || "").trim() ? "soul set" : "no soul yet"}
              >
                <TextAreaField
                  id={`${uid}-soul`}
                  label="Agent soul"
                  value={draft.soul || ""}
                  onChange={(v) => set("soul", v)}
                  placeholder="You are Researcher. You dig deep and cite sources."
                  description="Who this agent is."
                />
              </Section>

              <Section
                icon={ListTree}
                title="Standing rules"
                summary={`${counts.instructions} rule${counts.instructions === 1 ? "" : "s"}`}
              >
                <TextAreaField
                  id={`${uid}-instructions`}
                  label="Agent instructions"
                  value={draft.instructions || ""}
                  onChange={(v) => set("instructions", v)}
                  placeholder="One instruction per line"
                  description="Durable operating rules, one per line."
                />
              </Section>

              <Section
                icon={CheckCheck}
                title="Durable tasks"
                summary={`${counts.cycleTasks} cycle · ${counts.totalTasks} total`}
              >
                <div className="grid gap-field-gap sm:grid-cols-2">
                  <TextAreaField
                    id={`${uid}-cycle-tasks`}
                    label="Every-cycle tasks"
                    value={draft.cycleTasks || ""}
                    onChange={(v) => set("cycleTasks", v)}
                    placeholder="One task per line"
                    description="Run again on every cycle."
                  />
                  <TextAreaField
                    id={`${uid}-total-tasks`}
                    label="Total tasklist"
                    value={draft.totalTasks || ""}
                    onChange={(v) => set("totalTasks", v)}
                    placeholder="One task per line"
                    description="Run once across the agent's life."
                  />
                </div>
                {/* Outside every fold on purpose: this is the sentence the
                    operator is agreeing to, and it must not be something they
                    have to go looking for. */}
                <div
                  className="mt-field-gap rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs"
                  aria-label="Task contract preview"
                >
                  <div className="mb-0.5 text-xs font-semibold uppercase tracking-normal text-ink-muted">
                    Task contract
                  </div>
                  <div className="text-ink-secondary">{contract}</div>
                </div>
              </Section>

              <Accordion type="single" collapsible className="rounded-control border border-line-default">
                <AccordionItem value="resilience">
                  <AccordionTrigger>
                    <Wrench className="size-3.5 shrink-0 text-ink-muted" />
                    <span className="min-w-0 flex-1 text-left">Resilience &amp; repair</span>
                    <span className="text-xs font-normal text-ink-muted">retry · health · self-repair</span>
                    <ChevronDown className="size-4 shrink-0 text-ink-muted" />
                  </AccordionTrigger>
                  <AccordionContent className="px-inline">
                    <div className="grid gap-field-gap sm:grid-cols-3">
                      <TextField
                        id={`${uid}-retry-attempts`}
                        label="Retry attempts"
                        value={draft.retryAttempts || ""}
                        onChange={(v) => set("retryAttempts", v)}
                        placeholder="0 = no run retry"
                      />
                      <TextField
                        id={`${uid}-retry-base`}
                        label="Retry base delay"
                        value={draft.retryBaseDelay || ""}
                        onChange={(v) => set("retryBaseDelay", v)}
                        placeholder="e.g. 30"
                        description="Seconds."
                      />
                      <TextField
                        id={`${uid}-retry-max`}
                        label="Retry max delay"
                        value={draft.retryMaxDelay || ""}
                        onChange={(v) => set("retryMaxDelay", v)}
                        placeholder="e.g. 1800"
                        description="Seconds."
                      />
                      <TextField
                        id={`${uid}-retry-on`}
                        label="Retry on"
                        value={draft.retryOn || ""}
                        onChange={(v) => set("retryOn", v)}
                        placeholder="error, timeout"
                        description="Comma-separated."
                      />
                      <TextField
                        id={`${uid}-doctor`}
                        label="Doctor agent"
                        value={draft.healthDoctor || ""}
                        onChange={(v) => set("healthDoctor", v)}
                        placeholder="guardian-doctor"
                      />
                      <TextField
                        id={`${uid}-failure-threshold`}
                        label="Failure threshold"
                        value={draft.healthFailureThreshold || ""}
                        onChange={(v) => set("healthFailureThreshold", v)}
                        placeholder="e.g. 5"
                      />
                      <TextField
                        id={`${uid}-self-repair-attempts`}
                        label="Self-repair attempts"
                        value={draft.selfRepairAttempts || ""}
                        onChange={(v) => set("selfRepairAttempts", v)}
                        placeholder="e.g. 2"
                      />
                      <TextField
                        id={`${uid}-escalate`}
                        label="Escalate to"
                        value={draft.selfRepairEscalate || ""}
                        onChange={(v) => set("selfRepairEscalate", v)}
                        placeholder="owner/agent slug"
                      />
                    </div>
                    <div className="mt-field-gap grid gap-field-gap sm:grid-cols-2">
                      <ChoiceField
                        id={`${uid}-backoff`}
                        label="Retry backoff"
                        value={draft.retryBackoff || "exponential"}
                        onChange={(v) => set("retryBackoff", v)}
                        options={BACKOFF}
                      />
                      <ChoiceField
                        id={`${uid}-self-repair`}
                        label="Self repair"
                        value={draft.selfRepairEnabled || "false"}
                        onChange={(v) => set("selfRepairEnabled", v)}
                        options={SELF_REPAIR}
                      />
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="tools">
                  <AccordionTrigger>
                    <ShieldCheck className="size-3.5 shrink-0 text-ink-muted" />
                    <span className="min-w-0 flex-1 text-left">Tool policy &amp; overrides</span>
                    <span className="text-xs font-normal text-ink-muted">
                      {counts.allow} allow · {counts.deny} deny · {counts.overrides} override
                      {counts.overrides === 1 ? "" : "s"}
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-ink-muted" />
                  </AccordionTrigger>
                  <AccordionContent className="px-inline">
                    <div className="grid gap-field-gap sm:grid-cols-2">
                      <TextAreaField
                        id={`${uid}-tool-allow`}
                        label="Tool allowlist"
                        value={draft.toolAllow || ""}
                        onChange={(v) => set("toolAllow", v)}
                        placeholder="shell, memory, mcp_fake_greet"
                        rows={2}
                      />
                      <TextAreaField
                        id={`${uid}-tool-deny`}
                        label="Tool denylist"
                        value={draft.toolDeny || ""}
                        onChange={(v) => set("toolDeny", v)}
                        placeholder="notify, shell"
                        rows={2}
                      />
                    </div>
                    <div className="mt-field-gap">
                      <TextAreaField
                        id={`${uid}-config-overrides`}
                        label="Agent config overrides"
                        value={draft.configOverrides || ""}
                        onChange={(v) => set("configOverrides", v)}
                        placeholder={"AGEZT_X_MODE=agent-only\nAGEZT_X_BATCH=8"}
                        description="One KEY=value per line."
                        mono
                      />
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
          </DialogBody>

          <DialogFooter>
              <span className="mr-auto text-xs text-ink-muted">
                {slugValid
                  ? editing
                    ? "Saves this identity's profile."
                    : "Creates the identity under the slug above."
                  : "A slug is required."}
              </span>
              <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!slugValid || submitting}
                title={editing ? "Save this agent" : "Create this agent"}
              >
                {submitting ? (
                  <RefreshCw className="size-3.5 animate-spin" />
                ) : editing ? (
                  <Pencil className="size-3.5" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                {editing ? "Save" : "Create agent"}
              </Button>
            </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
