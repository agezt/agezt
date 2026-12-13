// The Model panel — what this agent runs on, and what happened when it failed
// over.
//
// WHY THIS EXISTS
//
// V2-3e-7b moved the AgentDetail SHELL up; this slice (V2-3e-7c) closes the
// first of its six `renderPanel` slots. The panel that was here
// (`features/agents/components/agentdetail/ModelTab.tsx`) drew a SECOND model
// editor on the same screen as the shell's model card, and wrote
// `/api/agents/edit` itself — with a rule the shell's write did not have (a
// named chain clears the per-agent fallbacks). Two editors for one field and
// two payloads for one write is exactly what the migration exists to remove,
// so the panel is READ-ONLY: the model card above edits, this panel explains.
//
// WHAT THIS PANEL STILL READS ITSELF, AND WHY
//
// The shell owns the agent's feeds — the fifteen reads — so a tab badge and
// the list under it can never be two different answers. Two reads stay here
// because they are not the agent's: the daemon's chain registry and its model
// catalog are GLOBAL, no count folds from them, and the panel needs them to
// expand a `@chain` reference and to draw a model's health dot. Moving them
// into the shell would fire two more reads on every agent detail, for every
// tab, to answer a question only this tab asks.
//
// WHAT DID NOT CHANGE
//
// The endpoints, the rows, the labels and the two manage hand-offs. The
// routing rows are still summarised by `summarizeProviderRoutingRow`, the
// chain is still expanded from `/api/chains`, and the hop list is still capped
// at thirty.
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, Cpu, Waypoints } from "lucide-react";
import { getJSON } from "@/app/api";
import { clip, fmtTime } from "@/app/utils";
import { ModelChip } from "@/components/ModelChip";
import { Badge, Button } from "@/components/ui/v2/button";
import { DetailRow } from "@/components/ui/v2/rows";
import { type AgentProfile } from "@/lib/agentshared";
import { summarizeProviderRoutingRow, type ProviderRoutingRow } from "@/lib/agentdetail";
import { type RoutingInfo } from "@/lib/agentdetailshared";
import { chainName, isChainRef, type ChainRegistry } from "@/lib/chains";
import { type ModelCatalog } from "@/lib/models";

/** How many routing rows the panel prints before it stops. */
const MAX_HOPS = 30;

export function AgentModelPanel({
  profile,
  routing,
  provLog,
  onManage,
}: {
  profile: AgentProfile;
  /** The daemon's per-task routing chains — what this agent's task type resolves to. */
  routing: RoutingInfo | null;
  /** The routing/fallback events already folded to this agent by the shell. */
  provLog: ProviderRoutingRow[] | null;
  onManage: (view: string) => void;
}) {
  // Best-effort: a daemon that cannot answer either one still shows the route,
  // it just cannot expand a chain or dot a model's health.
  const [chains, setChains] = useState<ChainRegistry>({});
  const [cat, setCat] = useState<ModelCatalog | null>(null);
  useEffect(() => {
    let live = true;
    getJSON("/api/chains")
      .then((c) => live && setChains(c.chains ?? {}))
      .catch(() => {});
    getJSON("/api/catalog")
      .then((c) => live && setCat(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const model = profile.model || "";
  const modelIsChain = isChainRef(model);
  const expandedChain = modelIsChain ? chains[chainName(model)] : undefined;
  const taskChain = profile.task_type ? routing?.chains?.[profile.task_type] : undefined;
  const fallbacks = provLog ? provLog.filter((r) => r.kind === "fallback") : null;
  const fallbackCount = fallbacks?.length || 0;
  const profileFallbacks = profile.fallbacks || [];

  return (
    <div className="flex flex-col gap-block">
      {/* The route — what this agent will actually run. */}
      <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
        <div className="mb-row-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          <Cpu className="size-3" aria-hidden /> Route
        </div>
        <div className="flex flex-col gap-field-gap">
          <DetailRow
            label="primary model"
            value={
              modelIsChain ? (
                <span className="inline-flex items-center gap-field-gap font-mono text-accent">
                  <Waypoints className="size-3" aria-hidden /> {chainName(model)}
                  {expandedChain && (
                    <span className="text-ink-muted">
                      · {expandedChain.length} model{expandedChain.length === 1 ? "" : "s"}
                    </span>
                  )}
                </span>
              ) : model ? (
                <span className="font-mono">{model}</span>
              ) : (
                "(daemon default)"
              )
            }
          />
          {modelIsChain && expandedChain && expandedChain.length > 0 && (
            <DetailRow
              label="chain expands to"
              value={
                <span className="flex flex-wrap items-center gap-field-gap">
                  {expandedChain.map((m, i) => (
                    <span key={`${m}-${i}`} className="inline-flex items-center gap-field-gap">
                      {i > 0 && <ArrowRight className="size-3 text-ink-muted" aria-hidden />}
                      <ModelChip id={m} cat={cat} />
                    </span>
                  ))}
                </span>
              }
            />
          )}
          {modelIsChain && expandedChain === undefined && (
            <DetailRow
              label="chain"
              value={
                <span className="text-status-bad">
                  @{chainName(model)} — no such chain (falls through to default)
                </span>
              }
            />
          )}
          {!modelIsChain && (
            <DetailRow
              label="fallback chain"
              value={
                profileFallbacks.length > 0 ? (
                  <span className="flex flex-wrap items-center gap-field-gap font-mono">
                    {profileFallbacks.map((m, i) => (
                      <span key={`${m}-${i}`} className="inline-flex items-center gap-field-gap">
                        {i > 0 && <ArrowRight className="size-3 text-ink-muted" aria-hidden />}
                        <span className="rounded-control border border-line-subtle bg-surface-sunken px-field-gap py-0.5 text-xs">
                          {m}
                        </span>
                      </span>
                    ))}
                  </span>
                ) : (
                  "none — uses the per-task chain only"
                )
              }
            />
          )}
          <DetailRow label="task type" value={profile.task_type || "—"} />
          {taskChain && taskChain.length > 0 && (
            <DetailRow
              label="task chain (global)"
              value={<span className="font-mono">{taskChain.join(" → ")}</span>}
            />
          )}
        </div>
        <p className="mt-row-gap text-xs text-ink-muted">
          The model and its fallback chain are edited from the model card above this panel.
        </p>
      </section>

      {/* What the runs actually did — the routing and fallback events. */}
      <section>
        <div className="mb-row-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          <Cpu className="size-3" aria-hidden /> Routing &amp; fallbacks
        </div>
        <div className="mb-row-gap flex flex-wrap items-center gap-field-gap text-[11px]">
          <Badge tone={fallbackCount > 0 ? "bad" : "good"}>
            {fallbackCount > 0 ? "fallback pressure" : "stable route"}
          </Badge>
          <span className="text-ink-muted">
            {fallbackCount > 0
              ? `${fallbackCount} recent fallback hop(s) recorded for this model/task`
              : "no recent fallback hop recorded for this model/task"}
          </span>
        </div>
        {!provLog ? (
          <p className="text-xs text-ink-muted">loading…</p>
        ) : provLog.length === 0 ? (
          <p className="text-[11px] text-ink-muted">
            no routing or fallback events relevant to this agent's model/task
          </p>
        ) : (
          <ul className="flex flex-col gap-field-gap">
            {provLog.slice(0, MAX_HOPS).map((r, i) => {
              const summary = summarizeProviderRoutingRow(r);
              return (
                <li key={i} className="flex items-start gap-row-gap text-[11px]">
                  <Badge tone={summary.kindTone === "bad" ? "bad" : "neutral"} className="font-mono">
                    {summary.kindLabel}
                  </Badge>
                  <Badge tone={summary.stateTone === "bad" ? "bad" : "good"}>{summary.stateLabel}</Badge>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-field-gap">
                      {summary.failedModel ? (
                        <>
                          <ModelChip id={summary.failedModel} chains={chains} cat={cat} />
                          <ArrowRight className="size-3 text-ink-muted" aria-hidden />
                          <ModelChip id={summary.nextModel || "?"} chains={chains} cat={cat} />
                        </>
                      ) : summary.primaryModel ? (
                        <ModelChip id={summary.primaryModel} chains={chains} cat={cat} />
                      ) : (
                        <span className="block truncate text-ink-secondary" title={summary.primaryText}>
                          {summary.primaryText}
                        </span>
                      )}
                    </span>
                    {(summary.secondaryText || summary.detail) && (
                      <span
                        className="block truncate text-ink-muted"
                        title={summary.detail || summary.secondaryText}
                      >
                        {[summary.secondaryText, summary.detail ? clip(summary.detail, 80) : ""]
                          .filter(Boolean)
                          .join(" — ")}
                      </span>
                    )}
                  </span>
                  <span className="ml-auto shrink-0 font-mono text-xs text-ink-muted">
                    {fmtTime(r.ts_unix_ms)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {fallbacks && fallbacks.length > 0 && (
          <p className="mt-row-gap text-xs text-status-bad">
            a model in this route/chain has been failing over recently; check the hop reasons above
            before trusting the primary path
          </p>
        )}
      </section>

      {/* The two hand-offs to the surfaces that own the chains themselves. */}
      <div className="flex flex-wrap gap-field-gap">
        {modelIsChain && (
          <Button variant="ghost" size="sm" onClick={() => onManage("chains")}>
            Edit fallback chains <ArrowUpRight className="size-3.5" aria-hidden />
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => onManage("routing")}>
          Edit routing chains <ArrowUpRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
