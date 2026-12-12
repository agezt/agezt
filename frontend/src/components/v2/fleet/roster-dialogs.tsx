// V2 roster dialogs — retirement and removal, ONE implementation, both shells.
//
// WHY THIS EXISTS
//
// The roster's two confirmations were hand-rolled `role="dialog"` blocks drawn
// INLINE in the page body (`Roster.tsx`, two of the ledger's entries in
// `src/ds.v2.test.ts`): no focus trap, no Escape handling, no scroll lock, no
// focus restore, no portal — a panel that sat in the document flow and was
// dismissed by a Cancel button. A dialog written by hand is a dialog that owns
// all of that itself, and a bug fixed in one of them is not fixed in the other.
//
// So both are Radix Dialogs on the V2 skin, written once, and BOTH shells open
// them: the V2 row (`components/v2/fleet/roster.tsx`) and the legacy page
// (`features/agents/components/Roster.tsx`), which the console still serves
// while the V2 flag is off.
//
// RENDER THEM KEYED BY THE TARGET'S SLUG
//
// Each dialog owns a DRAFT — the retirement reason, the cleanup cascade — that
// is built from what the dialog was opened WITH. A dialog that kept the
// previous identity's cascade would quietly delete the wrong resources, so the
// caller renders it keyed by the slug (and only while a target exists), which
// remounts it for every new identity.
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// Every sentence, threshold and payload comes from `lib/rosterremoval.ts`; this
// file is presentation. The two row CATALOGUES below — the nineteen things
// retirement touches, the eight cleanup toggles and the eleven groups that are
// only ever retained — are the roster's own vocabulary, and they live here
// because the legacy page drew them inline and a second copy would be a second
// opinion about what a removal cleans.
//
// THE WINDOW IS ONE RULE NOW
//
// The legacy page drew "the first eight, then N more" TWICE, once per card
// component, in the same file. It is `ItemWindow` here, once.
import * as React from "react";
import { Archive, Trash2 } from "lucide-react";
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
import { Checkbox } from "@/components/ui/v2/controls";
import { Field } from "@/components/ui/v2/field";
import {
  agentRemovalCascadePreset,
  agentRemovalDecisionSummary,
  agentRemovalImpactSummary,
  agentRemovalPlan,
  agentRemovalToggleItems,
  type AgentRemovalPlanInput,
} from "@/lib/rosterremoval";

const TEXTAREA_CLASS =
  "min-h-[5rem] w-full resize-y rounded-control border border-line-control bg-surface-inset p-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

/** The decision banner's tone, in the V2 status vocabulary. */
const DECISION_TONE: Record<string, string> = {
  bad: "border-status-bad/40 bg-status-bad/10 text-status-bad",
  warn: "border-status-warn/40 bg-status-warn/10 text-status-warn",
  good: "border-status-good/40 bg-status-good/10 text-status-good",
  muted: "border-line-default bg-surface-sunken text-ink-muted",
};

/**
 * A long list inside a small box: the first eight names, then how many it hid.
 *
 * The names are the point — "3 standing orders" without the three slugs is a
 * number the operator has to go and look up elsewhere before they can agree to
 * it.
 */
function ItemWindow({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-field-gap max-h-20 space-y-0.5 overflow-auto rounded-control bg-surface-inset px-field-gap py-1 text-[11px] text-ink-muted">
      {items.slice(0, 8).map((item) => (
        <li key={item} className="truncate" title={item}>
          {item}
        </li>
      ))}
      {items.length > 8 && <li>{items.length - 8} more</li>}
    </ul>
  );
}

/** One impact group: its name, how many, and which ones. Read-only. */
function ImpactList({ label, count, items, note }: { label: string; count: number; items: string[]; note?: string }) {
  return (
    <div className="min-w-0 rounded-control border border-line-subtle bg-surface-sunken p-field-gap text-xs">
      <div className="flex items-center gap-row-gap">
        <span className="font-medium text-ink-primary">{label}</span>
        <span className="ml-auto rounded-control border border-line-default px-field-gap py-0.5 font-mono text-ink-muted">
          {count}
        </span>
      </div>
      {note && <p className="mt-field-gap text-[11px] text-ink-muted">{note}</p>}
      <ItemWindow items={items} />
    </div>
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
  count: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
  items: string[];
  note?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-field-gap rounded-control border border-line-subtle bg-surface-sunken p-field-gap text-xs">
      <div className="flex items-center gap-row-gap">
        <Checkbox
          id={id}
          checked={checked}
          disabled={count === 0}
          onCheckedChange={(next) => onChange(next === true)}
        />
        <label htmlFor={id} className="font-medium text-ink-primary">
          {label}
        </label>
        <span className="ml-auto rounded-control border border-line-default px-field-gap py-0.5 font-mono text-ink-muted">
          {count}
        </span>
      </div>
      {note && <p className="text-[11px] text-ink-muted">{note}</p>}
      <ItemWindow items={items} />
    </div>
  );
}

/**
 * Everything retirement touches, in the words the confirm dialog uses.
 *
 * Nineteen groups, because retirement keeps the identity: memory, skills,
 * config, workspace, workflow references and the audit trail all stay
 * inspectable, and the operator is being asked to accept THAT, not a deletion.
 */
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
      note: "Kept inspectable; not deleted.",
    },
    {
      label: "Authored shared memory",
      count: impact.authoredMemories.length,
      items: impact.authoredMemories,
      note: "Shared brain records are kept unless explicitly removed.",
    },
    {
      label: "Private skills",
      count: impact.skills.length,
      items: impact.skills,
      note: "Kept inspectable; not archived.",
    },
    {
      label: "Agent config",
      count: impact.configs.length,
      items: impact.configs,
      note: "Kept inspectable; remove can delete owned config entries.",
    },
    {
      label: "Workspace",
      count: (impact.workspaces || []).length,
      items: impact.workspaces || [],
      note: "Kept inspectable; remove can delete the agent workdir.",
    },
    {
      label: "Workflow references",
      count: (impact.workflowRefs || []).length,
      items: impact.workflowRefs || [],
      note: "Kept inspectable; workflows are reusable chains, not agent identities.",
    },
    {
      label: "Mailbox / audit history",
      count: (impact.mailboxMessages || []).length,
      items: impact.mailboxMessages || [],
      note: "Kept inspectable with the retired identity.",
    },
    {
      label: "Dependent sub-agent tree",
      count: impact.subagents.length,
      items: impact.subagents,
      note: "Parent/owner links remain; remove can retire the full descendant tree.",
    },
    {
      label: "Sub-agent standing orders",
      count: impact.subagentStanding.length,
      items: impact.subagentStanding,
      note: "Remove can clean these with standing + sub-agent cleanup.",
    },
    {
      label: "Sub-agent schedules",
      count: impact.subagentSchedules.length,
      items: impact.subagentSchedules,
      note: "Remove can clean these with schedule + sub-agent cleanup.",
    },
    {
      label: "Sub-agent private memory",
      count: impact.subagentMemories.length,
      items: impact.subagentMemories,
      note: "Remove can clean these with private memory + sub-agent cleanup.",
    },
    {
      label: "Sub-agent authored shared memory",
      count: impact.subagentAuthoredMemories.length,
      items: impact.subagentAuthoredMemories,
      note: "Remove can clean these with authored shared memory + sub-agent cleanup.",
    },
    {
      label: "Sub-agent skills",
      count: impact.subagentSkills.length,
      items: impact.subagentSkills,
      note: "Remove can clean these with private skills + sub-agent cleanup.",
    },
    {
      label: "Sub-agent config",
      count: impact.subagentConfigs.length,
      items: impact.subagentConfigs,
      note: "Remove can clean these with agent config + sub-agent cleanup.",
    },
    {
      label: "Sub-agent workspace",
      count: (impact.subagentWorkspaces || []).length,
      items: impact.subagentWorkspaces || [],
      note: "Remove can clean these with workspace + sub-agent cleanup.",
    },
    {
      label: "Sub-agent workflow references",
      count: (impact.subagentWorkflowRefs || []).length,
      items: impact.subagentWorkflowRefs || [],
      note: "Kept with workflow graphs; inspect before removing the identity tree.",
    },
    {
      label: "Sub-agent mailbox / audit history",
      count: (impact.subagentMailboxMessages || []).length,
      items: impact.subagentMailboxMessages || [],
      note: "Kept inspectable with the dependent retired identities.",
    },
  ];
}

/**
 * Retire an identity to the graveyard.
 *
 * Retirement is REVERSIBLE — the profile, its memory and its audit trail stay
 * where they are — so the dialog's job is to name what the identity is bound to
 * before the operator pauses it, not to ask for a deletion.
 */
export function RetireAgentDialog({
  open,
  onOpenChange,
  slug,
  impact,
  impactErr,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  /** What this identity is bound to — `agentImpactInput`'s answer. */
  impact: Omit<AgentRemovalPlanInput, "cascade">;
  /** The impact read's own failure: the dialog then says what it could not see. */
  impactErr?: string | null;
  busy?: boolean;
  /** The trimmed reason, or "" when the operator gave none. */
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = React.useState("");
  // Keyed by the caller, so a new identity is a new mount; this only covers the
  // case where the same dialog is pointed at a different slug in place.
  React.useEffect(() => {
    setReason("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Only the groups this identity actually has. The legacy page drew all
  // nineteen whenever ANY of them was non-empty — fourteen boxes reading "0"
  // around the two that carried news.
  const rows = retireImpactRows(impact).filter((row) => row.count > 0);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const reasonId = `roster-retire-reason-${slug}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <Archive className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <DialogTitle>Retire {slug} to the graveyard</DialogTitle>
            <DialogDescription>
              The profile stays recoverable, but the agent is paused and excluded from delegation until revived.
            </DialogDescription>
          </div>
          {total > 0 && <Badge tone="warn">{total} bound</Badge>}
        </DialogHeader>

        <DialogBody className="space-y-block">
          {impactErr ? (
            <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
              The impact could not be read ({impactErr}) — this retirement proceeds without the list of what it is
              bound to. The daemon&apos;s own answer decides what is retired.
            </p>
          ) : null}

          {rows.length > 0 && (
            <section className="space-y-field-gap">
              <h3 className="text-xs font-medium text-status-warn">Retirement impact</h3>
              <div className="grid gap-field-gap md:grid-cols-2">
                {rows.map((row) => (
                  <ImpactList key={row.label} label={row.label} count={row.count} items={row.items} note={row.note} />
                ))}
              </div>
            </section>
          )}

          <Field
            id={reasonId}
            label="Retirement reason"
            description="Recorded with the identity, and shown on its roster row while it is retired."
          >
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="why this identity is being retired"
              className={TEXTAREA_CLASS}
            />
          </Field>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() => onConfirm(reason.trim())}
            title="Retire this identity"
          >
            <Archive className="size-3.5" />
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
  const tree = includesSubagents ? "Includes dependent sub-agent tree " : "";
  return [
    {
      key: "standing",
      label: "Standing orders",
      count: toggles.standing.length,
      items: toggles.standing,
      note: includesSubagents ? "Includes dependent sub-agent tree standing orders." : "Only this identity's own.",
    },
    {
      key: "schedules",
      label: "Schedules",
      count: toggles.schedules.length,
      items: toggles.schedules,
      note: includesSubagents ? "Includes dependent sub-agent tree schedules." : "Only this identity's own.",
    },
    {
      key: "memory",
      label: "Private memory",
      count: toggles.memory.length,
      items: toggles.memory,
      note: includesSubagents
        ? "Includes dependent sub-agent tree private memory."
        : "Only this agent's private scope.",
    },
    {
      key: "authored_memory",
      label: "Authored shared memory",
      count: toggles.authoredMemory.length,
      items: toggles.authoredMemory,
      note: includesSubagents
        ? "Includes dependent sub-agent tree authored shared memory; off by default."
        : "Shared brain records this agent wrote; off by default.",
    },
    {
      key: "skills",
      label: "Private skills",
      count: toggles.skills.length,
      items: toggles.skills,
      note: `${tree}${includesSubagents ? "private skills; shared skills are kept." : "Shared skills are kept."}`,
    },
    {
      key: "config",
      label: "Agent config",
      count: toggles.configs.length,
      items: toggles.configs,
      note: includesSubagents
        ? "Includes dependent sub-agent tree config; shared config entries stay with removed agents pruned from access lists."
        : "Owned config entries are deleted; shared config entries stay, with this agent pruned from access lists.",
    },
    {
      key: "workspace",
      label: "Workspace",
      count: toggles.workspaces.length,
      items: toggles.workspaces,
      note: includesSubagents
        ? "Includes dependent sub-agent tree workdirs under the workspace root."
        : "Deletes only this agent's workspace-relative workdir.",
    },
    {
      key: "subagents",
      label: "Dependent sub-agent tree",
      count: input.subagents.length,
      items: input.subagents,
      note: "Retired, not deleted, so identity and logs remain inspectable.",
    },
  ];
}

/** The groups removal NEVER cleans, and the ones a toggle pair only sometimes does. */
function removeRetainedRows(
  input: Omit<AgentRemovalPlanInput, "cascade">,
): { label: string; count: number; items: string[]; note: string }[] {
  return [
    {
      label: "Sub-agent standing orders",
      count: input.subagentStanding.length,
      items: input.subagentStanding,
      note: "Cleaned when Standing orders and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Sub-agent schedules",
      count: input.subagentSchedules.length,
      items: input.subagentSchedules,
      note: "Cleaned when Schedules and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Sub-agent private memory",
      count: input.subagentMemories.length,
      items: input.subagentMemories,
      note: "Cleaned when Private memory and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Sub-agent authored shared memory",
      count: input.subagentAuthoredMemories.length,
      items: input.subagentAuthoredMemories,
      note: "Cleaned when Authored shared memory and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Sub-agent skills",
      count: input.subagentSkills.length,
      items: input.subagentSkills,
      note: "Cleaned when Private skills and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Sub-agent config",
      count: input.subagentConfigs.length,
      items: input.subagentConfigs,
      note: "Cleaned when Agent config and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Sub-agent workspace",
      count: (input.subagentWorkspaces || []).length,
      items: input.subagentWorkspaces || [],
      note: "Cleaned when Workspace and Dependent sub-agent tree are both selected.",
    },
    {
      label: "Workflow references",
      count: (input.workflowRefs || []).length,
      items: input.workflowRefs || [],
      note: "Retained; workflows are reusable operator-owned chains, not agent identities.",
    },
    {
      label: "Sub-agent workflow references",
      count: (input.subagentWorkflowRefs || []).length,
      items: input.subagentWorkflowRefs || [],
      note: "Retained with the workflow graph; inspect before deleting this identity tree.",
    },
    {
      label: "Mailbox / audit history",
      count: (input.mailboxMessages || []).length,
      items: input.mailboxMessages || [],
      note: "Retained for inspection; board retention controls aging.",
    },
    {
      label: "Sub-agent mailbox / audit history",
      count: (input.subagentMailboxMessages || []).length,
      items: input.subagentMailboxMessages || [],
      note: "Retained with the retired dependent identities.",
    },
  ];
}

/**
 * Delete an identity, choosing what goes with it.
 *
 * The dialog owns the cascade draft: the operator's answer IS the payload, so
 * it is built here and handed to `onConfirm` rather than being read back out of
 * a caller's state that a re-render could have replaced.
 */
export function RemoveAgentDialog({
  open,
  onOpenChange,
  slug,
  input,
  impactErr,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  /** The impact AND the cascade the dialog opens with (`agentRemovalDefaultCascade`). */
  input: AgentRemovalPlanInput;
  impactErr?: string | null;
  busy?: boolean;
  onConfirm: (cascade: AgentRemovalPlanInput["cascade"]) => void;
}) {
  const [cascade, setCascade] = React.useState(input.cascade);
  // Keyed by the caller; see the file header. A different slug in place still
  // rebuilds the draft.
  React.useEffect(() => {
    setCascade(input.cascade);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const plan = agentRemovalPlan({ ...input, cascade });
  const decision = agentRemovalDecisionSummary(plan);
  const includesSubagents = !!cascade.subagents;
  const cascadeRows = removeCascadeRows(input, includesSubagents);
  const retainedRows = removeRetainedRows(input);
  const set = (key: keyof AgentRemovalPlanInput["cascade"], value: boolean) =>
    setCascade((c) => ({ ...c, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <Trash2 className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <DialogTitle>Remove {slug}</DialogTitle>
            <DialogDescription>
              This deletes the identity profile. Select which private/owned resources should be cleaned up with it.
            </DialogDescription>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          {impactErr ? (
            <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
              The impact could not be read ({impactErr}) — the counts below are not the daemon&apos;s answer, and
              nothing is selected for cleanup. The removal itself is still authoritative.
            </p>
          ) : null}

          <div className={`rounded-control border px-inline py-field-gap text-xs ${DECISION_TONE[decision.tone]}`}>
            <div className="font-medium">{decision.label}</div>
            <div className="mt-field-gap text-ink-muted">{decision.detail}</div>
          </div>

          <div className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
            <span className="mr-auto">Cleanup preset</span>
            <Button variant="ghost" size="sm" onClick={() => setCascade(agentRemovalCascadePreset("clean_all"))}>
              Clean all
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setCascade(agentRemovalCascadePreset("keep_all"))}>
              Keep all
            </Button>
          </div>

          <div className="grid gap-field-gap md:grid-cols-2">
            {cascadeRows.map((row) => (
              <CascadeOption
                key={row.key}
                id={`roster-cascade-${slug}-${row.key}`}
                label={row.label}
                count={row.count}
                checked={!!cascade[row.key as keyof AgentRemovalPlanInput["cascade"]]}
                onChange={(next) => set(row.key as keyof AgentRemovalPlanInput["cascade"], next)}
                items={row.items}
                note={row.note}
              />
            ))}
            {retainedRows.map((row) => (
              <ImpactList key={row.label} label={row.label} count={row.count} items={row.items} note={row.note} />
            ))}
          </div>

          <div className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
            <div className={`mb-field-gap font-medium ${plan.blockedBySubagents ? "text-status-bad" : "text-ink-primary"}`}>
              {agentRemovalImpactSummary(plan)}
            </div>
            Remove plan: delete identity
            {plan.cleanupPlan.length > 0
              ? `; clean ${plan.cleanupPlan.join(", ")}`
              : "; no dependent cleanup selected"}
            {plan.keepPlan.length > 0 ? `; keep ${plan.keepPlan.join(", ")}` : ""}
            {plan.blockedBySubagents ? (
              <span className="block pt-field-gap font-medium text-status-bad">
                Dependent sub-agent tree must be retired with this removal before the identity can be deleted.
              </span>
            ) : null}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={busy || plan.blockedBySubagents}
            onClick={() => onConfirm(cascade)}
            title={plan.blockedBySubagents ? "Dependent sub-agent tree must be selected for cleanup first" : "Remove identity"}
          >
            <Trash2 className="size-3.5" />
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
