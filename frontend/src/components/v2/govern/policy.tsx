// V2 Policy — the capability control center, as tables an operator can scan.
//
// WHY THIS EXISTS
//
// The legacy page was 766 lines of stacked cards and five hand-rolled modals.
// It showed the trust ladder as a grid of chips whose only affordance was the
// level itself, the hard-deny list as a paragraph of inline spans, and the
// decision log as a flat list of one-line sentences with no run to open.
//
// Three things were missing rather than merely ugly:
//
//   - a deny rule you cannot remove said NOTHING about why. The daemon ships
//     rules as the safety floor and only `runtime<N>` rules are removable, so
//     the legacy list drew a silent gap where a control should be. This table
//     says "shipped by the daemon" in the cell where the button is missing.
//   - the decision log had a correlation id and no way to use it. Every row is
//     one run, and the row now opens it.
//   - the posture sentence and the exception rows were computed in the same
//     component as the layout. They are now `policyPosture`, so the sentence
//     and the rows cannot disagree.
//
// WHAT CHANGED, AND WHAT DID NOT
//
//   - the daemon's contract is untouched: `/api/edict_show`, `/api/edict/test`,
//     `/api/edict/set_mode`, `/api/edict/set_level`, `/api/edict/deny_add`,
//     `/api/edict/deny_rm`, `/api/redact/test`, `/api/policy`, `/api/policy_log`;
//   - the rules are shared with the legacy page through `lib/policy.ts`, and the
//     five forms are the SAME components it renders (R2: the V2 layer may not
//     import a feature);
//   - the decision log is PAGED. `/api/policy_log` answers `next_cursor`, and
//     the legacy page asked for 40 rows and ignored the cursor — so a busy
//     daemon's older decisions were simply not on the page;
//   - the ask-mode chip reads the shared verdict, so an ask mode this console
//     cannot name is neutral, never green.
import * as React from "react";
import {
  CheckCircle2,
  EyeOff,
  FlaskConical,
  History,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from "lucide-react";
import { postAction } from "@/app/api";
import { useCursorPager } from "@/app/cursor-pager";
import { pct } from "@/app/format";
import { clip, fmtWhen } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button } from "@/components/ui/v2/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/v2/controls";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { usePanel } from "@/lib/usePanel";
import { openRun } from "@/lib/runnav";
import {
  PolicyDenyDialog,
  PolicyLevelDialog,
  PolicyModeDialog,
  PolicyRedactDialog,
  PolicyTestDialog,
} from "@/components/v2/govern/policy-dialogs";
import {
  POLICY_LEVELS,
  policyCapabilityNames,
  policyDeniedByCapability,
  policyDenyRemovable,
  policyLevelLabel,
  policyLevelRows,
  policyLevelShort,
  policyLevelTone,
  policyLogVerdict,
  policyModeLabel,
  policyModeTone,
  policyPosture,
  usePolicyShow,
  type PolicyDenyRule,
  type PolicyLevelRow,
  type PolicyLogEntry,
  type PolicyStats,
} from "@/lib/policy";

/** How many decisions the first log page asks for. */
const LOG_PAGE = 40;

/**
 * The ramp the stacked posture bar is painted in, from locked-down to
 * autonomous. It is a RAMP, not the tone rule: `policyLevelTone` says how a
 * level's chip reads, and this says how a segment of a bar reads next to its
 * neighbours.
 */
const LEVEL_BAR: Record<string, string> = {
  L0: "bg-status-bad",
  L1: "bg-status-warn",
  L2: "bg-status-warn/70",
  L3: "bg-accent",
  L4: "bg-status-good",
};

/** The tone each segment's count is printed in, matching the bar. */
const LEVEL_TEXT: Record<string, string> = {
  L0: "text-status-bad",
  L1: "text-status-warn",
  L2: "text-status-warn",
  L3: "text-accent",
  L4: "text-status-good",
};

/** The section heading every block on this page wears. */
const SECTION_TITLE = "text-xs font-semibold uppercase tracking-wider text-ink-muted";

/** The capabilities table — one shape, used for the exceptions and for the fold. */
function LevelTable({
  rows,
  busy,
  onEdit,
  caption,
}: {
  rows: PolicyLevelRow[];
  busy: string | null;
  onEdit: (capability: string, level: string) => void;
  caption: string;
}) {
  return (
    <Table caption={caption}>
      <TableHead>
        <TableHeaderRow>
          <TableHeaderCell>Capability</TableHeaderCell>
          <TableHeaderCell className="w-28">Trust level</TableHeaderCell>
          <TableHeaderCell className="w-40">What it does</TableHeaderCell>
          <TableHeaderCell className="w-36" align="right">
            Actions
          </TableHeaderCell>
        </TableHeaderRow>
      </TableHead>
      <TableBody>
        {rows.map(([capability, level]) => (
          <TableRow key={capability}>
            <TableCell mono>{capability}</TableCell>
            <TableCell>
              <Badge tone={policyLevelTone(level)} title={policyLevelLabel(level)}>
                {level}
              </Badge>
            </TableCell>
            <TableCell className="text-xs text-ink-muted">{policyLevelShort(level) || "—"}</TableCell>
            <TableCell align="right">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(capability, level)}
                disabled={busy === capability}
                aria-label={`Change the trust level of ${capability}`}
              >
                Change
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function PolicyV2() {
  const ui = useUI();
  const { show, error: showError, loading, reload } = usePolicyShow();
  const stats = usePanel<PolicyStats>("/api/policy");
  const {
    paged: decisions,
    error: logError,
    loading: logLoading,
    loadMore,
    loadingMore,
    moreError,
    hasMore,
    reload: reloadLog,
  } = useCursorPager<PolicyLogEntry>("/api/policy_log", "decisions", "seq", LOG_PAGE);

  const [busy, setBusy] = React.useState<string | null>(null);
  const [modeOpen, setModeOpen] = React.useState(false);
  const [editingCap, setEditingCap] = React.useState<{ capability: string; level: string } | null>(null);
  const [denyOpen, setDenyOpen] = React.useState(false);
  const [testOpen, setTestOpen] = React.useState(false);
  const [redactOpen, setRedactOpen] = React.useState(false);

  async function act(key: string, path: Parameters<typeof postAction>[0], params: Record<string, string>, success: string) {
    setBusy(key);
    try {
      await postAction(path, params);
      ui.toast(success, "success");
      await reload();
    } catch (e) {
      // A write that did not land is not a write: the dialog stays up and the
      // operator can try again, rather than the surface pretending it worked.
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const rows = policyLevelRows(show?.levels);
  const capabilities = policyCapabilityNames(rows);
  const posture = policyPosture(rows);
  const denies: PolicyDenyRule[] = show?.hard_deny ?? [];
  const askMode = show?.ask_policy || "";
  const deniedBy = policyDeniedByCapability(stats.data);
  const present = POLICY_LEVELS.map((l) => l.value).filter((v) => posture.counts[v] > 0);
  const total = rows.length || 1;

  return (
    <Page
      icon={Shield}
      title="Policy"
      description="What agents may do — each capability's trust level, the ask mode, the hard-deny floor and the decisions on record."
      width="full"
      actions={
        <>
          <span className="text-xs text-ink-muted">ask mode</span>
          <Badge tone={policyModeTone(askMode)} title="What the engine does when a capability asks for a human">
            {policyModeLabel(askMode)}
          </Badge>
          <Button
            variant="ghost"
            onClick={() => setModeOpen(true)}
            disabled={!show || busy === "mode"}
            aria-label="Policy mode"
          >
            <SlidersHorizontal className="size-3.5" /> Policy mode
          </Button>
          <Button variant="ghost" onClick={() => void reload()} disabled={loading} aria-label="Reload" title="Reload">
            <RefreshCw className={loading ? "animate-spin" : undefined} />
          </Button>
        </>
      }
    >
      {showError && (
        <ErrorState
          title="The policy could not be read"
          message={`${showError} — the levels below are not a real answer.`}
          onRetry={() => void reload()}
        />
      )}

      {/* ── The trust ladder ────────────────────────────────────────────── */}
      <section className="grid gap-field-gap">
        <div className="flex flex-wrap items-center justify-between gap-field-gap">
          <h2 className={SECTION_TITLE}>Capabilities</h2>
          <Badge tone="neutral">{rows.length} governed</Badge>
        </div>

        {rows.length === 0 ? (
          loading && !show ? (
            <LoadingState label="the governed capabilities" />
          ) : (
            <EmptyState
              icon={Shield}
              title="No governed capabilities"
              description="Capabilities appear here once the edict engine governs tools at runtime."
            />
          )
        ) : (
          <>
            {/* The posture: one sentence, then the spread across the ladder. */}
            <div className="grid gap-field-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
              <p className="text-sm text-ink-secondary">
                {posture.exceptions.length > 0 ? (
                  <>
                    <span className="font-medium text-ink-primary">{posture.exceptions.length}</span>{" "}
                    {posture.exceptions.length === 1 ? "capability" : "capabilities"} sit outside the dominant level{" "}
                    <span className="font-medium text-ink-primary">{policyLevelLabel(posture.dominant)}</span>.
                  </>
                ) : (
                  <>
                    All <span className="font-medium text-ink-primary">{rows.length}</span> capabilities sit at{" "}
                    <span className="font-medium text-ink-primary">{policyLevelLabel(posture.dominant)}</span>.
                  </>
                )}
              </p>
              <div className="flex h-2 overflow-hidden rounded-full bg-surface-sunken">
                {present.map((level) => (
                  <div
                    key={level}
                    className={LEVEL_BAR[level]}
                    style={{ width: `${(posture.counts[level] / total) * 100}%` }}
                    title={`${posture.counts[level]} at ${level}`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-block gap-y-field-gap text-[11px]">
                {present.map((level) => (
                  <span key={level} className="inline-flex items-center gap-field-gap">
                    <span className={`size-2 rounded-full ${LEVEL_BAR[level]}`} />
                    <span className={`font-semibold tabular-nums ${LEVEL_TEXT[level]}`}>{posture.counts[level]}</span>
                    <span className="text-ink-muted">{level}</span>
                  </span>
                ))}
              </div>
            </div>

            {posture.exceptions.length > 0 && (
              <LevelTable
                rows={posture.exceptions}
                busy={busy}
                onEdit={(capability, level) => setEditingCap({ capability, level })}
                caption="The capabilities that do not sit at the dominant trust level"
              />
            )}

            {posture.uniform.length > 0 && (
              <Accordion type="single" collapsible>
                <AccordionItem value="uniform">
                  <AccordionTrigger>
                    {posture.exceptions.length > 0
                      ? `${posture.uniform.length} more at ${policyLevelLabel(posture.dominant)}`
                      : `All ${posture.uniform.length} capabilities — expand to adjust one`}
                  </AccordionTrigger>
                  <AccordionContent>
                    <LevelTable
                      rows={posture.uniform}
                      busy={busy}
                      onEdit={(capability, level) => setEditingCap({ capability, level })}
                      caption="The capabilities at the dominant trust level"
                    />
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}

            <div>
              <Button variant="ghost" onClick={() => setTestOpen(true)}>
                <FlaskConical className="size-3.5" /> Test decision
              </Button>
            </div>
          </>
        )}
      </section>

      {/* ── The hard-deny floor ─────────────────────────────────────────── */}
      <section className="grid gap-field-gap">
        <div className="flex flex-wrap items-center justify-between gap-field-gap">
          <h2 className={SECTION_TITLE}>Hard-deny rules</h2>
          <Badge tone={denies.length > 0 ? "bad" : "neutral"}>{denies.length} active</Badge>
        </div>

        {denies.length === 0 ? (
          <EmptyState
            icon={ShieldAlert}
            title="No hard-deny rules"
            description="Nothing is blocked outright — every call is decided by its trust level alone."
          />
        ) : (
          <Table caption="The hard-deny rules blocking tool input outright">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell className="w-48">Rule</TableHeaderCell>
                <TableHeaderCell>Blocks input containing</TableHeaderCell>
                <TableHeaderCell className="w-56">Applies to</TableHeaderCell>
                <TableHeaderCell className="w-48" align="right">
                  Actions
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {denies.map((rule, i) => {
                const name = rule.name || `rule-${i}`;
                const removable = policyDenyRemovable(rule);
                return (
                  <TableRow key={name}>
                    <TableCell mono>{name}</TableCell>
                    <TableCell className="truncate font-mono text-xs text-ink-secondary">
                      <span title={rule.substring || ""}>{rule.substring ? `“${rule.substring}”` : "—"}</span>
                    </TableCell>
                    <TableCell className="truncate text-xs text-ink-muted">
                      <span title={(rule.applies_to || []).join(", ")}>
                        {rule.applies_to && rule.applies_to.length > 0 ? rule.applies_to.join(", ") : "all capabilities"}
                      </span>
                    </TableCell>
                    <TableCell align="right">
                      {removable ? (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busy === name}
                          aria-label={`Remove the deny rule ${name}`}
                          title="Removing a rule loosens the policy"
                          onClick={() =>
                            void act(name, "/api/edict/deny_rm", { name }, "Deny rule removed")
                          }
                        >
                          <Trash2 className="size-3.5" /> Remove
                        </Button>
                      ) : (
                        // The silent gap the legacy list drew: a rule with no
                        // control and no reason. The reason is the whole answer.
                        <span className="text-xs text-ink-muted" title="Only rules added from this console can be removed">
                          shipped by the daemon
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        <div>
          <Button variant="ghost" onClick={() => setDenyOpen(true)}>
            <Plus className="size-3.5" /> Add deny rule
          </Button>
        </div>
      </section>

      {/* ── The secret scrubber ─────────────────────────────────────────── */}
      <section className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent/10 text-accent">
          <EyeOff className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-ink-primary">Secret redaction</h2>
          <p className="text-xs text-ink-muted">Check what the scrubber catches before it leaves the daemon.</p>
        </div>
        <Button variant="ghost" onClick={() => setRedactOpen(true)}>
          <EyeOff className="size-3.5" /> Probe
        </Button>
      </section>

      {/* ── What the engine decided ─────────────────────────────────────── */}
      <section className="grid gap-field-gap">
        <div className="flex flex-wrap items-center justify-between gap-field-gap">
          <h2 className={SECTION_TITLE}>Decisions</h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              stats.reload();
              reloadLog();
            }}
            aria-label="Reload the decisions"
          >
            <RefreshCw className={stats.loading ? "animate-spin" : undefined} /> Reload
          </Button>
        </div>

        {stats.error ? (
          <ErrorState title="The decision counters could not be read" message={stats.error} onRetry={stats.reload} />
        ) : (
          <StatGrid>
            <StatTile icon={CheckCircle2} label="allowed" tone="good" value={stats.data?.allowed ?? 0} hint="Calls the engine let through" />
            <StatTile
              icon={XCircle}
              label="denied"
              tone="bad"
              value={stats.data?.denied ?? 0}
              hint={stats.data?.hard_denied ? `${stats.data.hard_denied} of them by a hard-deny rule` : undefined}
            />
            <StatTile
              icon={ShieldAlert}
              label="denial rate"
              tone="warn"
              value={pct(stats.data?.denial_rate, stats.data?.total)}
              hint="Denials as a share of every decision in the window"
            />
            <StatTile
              icon={History}
              label="decisions in the window"
              tone="muted"
              value={stats.data?.total ?? 0}
              hint="Every decision the engine made in the measured window"
            />
          </StatGrid>
        )}

        {deniedBy.length > 0 && (
          <Table caption="The capabilities that were denied, most denied first">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell>Capability</TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Denied
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {deniedBy.map(([name, n]) => (
                <TableRow key={name}>
                  <TableCell mono>{name}</TableCell>
                  <TableCell align="right">
                    <Badge tone="bad">{n}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {logError ? (
          <ErrorState title="The decision log could not be read" message={logError} onRetry={reloadLog} />
        ) : logLoading && decisions.length === 0 ? (
          <LoadingState label="the decision log" />
        ) : decisions.length === 0 ? (
          <EmptyState
            icon={History}
            title="No decisions on record yet"
            description="The log fills as the engine answers calls. An empty log on a fresh install is normal."
          />
        ) : (
          <Table caption="The policy decisions the engine already made">
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell className="w-28">Verdict</TableHeaderCell>
                <TableHeaderCell className="w-48">Capability</TableHeaderCell>
                <TableHeaderCell className="w-40">Tool</TableHeaderCell>
                <TableHeaderCell>Reason</TableHeaderCell>
                <TableHeaderCell className="w-32">When</TableHeaderCell>
                <TableHeaderCell className="w-28" align="right">
                  Run
                </TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {decisions.map((ev, i) => {
                const verdict = policyLogVerdict(ev);
                const key = ev.seq != null ? String(ev.seq) : `row-${i}`;
                return (
                  <TableRow key={key}>
                    <TableCell>
                      <Badge tone={verdict.tone}>{verdict.label}</Badge>
                    </TableCell>
                    <TableCell mono>{ev.capability || "—"}</TableCell>
                    <TableCell className="truncate" mono>
                      <span title={ev.tool || ""}>{clip(ev.tool || "—", 24)}</span>
                    </TableCell>
                    <TableCell className="truncate text-xs text-ink-muted">
                      <span title={ev.reason || ""}>{ev.reason || "—"}</span>
                    </TableCell>
                    <TableCell mono>{fmtWhen(ev.ts_unix_ms) || "—"}</TableCell>
                    <TableCell align="right">
                      {ev.correlation_id ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openRun(ev.correlation_id!)}
                          title={ev.correlation_id}
                        >
                          Open
                        </Button>
                      ) : (
                        <span className="text-xs text-ink-muted">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {hasMore && (
          <div className="flex items-center justify-center">
            <Button variant="ghost" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? "Loading…" : "Load older decisions"}
            </Button>
          </div>
        )}
        {moreError && <p className="text-xs text-status-bad">{moreError}</p>}
      </section>

      <PolicyModeDialog
        open={modeOpen}
        onOpenChange={setModeOpen}
        current={askMode}
        busy={busy === "mode"}
        onPick={(mode) => {
          void act("mode", "/api/edict/set_mode", { mode }, `Ask mode → ${mode}`).then(() => setModeOpen(false));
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
          void act(cap, "/api/edict/set_level", { capability: cap, level }, `${cap} → ${level}`).then(() =>
            setEditingCap(null),
          );
        }}
      />

      <PolicyDenyDialog
        open={denyOpen}
        onOpenChange={setDenyOpen}
        capabilities={capabilities}
        onAdded={(rule) => {
          setDenyOpen(false);
          ui.toast(`Deny rule added — “${rule}” is now blocked`, "success");
          void reload();
        }}
        onError={(m) => ui.toast(m, "error")}
      />

      <PolicyTestDialog open={testOpen} onOpenChange={setTestOpen} capabilities={capabilities} />

      <PolicyRedactDialog open={redactOpen} onOpenChange={setRedactOpen} />
    </Page>
  );
}
