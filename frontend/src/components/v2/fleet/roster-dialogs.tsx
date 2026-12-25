// Retire an agent, or remove it for good. Each owns a draft, the reason or what goes with it, so
// render them keyed by the slug: a draft that outlives its agent would delete the wrong things.
import * as React from "react";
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
import { Checkbox } from "@/components/ui/v2/controls";
import { Field } from "@/components/ui/v2/field";
import {
  agentRemovalCascadePreset,
  agentRemovalPlan,
  agentRemovalToggleItems,
  type AgentRemovalPlanInput,
} from "@/lib/rosterremoval";

const TEXTAREA_CLASS =
  "min-h-[5rem] w-full resize-y rounded-control border border-line-control bg-surface-raised p-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

function ItemWindow({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <p className="break-words text-ink-secondary">
      {items.slice(0, 8).join(", ")}
      {items.length > 8 && ` and ${items.length - 8} more`}
    </p>
  );
}

/** One impact group: its name, how many, and which ones. Read-only. */
function ImpactList({ label, count, items, note }: { label: string; count: number; items: string[]; note?: string }) {
  return (
    <li className="min-w-0 py-field-gap text-sm">
      <p className="flex justify-between gap-inline font-medium text-ink-primary">
        {label} <span className="font-normal tabular-nums text-ink-muted">{count}</span>
      </p>
      <ItemWindow items={items} />
      {note && <p className="text-ink-muted">{note}</p>}
    </li>
  );
}

/** One cleanup toggle: the group it would delete, and which items that means. */
function CascadeOption({
  id,
  label,
  count,
  checked,
  onChange,
  items,
  note,
}: {
  id: string;
  label: string;
  /** Null when it could not be read: the box can still be ticked. */
  count: number | null;
  checked: boolean;
  onChange: (checked: boolean) => void;
  items: string[];
  note?: string;
}) {
  return (
    <li className="flex min-w-0 items-start gap-inline py-field-gap text-sm">
      <Checkbox
        id={id}
        checked={checked}
        disabled={count === 0}
        onCheckedChange={(next) => onChange(next === true)}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <p className="flex justify-between gap-inline font-medium text-ink-primary">
          <label htmlFor={id}>{label}</label>
          <span className="font-normal tabular-nums text-ink-muted">{count ?? "not known"}</span>
        </p>
        <ItemWindow items={items} />
        {note && count !== 0 && <p className="text-ink-muted">{note}</p>}
      </div>
    </li>
  );
}

/** Everything it is bound to. Retiring keeps all of it. */
function retireImpactRows(
  impact: Omit<AgentRemovalPlanInput, "cascade">,
): { label: string; count: number; items: string[]; note?: string }[] {
  return [
    { label: "Standing orders", count: impact.standing.length, items: impact.standing },
    { label: "Schedules", count: impact.schedules.length, items: impact.schedules },
    {
      label: "Private memory",
      count: impact.memories.length,
      items: impact.memories,
      note: "It is kept.",
    },
    {
      label: "Shared memory it wrote",
      count: impact.authoredMemories.length,
      items: impact.authoredMemories,
      note: "What it wrote for everyone is kept.",
    },
    {
      label: "Private skills",
      count: impact.skills.length,
      items: impact.skills,
      note: "They are kept.",
    },
    {
      label: "Settings",
      count: impact.configs.length,
      items: impact.configs,
      note: "They are kept.",
    },
    {
      label: "Work folder",
      count: (impact.workspaces || []).length,
      items: impact.workspaces || [],
      note: "It is kept.",
    },
    {
      label: "Workflows that use it",
      count: (impact.workflowRefs || []).length,
      items: impact.workflowRefs || [],
      note: "The workflows stay as they are.",
    },
    {
      label: "Messages",
      count: (impact.mailboxMessages || []).length,
      items: impact.mailboxMessages || [],
      note: "It is kept.",
    },
    {
      label: "Its helpers",
      count: impact.subagents.length,
      items: impact.subagents,
      note: "They still belong to it.",
    },
    {
      label: "Standing orders of its helpers",
      count: impact.subagentStanding.length,
      items: impact.subagentStanding,
      note: "They are kept.",
    },
    {
      label: "Schedules of its helpers",
      count: impact.subagentSchedules.length,
      items: impact.subagentSchedules,
      note: "They are kept.",
    },
    {
      label: "Private memory of its helpers",
      count: impact.subagentMemories.length,
      items: impact.subagentMemories,
      note: "They are kept.",
    },
    {
      label: "Shared memory its helpers wrote",
      count: impact.subagentAuthoredMemories.length,
      items: impact.subagentAuthoredMemories,
      note: "They are kept.",
    },
    {
      label: "Skills of its helpers",
      count: impact.subagentSkills.length,
      items: impact.subagentSkills,
      note: "They are kept.",
    },
    {
      label: "Settings of its helpers",
      count: impact.subagentConfigs.length,
      items: impact.subagentConfigs,
      note: "They are kept.",
    },
    {
      label: "Work folders of its helpers",
      count: (impact.subagentWorkspaces || []).length,
      items: impact.subagentWorkspaces || [],
      note: "They are kept.",
    },
    {
      label: "Workflows that use its helpers",
      count: (impact.subagentWorkflowRefs || []).length,
      items: impact.subagentWorkflowRefs || [],
      note: "The workflows stay as they are.",
    },
    {
      label: "Messages of its helpers",
      count: (impact.subagentMailboxMessages || []).length,
      items: impact.subagentMailboxMessages || [],
      note: "It is kept.",
    },
  ];
}

export function RetireAgentDialog({
  open,
  onOpenChange,
  slug,
  name = slug,
  impact,
  impactErr,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  name?: string;
  /** What this identity is bound to — `agentImpactInput`'s answer. */
  impact: Omit<AgentRemovalPlanInput, "cascade">;
  /** The impact read's own failure: the dialog then says what it could not see. */
  impactErr?: string | null;
  busy?: boolean;
  /** The trimmed reason, or "" when the operator gave none. */
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = React.useState("");
  React.useEffect(() => {
    setReason("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const rows = retireImpactRows(impact).filter((row) => row.count > 0);
  const reasonId = `roster-retire-reason-${slug}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Retire {name}</DialogTitle>
            <DialogDescription>
              It stops working, and nobody can wake it. You can bring it back at any time.
            </DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          {impactErr ? (
            <p role="alert" className="text-sm text-status-bad">
              What it is bound to could not be read: {impactErr}. You can still retire it.
            </p>
          ) : null}

          {rows.length > 0 && (
            <section>
              <h3 className="text-base font-semibold text-ink-primary">What it is bound to</h3>
              <ul className="divide-y divide-line-subtle">
                {rows.map((row) => (
                  <ImpactList key={row.label} label={row.label} count={row.count} items={row.items} note={row.note} />
                ))}
              </ul>
            </section>
          )}

          <Field
            id={reasonId}
            label="Why"
            description="Shown beside its name while it is retired."
          >
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Replaced by another agent"
              className={TEXTAREA_CLASS}
            />
          </Field>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => onConfirm(reason.trim())}
          >
            Retire
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The cleanup toggles, in the order the dialog draws them, with the items each
 * one would clean once the sub-agent tree is counted.
 */
function removeCascadeRows(
  input: Omit<AgentRemovalPlanInput, "cascade">,
  includesSubagents: boolean,
): {
  key: string;
  label: string;
  count: number;
  items: string[];
  note: string;
}[] {
  const toggles = agentRemovalToggleItems(input, includesSubagents);
  return [
    {
      key: "standing",
      label: "Standing orders",
      count: toggles.standing.length,
      items: toggles.standing,
      note: includesSubagents ? "With those of its helpers." : "Only its own.",
    },
    {
      key: "schedules",
      label: "Schedules",
      count: toggles.schedules.length,
      items: toggles.schedules,
      note: includesSubagents ? "With those of its helpers." : "Only its own.",
    },
    {
      key: "memory",
      label: "Private memory",
      count: toggles.memory.length,
      items: toggles.memory,
      note: includesSubagents
        ? "With that of its helpers."
        : "Only what it kept for itself.",
    },
    {
      key: "authored_memory",
      label: "Shared memory it wrote",
      count: toggles.authoredMemory.length,
      items: toggles.authoredMemory,
      note: includesSubagents
        ? "What it and its helpers wrote for everyone."
        : "What it wrote for everyone.",
    },
    {
      key: "skills",
      label: "Private skills",
      count: toggles.skills.length,
      items: toggles.skills,
      note: includesSubagents ? "With those of its helpers. Shared skills are kept." : "Shared skills are kept.",
    },
    {
      key: "config",
      label: "Settings",
      count: toggles.configs.length,
      items: toggles.configs,
      note: includesSubagents
        ? "With those of its helpers. Shared settings stay, without these agents."
        : "Shared settings stay, without this agent.",
    },
    {
      key: "workspace",
      label: "Work folder",
      count: toggles.workspaces.length,
      items: toggles.workspaces,
      note: includesSubagents
        ? "With the folders of its helpers."
        : "Only its own folder.",
    },
    {
      key: "subagents",
      label: "Its helpers",
      count: input.subagents.length,
      items: input.subagents,
      note: "They are retired, not deleted.",
    },
  ];
}

/** The groups removal NEVER cleans, and the ones a toggle pair only sometimes does. */
function removeRetainedRows(
  input: Omit<AgentRemovalPlanInput, "cascade">,
): { label: string; count: number; items: string[]; note: string }[] {
  return [
    {
      label: "Standing orders of its helpers",
      count: input.subagentStanding.length,
      items: input.subagentStanding,
      note: "Removed when both “Standing orders” and “Its helpers” are ticked.",
    },
    {
      label: "Schedules of its helpers",
      count: input.subagentSchedules.length,
      items: input.subagentSchedules,
      note: "Removed when both “Schedules” and “Its helpers” are ticked.",
    },
    {
      label: "Private memory of its helpers",
      count: input.subagentMemories.length,
      items: input.subagentMemories,
      note: "Removed when both “Private memory” and “Its helpers” are ticked.",
    },
    {
      label: "Shared memory its helpers wrote",
      count: input.subagentAuthoredMemories.length,
      items: input.subagentAuthoredMemories,
      note: "Removed when both “Shared memory it wrote” and “Its helpers” are ticked.",
    },
    {
      label: "Skills of its helpers",
      count: input.subagentSkills.length,
      items: input.subagentSkills,
      note: "Removed when both “Private skills” and “Its helpers” are ticked.",
    },
    {
      label: "Settings of its helpers",
      count: input.subagentConfigs.length,
      items: input.subagentConfigs,
      note: "Removed when both “Settings” and “Its helpers” are ticked.",
    },
    {
      label: "Work folders of its helpers",
      count: (input.subagentWorkspaces || []).length,
      items: input.subagentWorkspaces || [],
      note: "Removed when both “Work folder” and “Its helpers” are ticked.",
    },
    {
      label: "Workflows that use it",
      count: (input.workflowRefs || []).length,
      items: input.workflowRefs || [],
      note: "The workflows stay as they are.",
    },
    {
      label: "Workflows that use its helpers",
      count: (input.subagentWorkflowRefs || []).length,
      items: input.subagentWorkflowRefs || [],
      note: "The workflows stay as they are.",
    },
    {
      label: "Messages",
      count: (input.mailboxMessages || []).length,
      items: input.mailboxMessages || [],
      note: "It is kept on the board.",
    },
    {
      label: "Messages of its helpers",
      count: (input.subagentMailboxMessages || []).length,
      items: input.subagentMailboxMessages || [],
      note: "It is kept.",
    },
  ];
}

export function RemoveAgentDialog({
  open,
  onOpenChange,
  slug,
  name = slug,
  input,
  impactErr,
  onReload,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  name?: string;
  /** The impact AND the cascade the dialog opens with (`agentRemovalDefaultCascade`). */
  input: AgentRemovalPlanInput;
  impactErr?: string | null;
  /** Read the impact again after it failed. */
  onReload?: () => void;
  busy?: boolean;
  onConfirm: (cascade: AgentRemovalPlanInput["cascade"]) => void;
}) {
  const [cascade, setCascade] = React.useState(input.cascade);
  React.useEffect(() => {
    setCascade(input.cascade);
  }, [slug, input]);

  const plan = agentRemovalPlan({ ...input, cascade });
  const includesSubagents = !!cascade.subagents;
  // A group with nothing in it is left out, but only when the daemon said so.
  const cascadeRows = removeCascadeRows(input, includesSubagents).filter((row) => impactErr || row.count > 0);
  const ticksUnknown = !!impactErr && Object.values(cascade).some(Boolean);
  const retainedRows = removeRetainedRows(input).filter((row) => row.count > 0);
  const set = (key: keyof AgentRemovalPlanInput["cascade"], value: boolean) =>
    setCascade((c) => ({ ...c, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Remove {name}</DialogTitle>
            <DialogDescription>
              This deletes the agent, and it cannot be undone. Tick what should be deleted with it.
            </DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          {impactErr ? (
            <div role="alert" className="flex flex-wrap items-center gap-inline">
              <p className="min-w-0 flex-1 basis-64 text-sm text-status-bad">
                What it is bound to could not be read: {impactErr}.
              </p>
              {onReload && (
                <Button variant="secondary" size="sm" onClick={onReload}>
                  Try again
                </Button>
              )}
            </div>
          ) : null}

          <p className={plan.blockedBySubagents ? "text-sm text-status-bad" : "text-sm text-ink-secondary"} role="status">
            {plan.blockedBySubagents
              ? "It still has helpers. Tick “Its helpers” to retire them, or it cannot be removed."
              : ticksUnknown
              ? "Deletes the agent, and what it has of the things you ticked."
              : `Deletes the agent${plan.cleanupPlan.length > 0 ? ` and ${plan.cleanupPlan.join(", ")}` : " and nothing else"}.${
                  plan.keepPlan.length > 0 ? ` Keeps ${plan.keepPlan.join(", ")}.` : ""
                }`}
          </p>

          {cascadeRows.length > 0 && <div>
            <div className="flex flex-wrap items-center gap-field-gap">
              <h3 className="mr-auto text-base font-semibold text-ink-primary">Delete with it</h3>
              <Button variant="ghost" size="sm" onClick={() => setCascade(agentRemovalCascadePreset("clean_all"))}>
                Clean all
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setCascade(agentRemovalCascadePreset("keep_all"))}>
                Keep all
              </Button>
            </div>
            <ul className="divide-y divide-line-subtle">
              {cascadeRows.map((row) => (
                <CascadeOption
                  key={row.key}
                  id={`roster-cascade-${slug}-${row.key}`}
                  label={row.label}
                  count={impactErr ? null : row.count}
                  checked={!!cascade[row.key as keyof AgentRemovalPlanInput["cascade"]]}
                  onChange={(next) => set(row.key as keyof AgentRemovalPlanInput["cascade"], next)}
                  items={row.items}
                  note={row.note}
                />
              ))}
            </ul>
          </div>}

          {retainedRows.length > 0 && (
            <div>
              <h3 className="text-base font-semibold text-ink-primary">Also bound to it</h3>
              <ul className="divide-y divide-line-subtle">
                {retainedRows.map((row) => (
                  <ImpactList key={row.label} label={row.label} count={row.count} items={row.items} note={row.note} />
                ))}
              </ul>
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy || plan.blockedBySubagents}
            onClick={() => onConfirm(cascade)}
          >
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
