// What this agent thinks with, and what happened when a model did not answer. It is read only:
// the picker at the top of the page is the one place that changes the model. The chains and
// the catalogue are the whole system's, so this panel reads them itself.
import * as React from "react";
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { getJSON } from "@/app/api";
import { clip, fmtDateTime, fmtWhen } from "@/app/utils";
import { ModelChip } from "@/components/ModelChip";
import { Badge, Button } from "@/components/ui/v2/button";
import { Section } from "@/components/ui/v2/page";
import { Facts } from "@/components/v2/fleet/parts";
import { plain } from "@/components/v2/fleet/words";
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

  const order = (ids: React.ReactNode[]) => (
    <span className="flex flex-wrap items-center gap-field-gap">
      {ids.map((id, i) => (
        <span key={i} className="inline-flex items-center gap-field-gap">
          {i > 0 && <span className="text-ink-muted">then</span>}
          {id}
        </span>
      ))}
    </span>
  );

  return (
    <div className="flex flex-col gap-section">
      <Section
        title="What it thinks with"
        aside={
          <>
            {modelIsChain && (
              <Button variant="ghost" size="sm" onClick={() => onManage("chains")}>
                Edit fallback chains <ArrowUpRight className="size-3.5" aria-hidden />
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => onManage("routing")}>
              Edit routing chains <ArrowUpRight className="size-3.5" aria-hidden />
            </Button>
          </>
        }
      >
        <Facts
          rows={[
            [
              "First model",
              modelIsChain
                ? `The chain ${chainName(model)}${expandedChain ? `, ${expandedChain.length} model${expandedChain.length === 1 ? "" : "s"}` : ""}`
                : model
                  ? <code className="font-mono text-xs">{model}</code>
                  : "The default one",
            ],
            [
              "In order",
              modelIsChain && expandedChain && expandedChain.length > 0 && order(expandedChain.map((m) => <ModelChip key={m} id={m} cat={cat} />)),
            ],
            [
              "Chain",
              modelIsChain && expandedChain === undefined && (
                <span className="text-status-bad">There is no chain called {chainName(model)}, so the default model is used</span>
              ),
            ],
            [
              "Backup models",
              !modelIsChain &&
                (profileFallbacks.length > 0
                  ? order(profileFallbacks.map((m) => <code key={m} className="font-mono text-xs">{m}</code>))
                  : "None of its own; the ones for its task type are used"),
            ],
            ["Task type", profile.task_type || "None"],
            [
              "For this task type",
              taskChain && taskChain.length > 0 && order(taskChain.map((m) => <code key={m} className="font-mono text-xs">{m}</code>)),
            ],
          ]}
        />
        <p className="text-sm text-ink-muted">Change the model at the top of this page.</p>
      </Section>

      <Section
        title="When a model did not answer"
        note={
          fallbackCount > 0
            ? "A model of this agent failed lately and the next one took over. Read the reasons before you rely on the first one."
            : undefined
        }
      >
        {!provLog ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : provLog.length === 0 ? (
          <p className="text-sm text-ink-muted">That has not happened lately.</p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {provLog.slice(0, MAX_HOPS).map((r, i) => {
              const summary = summarizeProviderRoutingRow(r);
              return (
                <li key={i} className="flex items-start gap-inline py-field-gap text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-field-gap">
                      {summary.failedModel ? (
                        <>
                          <ModelChip id={summary.failedModel} chains={chains} cat={cat} />
                          <span className="text-ink-muted">failed, then</span>
                          <ModelChip id={summary.nextModel || "?"} chains={chains} cat={cat} />
                        </>
                      ) : summary.primaryModel ? (
                        <>
                          <ModelChip id={summary.primaryModel} chains={chains} cat={cat} />
                          <span className="text-ink-muted">{summary.kindLabel}</span>
                        </>
                      ) : (
                        <span className="break-words text-ink-secondary">
                          {summary.primaryText} <span className="text-ink-muted">{summary.kindLabel}</span>
                        </span>
                      )}
                    </span>
                    {(summary.secondaryText || summary.detail) && (
                      <span className="block break-words text-ink-muted" title={summary.detail || summary.secondaryText}>
                        {[plain(summary.secondaryText), summary.detail ? clip(summary.detail, 80) : ""].filter(Boolean).join(": ")}
                      </span>
                    )}
                  </span>
                  {summary.stateTone === "bad" && !summary.failedModel && <Badge tone="bad">{plain(summary.stateLabel)}</Badge>}
                  <time className="shrink-0 text-xs text-ink-muted" title={fmtDateTime(r.ts_unix_ms)}>
                    {fmtWhen(r.ts_unix_ms)}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
