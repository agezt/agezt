// page.tsx — the legacy console's Policy page.
//
// THE RULES AND THE FORMS MOVED (V2-3d-2). The trust ladder, the ask modes, the
// posture (which level dominates and which rows are the exceptions), the three
// verdicts and the deny-rule spec now live in `lib/policy.ts`; the five forms
// and their five modals now live in `components/v2/govern/policy-dialogs.tsx`
// — the same components the V2 Policy surface renders, behind Radix Dialog
// instead of a hand-rolled `role="dialog"` div. `/api/edict_show` is read by the
// shared `usePolicyShow`, so the two surfaces cannot disagree about the
// posture they are showing.
//
// This page keeps its own card layout until V2-4 retires the legacy console.
// What it no longer owns is a second implementation of the rules, a second copy
// of the forms, or a modal it wrote by hand.
//
// TWO DELIBERATE CHANGES, both on this page's header:
//
//   - the ask-mode chip reads the SHARED verdict. Before the first read lands
//     the daemon has said nothing, so the chip now says "unknown" in a neutral
//     tone instead of printing "allow" in green — an ask mode this console
//     cannot name is not an autonomous one.
//   - a trust level's colour comes from `policyLevelTone` through one legacy
//     palette map, so the ladder has one rule and one place that paints it.
import { useState } from "react";
import {
  CheckCircle2,
  EyeOff,
  FlaskConical,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from "lucide-react";
import { Panel, Row, Count } from "@/components/Panel";
import { Disclosure } from "@/components/ui/disclosure";
import { MetricWidget, MetricGrid } from "@/components/ui/metric-widget";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useUI, type ConfirmOptions } from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { SectionPanel } from "@/components/ui/section-panel";
import { EmptyState } from "@/components/ui/empty";
import { SkeletonList } from "@/components/ui/skeleton";
import { LogDetail } from "@/components/LogDetail";
import { postAction, type WritePath, type NativeWritePath } from "@/app/api";
import { pct } from "@/app/format";
import { cn, fmtTime } from "@/app/utils";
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
  policyLevelTone,
  policyLogVerdict,
  policyModeLabel,
  policyModeTone,
  policyPosture,
  usePolicyShow,
  type PolicyLevelRow,
  type PolicyLogEntry,
  type PolicyStats,
  type PolicyTone,
} from "@/lib/policy";

// The three forms keep their public names here so the barrel — and the legacy
// tests that read them through it — do not change. They are re-exports of the
// shared V2 components, not copies.
export {
  DenyAddForm,
  PolicyTestForm,
  RedactionCheckForm,
} from "@/components/v2/govern/policy-dialogs";

// LEVEL_BAR colours the trust-level distribution from locked-down (L0, red) to
// fully autonomous (L4, green), so the security posture reads at a glance. It
// is a ramp for a stacked BAR; the tone a level's chip wears comes from
// `policyLevelTone`.
const LEVEL_BAR: Record<string, { bar: string; text: string }> = {
  L0: { bar: "bg-bad", text: "text-bad" },
  L1: { bar: "bg-amber-500", text: "text-amber-500" },
  L2: { bar: "bg-amber-500/70", text: "text-amber-500" },
  L3: { bar: "bg-accent", text: "text-accent" },
  L4: { bar: "bg-good", text: "text-good" },
};

/** The V2 tone vocabulary, painted in this page's legacy palette. */
const TONE_VARIANT: Record<PolicyTone, "default" | "accent" | "good" | "warn" | "bad"> = {
  neutral: "default",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

/** The border+text classes a level's chip wears, from the shared tone. */
const TONE_CLASS: Record<PolicyTone, string> = {
  neutral: "text-muted border-border",
  accent: "text-accent border-accent/40",
  good: "text-good border-good/40",
  warn: "text-warn border-warn/40",
  bad: "text-bad border-bad/40",
};

// LevelSummary shows how the governed capabilities spread across the trust ladder
// — a stacked bar from deny (L0) to allow (L4) plus a count chip per level — so the
// operator can see the overall security posture without reading every row.
function LevelSummary({ rows }: { rows: PolicyLevelRow[] }) {
  const { counts } = policyPosture(rows);
  const present = POLICY_LEVELS.map((l) => l.value).filter((v) => counts[v] > 0);
  const total = rows.length || 1;
  if (present.length === 0) return null;
  return (
    <div className="mb-3 rounded-md border border-border/70 bg-panel/40 p-2.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-panel">
        {present.map((l) => (
          <div
            key={l}
            className={cn("h-full transition-[width] duration-500", LEVEL_BAR[l].bar)}
            style={{ width: `${(counts[l] / total) * 100}%` }}
            title={`${counts[l]} at ${l}`}
          />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        {present.map((l) => (
          <span key={l} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", LEVEL_BAR[l].bar)} />
            <span className={cn("font-semibold tabular-nums", LEVEL_BAR[l].text)}>{counts[l]}</span>
            <span className="text-muted">{l}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// CapabilityLevels renders the per-capability trust grid with the declutter
// law applied: in the default-allow posture every capability sits at the same
// level, and 36 identical rows read like a ledger while saying one sentence.
// Lead with that sentence and any EXCEPTIONS (the rows that differ from the
// dominant level — the only ones worth a glance); the uniform majority folds
// under a Disclosure for the operator who asks.
function CapabilityLevels({
  rows,
  busy,
  onEdit,
}: {
  rows: PolicyLevelRow[];
  busy: string | null;
  onEdit: (capability: string, level: string) => void;
}) {
  const { dominant, exceptions, uniform } = policyPosture(rows);
  const dominantLabel = policyLevelLabel(dominant);

  const grid = (list: PolicyLevelRow[]) => (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      {list.map(([cap, lvl]) => (
        <div
          key={cap}
          className="flex items-center gap-2 rounded-md border border-border/70 bg-panel/40 px-2.5 py-1.5"
        >
          <span className="truncate font-mono text-xs">{cap}</span>
          <button
            className={cn(
              "ml-auto rounded-md border bg-card px-2 py-1 text-xs tabular-nums transition-colors hover:border-accent disabled:opacity-50",
              TONE_CLASS[policyLevelTone(lvl)],
            )}
            disabled={busy === cap}
            onClick={() => onEdit(cap, lvl)}
            title={`Edit ${cap} trust level`}
          >
            {lvl}
          </button>
        </div>
      ))}
    </div>
  );

  // Mixed posture: exceptions deserve the page; the uniform majority folds.
  if (exceptions.length > 0) {
    return (
      <>
        {grid(exceptions)}
        {uniform.length > 0 && (
          <Disclosure
            className="mt-1.5"
            summary={
              <span className="text-xs text-muted">
                {uniform.length} more at {dominantLabel}
              </span>
            }
          >
            <div className="pt-1.5">{grid(uniform)}</div>
          </Disclosure>
        )}
      </>
    );
  }

  // Uniform posture: one honest sentence, full list on request.
  return (
    <Disclosure
      summary={
        <span className="text-xs text-muted">
          all {rows.length} capabilities at{" "}
          <span className={cn("font-semibold", LEVEL_BAR[dominant]?.text)}>{dominantLabel}</span> — expand to
          adjust one
        </span>
      }
    >
      <div className="pt-1.5">{grid(rows)}</div>
    </Disclosure>
  );
}

// Policy is the capability control center: it SHOWS each governed capability's
// current trust level and lets the operator GRANT or restrict it at runtime
// (M610) — the "approve" knob. Changing a level posts /api/edict/set_level; the
// engine-wide ask mode and the hard-deny list are editable too. The decision
// stats + log stay below for context.
export function Policy() {
  const ui = useUI();
  const { show, error: err, loading, reload } = usePolicyShow();
  const [busy, setBusy] = useState<string | null>(null);
  const [modeOpen, setModeOpen] = useState(false);
  const [editingCap, setEditingCap] = useState<{ capability: string; level: string } | null>(null);
  const [denyOpen, setDenyOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [redactOpen, setRedactOpen] = useState(false);

  async function act(
    key: string,
    path: WritePath | NativeWritePath,
    params: Record<string, string>,
    opts?: { confirm?: ConfirmOptions; success?: string },
  ) {
    if (opts?.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(key);
    try {
      await postAction(path, params);
      if (opts?.success) ui.toast(opts.success, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const rows = policyLevelRows(show?.levels);
  const capabilities = policyCapabilityNames(rows);
  const denies = show?.hard_deny ?? [];
  const askMode = show?.ask_policy || "";

  return (
    <Page
      icon={ShieldCheck}
      title="Capability policy"
      description="Grant or restrict what agents may do — each capability's trust level, editable at runtime."
      width="readable"
      mode="scroll"
      actions={
        <>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            ask mode <Badge variant={TONE_VARIANT[policyModeTone(askMode)]}>{policyModeLabel(askMode)}</Badge>
          </span>
          <Button variant="ghost" size="sm" onClick={() => setModeOpen(true)} disabled={!show || busy === "mode"}>
            <SlidersHorizontal className="size-3.5" /> Policy mode
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      {err && <div className="text-xs text-bad">{err}</div>}

      {rows.length === 0 ? (
        loading && !show ? (
          <SkeletonList count={3} lines={2} />
        ) : (
          <EmptyState
            icon={ShieldCheck}
            title="No governed capabilities"
            hint="Capabilities appear here once the edict engine governs tools at runtime."
          />
        )
      ) : (
        <SectionPanel icon={ShieldCheck} title="Capabilities" status={`${rows.length} governed`} tone="accent">
          <LevelSummary rows={rows} />
          <CapabilityLevels rows={rows} busy={busy} onEdit={(capability, level) => setEditingCap({ capability, level })} />
          {/* Dry-run a decision (M753) */}
          <div className="mt-2 border-t border-border pt-2">
            <Button size="sm" variant="ghost" onClick={() => setTestOpen(true)}>
              <FlaskConical className="size-3.5" /> Test decision
            </Button>
          </div>
        </SectionPanel>
      )}

      {/* Hard-deny rules */}
      <SectionPanel icon={ShieldAlert} title="Hard-deny rules" status={`${denies.length} active`} tone="bad">
        {denies.length === 0 ? (
          <div className="text-xs text-muted">none</div>
        ) : (
          <ul className="space-y-1">
            {denies.map((r) => (
              <li key={r.name} className="flex items-center gap-2 text-xs">
                <Badge variant="bad">deny</Badge>
                <span className="font-mono">{r.name}</span>
                {r.substring && <span className="text-muted">“{r.substring}”</span>}
                {r.applies_to && r.applies_to.length > 0 && (
                  <span className="text-muted">→ {r.applies_to.join(", ")}</span>
                )}
                {/* Only runtime-added rules (named runtime[N]) are removable. */}
                {policyDenyRemovable(r) && (
                  <button
                    onClick={() =>
                      void act(r.name, "/api/edict/deny_rm", { name: r.name }, {
                        confirm: {
                          title: "Remove this deny rule?",
                          message: `“${r.name}” will be deleted — this loosens the security policy.`,
                          confirmLabel: "Remove",
                          danger: true,
                        },
                        success: "Deny rule removed",
                      })
                    }
                    disabled={busy === r.name}
                    title="Remove this runtime deny rule"
                    className="ml-auto text-muted transition-colors hover:text-bad disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 border-t border-border pt-2">
          <Button size="sm" variant="ghost" onClick={() => setDenyOpen(true)}>
            <Plus className="size-3.5" /> Add deny rule
          </Button>
        </div>
      </SectionPanel>

      {/* Secret redaction check (M754) — paste-and-probe runs in a focused modal. */}
      <div className="glass flex flex-wrap items-center gap-2 rounded-xl p-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
          <EyeOff className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Secret redaction</h2>
          <p className="text-xs text-muted">Check what the scrubber catches before it leaves the daemon.</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setRedactOpen(true)}>
          <EyeOff className="size-3.5" /> Probe
        </Button>
      </div>

      {/* Decision stats + log (existing read-only view) */}
      <Panel<PolicyStats> title="Decisions" path="/api/policy">
        {(d) => {
          const deniedBy = policyDeniedByCapability(d);
          return (
            <>
              <MetricGrid cols="repeat(3, minmax(0, 1fr))">
                <MetricWidget icon={CheckCircle2} label="allowed" tone="good" value={d.allowed || 0} />
                <MetricWidget
                  icon={XCircle}
                  label="denied"
                  tone="bad"
                  value={d.denied || 0}
                  subvalue={d.hard_denied ? `${d.hard_denied} hard` : undefined}
                />
                <MetricWidget icon={ShieldAlert} label="denial rate" tone="warn" value={pct(d.denial_rate, d.total)} />
              </MetricGrid>
              {deniedBy.length > 0 && (
                <div>
                  <Count>denied by capability</Count>
                  {deniedBy.map(([name, n]) => (
                    <Row key={name}>
                      <Badge variant="bad">{n}</Badge>
                      <span>{name}</span>
                    </Row>
                  ))}
                </div>
              )}
              <LogDetail
                label="decision log"
                path="/api/policy_log"
                params={{ limit: "40" }}
                extract={(x) => x.decisions || []}
                render={(ev: PolicyLogEntry, i: number) => {
                  const verdict = policyLogVerdict(ev);
                  return (
                    <div key={i} className="flex items-center gap-2 border-b border-border/40 py-0.5">
                      {verdict.tone === "good" ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-good" aria-hidden />
                      ) : (
                        <XCircle className="size-3.5 shrink-0 text-bad" aria-hidden />
                      )}
                      <span className="text-muted">{fmtTime(ev.ts_unix_ms)}</span>
                      <span className={verdict.tone === "good" ? "text-good" : "text-bad"}>
                        {verdict.label} {ev.capability || ""} {ev.tool || ""}
                      </span>
                      {ev.reason ? <span className="truncate text-muted">{ev.reason}</span> : null}
                    </div>
                  );
                }}
              />
            </>
          );
        }}
      </Panel>

      <PolicyModeDialog
        open={modeOpen}
        onOpenChange={setModeOpen}
        current={askMode}
        busy={busy === "mode"}
        onPick={(mode) => {
          void act("mode", "/api/edict/set_mode", { mode }, { success: `Ask mode → ${mode}` }).then(() =>
            setModeOpen(false),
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
          void act(cap, "/api/edict/set_level", { capability: cap, level }, { success: `${cap} → ${level}` }).then(
            () => setEditingCap(null),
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
