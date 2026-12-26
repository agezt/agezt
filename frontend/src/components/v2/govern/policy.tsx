// Policy: what agents may do.
//
// It opens with the answer in one sentence, then the things that are set differently from
// the rest, then what is always blocked. What was decided so far is the last part.
import * as React from "react";
import { Plus, RefreshCw } from "lucide-react";
import { postAction } from "@/app/api";
import { useCursorPager } from "@/app/cursor-pager";
import { fmtWhen } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import {
  PolicyDenyDialog,
  PolicyLevelDialog,
  PolicyModeDialog,
  PolicyRedactDialog,
  PolicyTestDialog,
} from "@/components/v2/govern/policy-dialogs";
import { openRun } from "@/lib/runnav";
import { usePanel } from "@/lib/usePanel";
import {
  policyAskingOff,
  policyCapabilityNames,
  policyCapabilityTitle,
  policyDeniedByCapability,
  policyDenyRemovable,
  policyLevelLabel,
  policyLevelRows,
  policyLevelTone,
  policyLogVerdict,
  policyModeLabel,
  policyPosture,
  policyReason,
  policyRuleReads,
  policySentence,
  policyStatsSentence,
  usePolicyShow,
  type PolicyDenyRule,
  type PolicyLevelRow,
  type PolicyLogEntry,
  type PolicyStats,
} from "@/lib/policy";

/** How many decisions the first log page asks for. */
const LOG_PAGE = 40;
/** How many of them the page shows before it is asked for more. */
const LOG_FIRST = 8;

const LIST = "divide-y divide-line-subtle";

export function PolicyV2() {
  const ui = useUI();
  const { show, error: showError, loading, reload } = usePolicyShow();
  const stats = usePanel<PolicyStats>("/api/policy");
  const log = useCursorPager<PolicyLogEntry>("/api/policy_log", "decisions", "seq", LOG_PAGE);

  const [busy, setBusy] = React.useState<string | null>(null);
  const [modeOpen, setModeOpen] = React.useState(false);
  const [editingCap, setEditingCap] = React.useState<{ capability: string; level: string } | null>(null);
  const [denyOpen, setDenyOpen] = React.useState(false);
  const [testOpen, setTestOpen] = React.useState(false);
  const [redactOpen, setRedactOpen] = React.useState(false);

  /** Sends a change and re-reads the policy. False when it did not land: the dialog stays. */
  async function act(
    key: string,
    path: Parameters<typeof postAction>[0],
    params: Record<string, string>,
    success: string,
  ): Promise<boolean> {
    setBusy(key);
    try {
      await postAction(path, params);
      ui.toast(success, "success");
      await reload();
      return true;
    } catch (e) {
      ui.toast((e as Error).message, "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  const rows = policyLevelRows(show?.levels);
  const capabilities = policyCapabilityNames(rows);
  const posture = policyPosture(rows);
  const denies: PolicyDenyRule[] = show?.hard_deny ?? [];
  const own = denies.filter(policyDenyRemovable);
  const shipped = denies.filter((r) => !policyDenyRemovable(r));
  const askMode = show?.ask_policy || "";
  const askingOff = policyAskingOff(rows, askMode);
  const edit = ([capability, level]: PolicyLevelRow) => setEditingCap({ capability, level });

  return (
    <Page
      title="Policy"
      description="What your agents may do, and what they must ask you first."
      className="gap-section"
      actions={
        <Button variant="ghost" size="icon" onClick={() => void reload()} disabled={loading} aria-label="Refresh" title="Refresh">
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {showError && (
        <ErrorState
          title="The policy could not be read"
          message={show ? `${showError}. What you see is from the last time it worked.` : showError}
          onRetry={() => void reload()}
        />
      )}

      {!show ? (
        !showError && <LoadingState label="the policy" />
      ) : (
        <>
          {rows.length === 0 ? (
            <EmptyState
              title="Nothing is under a policy yet"
              description="What agents can do shows up here once AGEZT has tools to give them."
            />
          ) : (
            <div className="flex flex-col gap-block">
              <p className="max-w-3xl font-display text-xl font-semibold text-ink-primary">{policySentence(rows, askMode)}</p>
              {askingOff > 0 && (
                <p className="max-w-prose text-sm text-status-warn">
                  {askingOff === 1 ? "One thing is" : `${askingOff} things are`} set to ask, but asking is off, so{" "}
                  {askingOff === 1 ? "it runs" : "they run"} without a question.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-inline gap-y-field-gap text-sm text-ink-secondary">
                <p>
                  When something needs your yes: <span className="font-medium text-ink-primary">{policyModeLabel(askMode)}</span>
                </p>
                <Button size="sm" onClick={() => setModeOpen(true)} disabled={busy === "mode"} aria-label="Change what happens when something needs your yes">
                  Change
                </Button>
              </div>

              {posture.exceptions.length > 0 && (
                <Levels label="Set differently from the rest" rows={posture.exceptions} busy={busy} onEdit={edit} />
              )}
              <Disclosure
                summary={
                  posture.exceptions.length > 0
                    ? `The other ${posture.uniform.length}: ${policyLevelLabel(posture.dominant).toLowerCase()}`
                    : `All ${posture.uniform.length} things agents can do`
                }
              >
                <Levels
                  label="Set like most"
                  rows={posture.uniform}
                  busy={busy}
                  onEdit={edit}
                  // The fold's title has said the level already.
                  sameLevel
                  className="px-field-gap"
                />
              </Disclosure>
            </div>
          )}

          <Section
            title="Always blocked"
            aside={
              <Button onClick={() => setDenyOpen(true)}>
                <Plus className="size-4" /> Block a phrase
              </Button>
            }
          >
            <p className="-mt-field-gap max-w-prose text-sm text-ink-muted">
              An action whose input has one of these phrases in it is refused, whatever else is allowed.
            </p>
            {denies.length === 0 && <p className="text-sm text-ink-muted">Nothing is blocked by a phrase.</p>}
            {own.length > 0 && (
              <ul aria-label="Phrases you blocked" className={`${LIST} border-y border-line-subtle`}>
                {own.map((rule, i) => {
                  const name = rule.name || `rule-${i}`;
                  return (
                    <Phrase key={name} rule={rule}>
                      <Button
                        size="sm"
                        disabled={busy === name}
                        aria-label={`Stop blocking “${rule.substring}”`}
                        onClick={() => void act(name, "/api/edict/deny_rm", { name }, `“${rule.substring}” is no longer blocked`)}
                      >
                        Remove
                      </Button>
                    </Phrase>
                  );
                })}
              </ul>
            )}
            {shipped.length > 0 && (
              <Disclosure summary={`${shipped.length} ${shipped.length === 1 ? "phrase" : "phrases"} blocked by AGEZT itself`}>
                <p className="px-field-gap text-sm text-ink-muted">They stop the worst mistakes and cannot be removed here.</p>
                <ul aria-label="Phrases blocked by AGEZT itself" className={`${LIST} px-field-gap`}>
                  {shipped.map((rule, i) => (
                    <Phrase key={rule.name || i} rule={rule} />
                  ))}
                </ul>
              </Disclosure>
            )}
          </Section>
        </>
      )}

      <Section title="Try it">
        <p className="-mt-field-gap max-w-prose text-sm text-ink-muted">Both only answer a question. Nothing is run or changed.</p>
        <div className="flex flex-wrap gap-field-gap">
          <Button onClick={() => setTestOpen(true)} disabled={capabilities.length === 0}>
            Would this be allowed?
          </Button>
          <Button onClick={() => setRedactOpen(true)}>Would this secret be removed?</Button>
        </div>
      </Section>

      <Decisions stats={stats} log={log} />

      <PolicyModeDialog
        open={modeOpen}
        onOpenChange={setModeOpen}
        current={askMode}
        busy={busy === "mode"}
        onPick={(mode) => {
          void act("mode", "/api/edict/set_mode", { mode }, `When something needs your yes: ${policyModeLabel(mode)}`).then(
            (landed) => landed && setModeOpen(false),
          );
        }}
      />

      <PolicyLevelDialog
        open={editingCap !== null}
        onOpenChange={(open) => {
          if (!open) setEditingCap(null);
        }}
        capability={editingCap?.capability || ""}
        level={editingCap?.level || ""}
        busy={editingCap !== null && busy === editingCap.capability}
        onPick={(level) => {
          const cap = editingCap?.capability;
          if (!cap) return;
          void act(
            cap,
            "/api/edict/set_level",
            { capability: cap, level },
            `${policyCapabilityTitle(cap)}: ${policyLevelLabel(level).toLowerCase()}`,
          ).then((landed) => landed && setEditingCap(null));
        }}
      />

      <PolicyDenyDialog
        open={denyOpen}
        onOpenChange={setDenyOpen}
        capabilities={capabilities}
        onAdded={(phrase) => {
          setDenyOpen(false);
          ui.toast(`“${phrase}” is now blocked`, "success");
          void reload();
        }}
        onError={(m) => ui.toast(m, "error")}
      />

      <PolicyTestDialog open={testOpen} onOpenChange={setTestOpen} capabilities={capabilities} />

      <PolicyRedactDialog open={redactOpen} onOpenChange={setRedactOpen} />
    </Page>
  );
}

/** Things agents can do, each with its level and a way to change it. */
function Levels({
  label,
  rows,
  busy,
  onEdit,
  sameLevel = false,
  className,
}: {
  label: string;
  rows: PolicyLevelRow[];
  busy: string | null;
  onEdit: (row: PolicyLevelRow) => void;
  sameLevel?: boolean;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={`${LIST} ${className ?? "border-y border-line-subtle"}`}>
      {rows.map((row) => {
        const [capability, level] = row;
        const title = policyCapabilityTitle(capability);
        return (
          <li key={capability} className="flex items-center gap-inline py-row-gap">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium text-ink-primary">{title}</p>
              {title !== capability && <p className="break-all font-mono text-xs text-ink-muted">{capability}</p>}
            </div>
            {!sameLevel && <Badge tone={policyLevelTone(level)}>{policyLevelLabel(level)}</Badge>}
            <Button
              size="sm"
              variant={sameLevel ? "ghost" : "secondary"}
              onClick={() => onEdit(row)}
              disabled={busy === capability}
              aria-label={`Change ${title}`}
            >
              Change
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function Phrase({ rule, children }: { rule: PolicyDenyRule; children?: React.ReactNode }) {
  const scope = rule.applies_to ?? [];
  return (
    <li className="flex items-center gap-inline py-row-gap" title={rule.name}>
      <div className="min-w-0 flex-1">
        {policyRuleReads(rule) ? (
          <span className="text-sm text-ink-primary first-letter:uppercase">{rule.substring}</span>
        ) : (
          <code className="break-all font-mono text-sm text-ink-primary">{rule.substring || rule.name}</code>
        )}
        <p className="text-xs text-ink-muted">
          {scope.length > 0 ? `Only for: ${scope.map(policyCapabilityTitle).join(", ")}` : "In everything they do"}
        </p>
      </div>
      {children}
    </li>
  );
}

/** What was decided so far: the counts, what is refused most, and the log. */
function Decisions({
  stats,
  log,
}: {
  stats: ReturnType<typeof usePanel<PolicyStats>>;
  log: ReturnType<typeof useCursorPager<PolicyLogEntry>>;
}) {
  const [all, setAll] = React.useState(false);
  const shown = all ? log.paged : log.paged.slice(0, LOG_FIRST);
  const deniedBy = policyDeniedByCapability(stats.data);
  const counts = stats.data ? policyStatsSentence(stats.data) : "";
  return (
    <Section
      title="What was decided"
      aside={
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            stats.reload();
            log.reload();
          }}
          aria-label="Refresh the decisions"
          title="Refresh the decisions"
        >
          <RefreshCw className={stats.loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {stats.error ? (
        <ErrorState title="The counts could not be read" message={stats.error} onRetry={stats.reload} />
      ) : (
        counts && (
          <div className="text-sm text-ink-secondary">
            <p>{counts}</p>
            {deniedBy.length > 0 && (
              <p>Refused most: {deniedBy.slice(0, 5).map(([name, n]) => `${policyCapabilityTitle(name)} (${n})`).join(", ")}.</p>
            )}
          </div>
        )
      )}

      {log.error ? (
        <ErrorState title="The decisions could not be read" message={log.error} onRetry={log.reload} />
      ) : log.loading && log.paged.length === 0 ? (
        <LoadingState label="the decisions" className="min-h-24" />
      ) : log.paged.length === 0 ? (
        <p className="text-sm text-ink-muted">No decision yet. The first thing an agent does will show up here.</p>
      ) : (
        <ul aria-label="Decisions" className={`${LIST} border-y border-line-subtle`}>
          {shown.map((ev, i) => {
            const verdict = policyLogVerdict(ev);
            const reason = policyReason(ev.reason);
            return (
              <li key={ev.seq != null ? String(ev.seq) : `row-${i}`} className="flex items-start gap-inline py-row-gap">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
                    <span className="text-sm font-medium text-ink-primary">
                      {ev.capability ? policyCapabilityTitle(ev.capability) : "Something without a name"}
                    </span>
                    {!ev.allow && <Badge tone={verdict.tone}>{verdict.label}</Badge>}
                  </div>
                  <p className="break-words text-sm text-ink-muted" title={ev.reason || undefined}>
                    {[ev.tool && ev.tool !== ev.capability && `Tool ${ev.tool}`, reason].filter(Boolean).join(". ")}
                  </p>
                </div>
                <span className="shrink-0 pt-0.5 text-xs text-ink-muted">{fmtWhen(ev.ts_unix_ms)}</span>
                {/* The column stays when a decision belongs to no run, so the times line up. */}
                <span className="w-20 shrink-0 text-right">
                  {ev.correlation_id && (
                    <Button variant="ghost" size="sm" onClick={() => openRun(ev.correlation_id!)}>
                      Open run
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {log.paged.length > shown.length ? (
        <Button className="w-fit" onClick={() => setAll(true)}>
          Show {log.paged.length - shown.length} more
        </Button>
      ) : (
        log.hasMore && (
          <Button className="w-fit" onClick={() => void log.loadMore()} disabled={log.loadingMore}>
            {log.loadingMore ? "Loading…" : "Load older decisions"}
          </Button>
        )
      )}
      {log.moreError && (
        <p role="alert" className="text-sm text-status-bad">
          {log.moreError}
        </p>
      )}
    </Section>
  );
}
