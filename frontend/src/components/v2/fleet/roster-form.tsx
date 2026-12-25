// Make an agent, or change one. Who it is comes first; what most people never touch is in the
// folds. The dialog owns the draft and makes the write.
import * as React from "react";
import { ChevronDown } from "lucide-react";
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
import { Button } from "@/components/ui/v2/button";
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
import { Input } from "@/components/ui/v2/input";
import { count, plain, TRUST_WORDS } from "@/components/v2/fleet/words";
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

const TEXTAREA_CLASS =
  "min-h-[5rem] w-full resize-y rounded-control border border-line-control bg-surface-raised p-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

const DIRECT_CALL = [
  { value: "true", label: "Direct", detail: "You and others can ask it" },
  { value: "false", label: "Managed only", detail: "Only its owner or parent wakes it" },
];

const LIFECYCLE = [
  { value: "persistent", label: "Persistent", detail: "Stays after its work" },
  { value: "cycle", label: "Cycle", detail: "Works in rounds" },
  { value: "retire_on_complete", label: "One-shot", detail: "Retires when it is done" },
];

const BACKOFF = [
  { value: "exponential", label: "Exponential", detail: "Waits longer each time" },
  { value: "fixed", label: "Fixed", detail: "Waits the same each time" },
];

const SELF_REPAIR = [
  { value: "false", label: "Off", detail: "You repair it" },
  { value: "true", label: "Enabled", detail: "A doctor may repair it" },
];

const TRUST_CEILINGS = ["L4", "L3", "L2", "L1", "L0"] as const;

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
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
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

/** Pick one of a few. The label names the group: a `for` cannot point at one. */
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
  options: { value: string; label: string; detail: string }[];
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
          return (
            <ToggleGroupItem
              key={option.value}
              value={option.value}
              className="h-auto items-start border-line-default px-inline py-field-gap data-[state=on]:border-ink-primary"
            >
              <span className="grid text-left">
                <span className="font-medium">{option.label}</span>
                <span className="text-xs text-ink-muted">{option.detail}</span>
              </span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      {description && <p className="text-xs text-ink-muted">{description}</p>}
    </div>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-block">
      <h3 className="text-base font-semibold text-ink-primary">{title}</h3>
      {children}
    </section>
  );
}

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

  // Not keyed on `profile` itself: the roster polls, and that would wipe what is being typed.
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
          <div className="min-w-0 flex-1">
            <DialogTitle>{editing ? `Edit ${profile?.name || profile?.slug}` : "New agent"}</DialogTitle>
            <DialogDescription>
              {editing ? "Changes are used from its next run on." : "A name and a few words about who it is are enough to start."}
            </DialogDescription>
          </div>
        </DialogHeader>

        <Form onSubmit={() => void save()} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-gutter">
            <div className="grid items-start gap-block sm:grid-cols-2">
              {editing ? (
                <p className="text-sm text-ink-muted sm:col-span-2">
                  Its slug is permanent: <code className="font-mono text-xs text-ink-primary">{profile?.slug}</code>
                </p>
              ) : (
<TextField
                        id={`${uid}-slug`}
                        label="Agent slug"
                        value={slug}
                        onChange={setSlug}
                        placeholder="researcher"
                        required
                        description="Its short name in links and commands. It cannot be changed later."
                        error={
                          trimmedSlug !== "" && !slugValid
                            ? "Use lower-case letters, digits, dot, dash or underscore, and start with a letter or digit"
                            : undefined
                        }
                      />
              )}
<TextField
                    id={`${uid}-name`}
                    label="Agent name"
                    value={draft.name || ""}
                    onChange={(v) => set("name", v)}
                    placeholder="The Researcher"
                  />
              <div className="sm:col-span-2">
<TextField
                    id={`${uid}-description`}
                    label="Description"
                    value={draft.description || ""}
                    onChange={(v) => set("description", v)}
                    placeholder="Finds things on the web and compares them"
                  />
              </div>
              <div className="sm:col-span-2">
<TextAreaField
                  id={`${uid}-soul`}
                  label="Agent soul"
                  value={draft.soul || ""}
                  onChange={(v) => set("soul", v)}
                  placeholder="You are Researcher. You dig deep and cite sources."
                  description="Who it is and how it works, in your own words."
                />
              </div>
            </div>

            <Part title="Model and cost">
              <div className="grid items-start gap-block sm:grid-cols-2">
                {/* A picker, not a text field: a model whose provider has no key cannot run. */}
                  <div className="grid gap-field-gap">
                    <span className="text-xs font-medium text-ink-primary">Model</span>
                    <div className="flex h-control items-center">
                      <ModelPicker
                        value={draft.model || ""}
                        activeModel="Default model"
                        onChange={(id) => set("model", id)}
                        allowChains
                        label="Choose the model for this agent"
                      />
                    </div>
                    <p className="text-xs text-ink-muted">
                      {modelIsChain
                        ? `This chain has its own backup models: @${chainName(draft.model || "")}`
                        : "Empty means the default model."}
                    </p>
                  </div>
                {/* A chain has its own list of backups, so a second one would be ignored. */}
                {modelIsChain ? null : (
<TextField
                      id={`${uid}-fallbacks`}
                      label="Fallback models"
                      value={draft.fallbacks || ""}
                      onChange={(v) => set("fallbacks", v)}
                      placeholder="m1, m2"
                      description="Tried in this order when the first one does not answer."
                    />
                )}
<TextField
                    id={`${uid}-max-cost`}
                    label="Max cost per run"
                    value={draft.maxCost || ""}
                    onChange={(v) => set("maxCost", v)}
                    placeholder="0.50"
                    description="In dollars. Empty means no limit."
                  />
<TextField
                    id={`${uid}-max-daily`}
                    label="Max cost per day"
                    value={draft.maxDaily || ""}
                    onChange={(v) => set("maxDaily", v)}
                    placeholder="5.00"
                    description="In dollars. Empty means no limit."
                  />
              </div>
            </Part>

            <Part title="Rules and tasks">
<TextAreaField
                  id={`${uid}-instructions`}
                  label="Agent instructions"
                  value={draft.instructions || ""}
                  onChange={(v) => set("instructions", v)}
                  placeholder="Never answer without a source"
                  description="Rules it always follows, one on each line."
                />
              <div className="grid items-start gap-block sm:grid-cols-2">
<TextAreaField
                    id={`${uid}-cycle-tasks`}
                    label="Every-cycle tasks"
                    value={draft.cycleTasks || ""}
                    onChange={(v) => set("cycleTasks", v)}
                    placeholder="Check the inbox"
                    description="Done again every round, one on each line."
                  />
<TextAreaField
                    id={`${uid}-total-tasks`}
                    label="Total tasklist"
                    value={draft.totalTasks || ""}
                    onChange={(v) => set("totalTasks", v)}
                    placeholder="Write the report"
                    description="Done once, one on each line."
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
                    placeholder="No limit"
                    description="It retires after this many rounds."
                  />
              </div>
              <p aria-label="Task contract preview" role="note" className="text-sm text-ink-muted">
                {plain(contract)}.
              </p>
            </Part>

            <Part title="What it may do">
              <div className="grid gap-field-gap">
                  <span id={`${uid}-ceiling-label`} className="text-xs font-medium text-ink-primary">
                    Trust ceiling
                  </span>
                  <RadioGroup
                    value={draft.trustCeiling || "L4"}
                    onValueChange={(v) => set("trustCeiling", v)}
                    aria-labelledby={`${uid}-ceiling-label`}
                  >
                    {TRUST_CEILINGS.map((level) => (
                      <RadioGroupItem key={level} value={level}>
                        <span className="font-medium">{level}</span> <span className="text-ink-muted">{TRUST_WORDS[level]}</span>
                      </RadioGroupItem>
                    ))}
                  </RadioGroup>
              </div>
<ChoiceField
                    id={`${uid}-direct`}
                    label="Direct call policy"
                    value={draft.directCallable || "true"}
                    onChange={(v) => set("directCallable", v)}
                    options={DIRECT_CALL}
                    description="A managed one needs an owner or a parent."
                  />
            </Part>

              <Accordion type="single" collapsible>
                <AccordionItem value="place">
                  <AccordionTrigger>
                    <span className="min-w-0 flex-1 text-left">Where it belongs</span>
                    <ChevronDown className="size-4 shrink-0 text-ink-muted" />
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="grid items-start gap-block sm:grid-cols-2">
<TextField
                    id={`${uid}-task-type`}
                    label="Task type"
                    value={draft.taskType || ""}
                    onChange={(v) => set("taskType", v)}
                    placeholder="research, code"
                  />
<TextField
                    id={`${uid}-memory-scope`}
                    label="Memory scope"
                    value={draft.memoryScope || ""}
                    onChange={(v) => set("memoryScope", v)}
                    placeholder="The same as its slug"
                  />
<TextField
                    id={`${uid}-workdir`}
                    label="Workdir"
                    value={draft.workdir || ""}
                    onChange={(v) => set("workdir", v)}
                    placeholder="research"
                    description="A folder inside the workspace."
                  />
<TextField
                    id={`${uid}-owner`}
                    label="Owner agent"
                    value={draft.ownerAgent || ""}
                    onChange={(v) => set("ownerAgent", v)}
                    placeholder="owner"
                  />
<TextField
                    id={`${uid}-parent`}
                    label="Parent agent"
                    value={draft.parentAgent || ""}
                    onChange={(v) => set("parentAgent", v)}
                    placeholder="lead"
                  />
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="resilience">
                  <AccordionTrigger>
                    <span className="min-w-0 flex-1 text-left">When it fails</span>
                    <ChevronDown className="size-4 shrink-0 text-ink-muted" />
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="grid items-start gap-block sm:grid-cols-3">
                      <TextField
                        id={`${uid}-retry-attempts`}
                        label="Retry attempts"
                        value={draft.retryAttempts || ""}
                        onChange={(v) => set("retryAttempts", v)}
                        placeholder="0"
                      />
                      <TextField
                        id={`${uid}-retry-base`}
                        label="Retry base delay"
                        value={draft.retryBaseDelay || ""}
                        onChange={(v) => set("retryBaseDelay", v)}
                        placeholder="30"
                        description="Seconds."
                      />
                      <TextField
                        id={`${uid}-retry-max`}
                        label="Retry max delay"
                        value={draft.retryMaxDelay || ""}
                        onChange={(v) => set("retryMaxDelay", v)}
                        placeholder="1800"
                        description="Seconds."
                      />
                      <TextField
                        id={`${uid}-retry-on`}
                        label="Retry on"
                        value={draft.retryOn || ""}
                        onChange={(v) => set("retryOn", v)}
                        placeholder="error, timeout"
                        description="With commas between."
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
                        placeholder="5"
                      />
                      <TextField
                        id={`${uid}-self-repair-attempts`}
                        label="Self-repair attempts"
                        value={draft.selfRepairAttempts || ""}
                        onChange={(v) => set("selfRepairAttempts", v)}
                        placeholder="2"
                      />
                      <TextField
                        id={`${uid}-escalate`}
                        label="Escalate to"
                        value={draft.selfRepairEscalate || ""}
                        onChange={(v) => set("selfRepairEscalate", v)}
                        placeholder="owner"
                      />
                    </div>
                    <div className="mt-block grid items-start gap-block sm:grid-cols-2">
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
                    <span className="min-w-0 flex-1 text-left">Tools and settings</span>
                    <span className="text-xs font-normal text-ink-muted">
                      {[
                        counts.allow > 0 && `${counts.allow} allowed`,
                        counts.deny > 0 && `${counts.deny} forbidden`,
                        counts.overrides > 0 && count(counts.overrides, "setting"),
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-ink-muted" />
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="grid items-start gap-block sm:grid-cols-2">
                      <TextAreaField
                        id={`${uid}-tool-allow`}
                        label="Tool allowlist"
                        value={draft.toolAllow || ""}
                        onChange={(v) => set("toolAllow", v)}
                        placeholder="shell, memory, web.search"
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
                    <div className="mt-block">
                      <TextAreaField
                        id={`${uid}-config-overrides`}
                        label="Agent config overrides"
                        value={draft.configOverrides || ""}
                        onChange={(v) => set("configOverrides", v)}
                        placeholder={"AGEZT_X_MODE=agent-only\nAGEZT_X_BATCH=8"}
                        description="One KEY=value on each line."
                        mono
                      />
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
          </DialogBody>

          <DialogFooter>
              <span className="mr-auto text-xs text-ink-muted">
                {!slugValid && "It needs a slug."}
              </span>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!slugValid || submitting}
              >
                {editing ? "Save" : "Create agent"}
              </Button>
            </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
