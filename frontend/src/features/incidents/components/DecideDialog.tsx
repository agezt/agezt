// The two decisions about a repair that need more than a click: who takes it over, or which
// models the agent gets. What is written as a note goes along with either.
import { RadioGroup, RadioGroupItem } from "@/components/ui/v2/controls";
import { Badge, Button } from "@/components/ui/v2/button";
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
import { ViewTabPanel, ViewTabs } from "@/components/ui/v2/tabs";
import { Face } from "@/components/Face";
import { ModelPicker } from "@/components/v2/model-picker";
import { agentSigns, count } from "@/components/v2/fleet/words";
import type { Agents } from "@/components/v2/observe/people";
import { summarizeAgentRuntimeStatus } from "@/lib/agentdetail";
import type { AgentProfile } from "@/lib/agentshared";
import type {
  IncidentDelegateCandidate,
  IncidentForceChainPreview,
  IncidentForcePreset,
} from "@/lib/incidents";

export const TEXTAREA =
  "w-full rounded-control border border-line-control bg-surface-raised px-inline py-field-gap text-sm text-ink-primary outline-none transition-colors placeholder:text-ink-muted hover:border-line-strong focus-visible:ring-2 focus-visible:ring-focus-ring";

export type Decision = "delegate" | "force";

/** Models in the order they are tried: "a, then b". */
export const inOrder = (models: string[]) => models.join(", then ");

export function DecideDialog({
  mode,
  onMode,
  onClose,
  who,
  agents,
  profiles,
  candidates,
  delegateTo,
  onDelegateTo,
  delegateProblem,
  waitingRequests,
  taskType,
  taskTypeHint,
  onTaskType,
  chainText,
  onChainText,
  preview,
  presets,
  onPreset,
  note,
  onNote,
  busy,
  error,
  onDelegate,
  onForce,
}: {
  mode: Decision;
  onMode: (mode: Decision) => void;
  onClose: () => void;
  /** The name of the agent being repaired. */
  who: string;
  agents: Agents;
  profiles: AgentProfile[];
  candidates: IncidentDelegateCandidate[];
  delegateTo: string;
  onDelegateTo: (slug: string) => void;
  /** Why the chosen agent cannot take it, or undefined when it can. */
  delegateProblem?: string;
  /** Requests for help that already wait for the chosen agent. */
  waitingRequests: number;
  taskType: string;
  taskTypeHint: string;
  onTaskType: (v: string) => void;
  chainText: string;
  onChainText: (v: string) => void;
  preview: IncidentForceChainPreview;
  presets: (IncidentForcePreset & { preview: IncidentForceChainPreview })[];
  onPreset: (preset: IncidentForcePreset) => void;
  note: string;
  onNote: (v: string) => void;
  busy: boolean;
  /** Why the daemon refused the last try. */
  error: string | null;
  onDelegate: () => void;
  onForce: () => void;
}) {
  const able = candidates.filter((c) => c.valid);
  const unable = candidates.filter((c) => !c.valid);
  const chosen = able.find((c) => c.slug === delegateTo);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg" className="max-w-2xl">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Decide about {who}</DialogTitle>
            <DialogDescription>Hand the repair to another agent, or give {who} other models.</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <ViewTabs
            label="What to do"
            value={mode}
            onValueChange={(id) => onMode(id as Decision)}
            items={[
              { id: "delegate", label: "Hand it over" },
              { id: "force", label: "Choose other models" },
            ]}
          >
            <ViewTabPanel value="delegate" className="pt-block">
              {able.length === 0 ? (
                <p className="text-sm text-ink-secondary">No other agent can take this over.</p>
              ) : (
                <RadioGroup
                  aria-label="Who takes it over"
                  value={delegateTo}
                  onValueChange={onDelegateTo}
                  className="max-h-72 overflow-y-auto pr-field-gap"
                >
                  {able.map((c) => (
                    <Candidate key={c.slug} candidate={c} profile={profiles.find((p) => p.slug === c.slug)} agents={agents} />
                  ))}
                </RadioGroup>
              )}
              {chosen && waitingRequests > 0 && (
                <p className="pt-field-gap text-sm text-ink-muted">
                  {agents.name(chosen.slug)} already has {count(waitingRequests, "request")} for help to answer.
                </p>
              )}
              {delegateTo && !chosen && delegateProblem && (
                <p role="alert" className="pt-field-gap text-sm text-status-bad">
                  {agents.name(delegateTo)} cannot take it over. {delegateProblem}.
                </p>
              )}
              {unable.length > 0 && (
                <details className="pt-field-gap text-sm text-ink-muted">
                  <summary className="cursor-pointer">{count(unable.length, "agent")} cannot take it over</summary>
                  <ul className="pt-field-gap">
                    {unable.map((c) => (
                      <li key={c.slug} className="break-words">
                        {agents.name(c.slug)}: {c.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </ViewTabPanel>
            <ViewTabPanel value="force" className="grid gap-block pt-block">
              <Field id="repair-task" label="Kind of work" description="The models are used for this kind of work, by every agent that does it.">
                <Input value={taskType} onChange={(e) => onTaskType(e.target.value)} placeholder={taskTypeHint} autoComplete="off" />
              </Field>
              <Field
                id="repair-models"
                label="Models, one on each line"
                description="The first is used. The next one stands in when it fails."
                error={chainText.trim() && !preview.valid ? preview.reason : undefined}
              >
                <textarea value={chainText} onChange={(e) => onChainText(e.target.value)} rows={3} className={TEXTAREA} />
              </Field>
              <div>
                <ModelPicker
                  value=""
                  activeModel="Add a model"
                  label="Add a model"
                  onChange={(id) => id && onChainText([chainText.trim(), id].filter(Boolean).join("\n"))}
                />
              </div>
              {preview.currentChain.length > 0 && (
                <p className="break-words text-sm text-ink-muted">These failed: {inOrder(preview.currentChain)}.</p>
              )}
              {preview.valid && (preview.added.length > 0 || preview.removed.length > 0) && (
                <p className="break-words text-sm text-ink-secondary">
                  {[
                    preview.added.length > 0 && `New: ${preview.added.join(", ")}.`,
                    preview.removed.length > 0 && `No longer used: ${preview.removed.join(", ")}.`,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </p>
              )}
              {presets.length > 0 && (
                <div className="grid gap-field-gap">
                  <p className="text-sm font-medium text-ink-primary">Chosen before</p>
                  <ul className="grid gap-field-gap">
                    {presets.map((p) => (
                      <li key={p.key} className="flex flex-wrap items-center justify-between gap-field-gap text-sm">
                        <span className="min-w-0 flex-1 break-words text-ink-secondary">
                          {inOrder(p.preview.proposedChain)} <span className="text-ink-muted">for {p.taskType}</span>
                        </span>
                        {p.preview.valid ? (
                          <Button size="sm" onClick={() => onPreset(p)} aria-label={`Use ${inOrder(p.preview.proposedChain)}`}>
                            Use these
                          </Button>
                        ) : (
                          <span className="text-ink-muted">These failed</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </ViewTabPanel>
          </ViewTabs>
          <Field id="repair-note" label="Note" description="Goes along with your decision. You can leave it empty." className="pt-block">
            <textarea value={note} onChange={(e) => onNote(e.target.value)} rows={2} className={TEXTAREA} />
          </Field>
          {error && (
            <p role="alert" className="break-words pt-field-gap text-sm text-status-bad">
              {error}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {mode === "delegate" ? (
            <Button variant="primary" disabled={busy || !chosen} onClick={onDelegate}>
              Hand it over
            </Button>
          ) : (
            <Button variant="primary" disabled={busy || !preview.valid} onClick={onForce}>
              Use these models
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Candidate({
  candidate: c,
  profile,
  agents,
}: {
  candidate: IncidentDelegateCandidate;
  profile?: AgentProfile;
  agents: Agents;
}) {
  const signs = profile && agentSigns(profile, summarizeAgentRuntimeStatus(profile.status), { nameOf: agents.name });
  const manager = c.parentAgent || c.ownerAgent;
  const about = [c.preferred && "Had a part in this repair", manager && `Reports to ${agents.name(manager)}`].filter(Boolean).join(". ");
  const id = `take-over-${c.slug}`;
  return (
    <div className="flex items-center gap-inline rounded-lg px-field-gap py-field-gap hover:bg-surface-sunken">
      <RadioGroupItem id={id} value={c.slug} />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-inline">
        <Face slug={agents.face(c.slug)} mood={signs?.mood} size={28} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium text-ink-primary">{agents.name(c.slug)}</span>
          {about && <span className="block text-xs text-ink-muted">{about}</span>}
        </span>
        {signs?.off && (
          <Badge tone={signs.off.tone} title={signs.off.detail}>
            {signs.off.label}
          </Badge>
        )}
      </label>
    </div>
  );
}
