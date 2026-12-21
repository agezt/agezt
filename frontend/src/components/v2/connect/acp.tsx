// V2 ACP Agents — Connect › Integrations › ACP Agents (V2-3g-4).
//
// WHY THIS EXISTS
//
// ACP Agents is the discovery view for the Agent Client Protocol coding agents
// on this host: the inventory census in three tiles, one card per agent (its
// state badge, default star, version, the copyable launch command or install
// hint, the usage line and the docs link) and the host disclosure. The legacy
// page answered with a flat glass grid, a hand-rolled disclosure and every
// sentence inline; the V2 layer may not import a feature (R2), so the copy and
// display rules moved UP to `lib/acp.ts` and BOTH shells read the same one.
//
// This is the same contract on the V2 layer:
//
//   - the census is three `StatTile`s — catalog, installed, missing — with the
//     installed/missing tones derived in `lib/acp.ts`;
//   - the agents are one list of cards with the V2 badges and buttons;
//   - the host section is the V2 `Accordion`, whose summary says when no
//     default agent is configured;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, an empty catalog is the shared `EmptyState`.
import { useEffect, useMemo, useState } from "react";
import {
  Boxes,
  Copy,
  Cpu,
  ExternalLink,
  PackageCheck,
  PackageX,
  Plug,
  RefreshCw,
  Star,
} from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/v2/controls";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import {
  ACP_COPY_COMMAND_TITLE,
  ACP_COPY_INSTALL_TITLE,
  ACP_DEFAULT_TITLE,
  ACP_DESCRIPTION,
  ACP_DOCS_LABEL,
  ACP_DOCS_TITLE,
  ACP_EMPTY_HINT,
  ACP_EMPTY_TITLE,
  ACP_HOST_DEFAULT_PREFIX,
  ACP_HOST_HINT,
  ACP_HOST_NO_DEFAULT_HINT,
  ACP_INSTALLED_LABEL,
  ACP_MISSING_LABEL,
  ACP_REFRESH_TITLE,
  ACP_STAT_CATALOG,
  ACP_STAT_INSTALLED,
  ACP_STAT_MISSING,
  acpCensus,
  acpCopiedToast,
  acpHostSummary,
  acpInstalledTone,
  acpMissingTone,
  acpUsageHint,
  type ACPAgentStatus,
  type ACPInventory,
} from "@/lib/acp";

export function AcpV2() {
  const ui = useUI();
  const [inv, setInv] = useState<ACPInventory | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function reload() {
    setLoading(true);
    try {
      const d = await getJSON("/api/acp/agents");
      setInv({ ...d, agents: d.agents ?? [] });
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const agents = inv?.agents || [];
  const cen = useMemo(() => acpCensus(inv), [inv]);

  function copy(text: string, what: string) {
    void navigator.clipboard?.writeText(text);
    ui.toast(acpCopiedToast(what), "success");
  }

  return (
    <Page
      icon={Plug}
      title="ACP Agents"
      description={ACP_DESCRIPTION}
      width="wide"
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void reload()}
          disabled={loading}
          aria-label={ACP_REFRESH_TITLE}
          title={ACP_REFRESH_TITLE}
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
        </Button>
      }
    >
      {inv && (
        <StatGrid className="lg:grid-cols-3">
          <StatTile icon={Boxes} label={ACP_STAT_CATALOG} value={cen.total} tone="muted" />
          <StatTile
            icon={PackageCheck}
            label={ACP_STAT_INSTALLED}
            value={cen.installed}
            tone={acpInstalledTone(cen.installed)}
          />
          <StatTile
            icon={PackageX}
            label={ACP_STAT_MISSING}
            value={cen.missing}
            tone={acpMissingTone(cen.missing)}
          />
        </StatGrid>
      )}

      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !inv ? (
        <LoadingState label="ACP Agents" />
      ) : agents.length === 0 ? (
        <EmptyState icon={Plug} title={ACP_EMPTY_TITLE} description={ACP_EMPTY_HINT} />
      ) : (
        <ul aria-label="ACP agents" className="grid gap-block sm:grid-cols-2 xl:grid-cols-3">
          {agents.map((a) => (
            <li key={a.slug}>
              <AgentCard a={a} onCopy={copy} />
            </li>
          ))}
        </ul>
      )}

      <Accordion
        type="single"
        collapsible
        className="rounded-control border border-line-subtle bg-surface-raised px-inline"
      >
        <AccordionItem value="host" className="border-b-0">
          <AccordionTrigger className="text-xs">{acpHostSummary(inv)}</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-row-gap">
              {inv && (
                <div className="flex flex-wrap items-center gap-row-gap">
                  <span className="inline-flex items-center gap-field-gap text-[11px] text-ink-muted">
                    <Cpu className="size-3" /> {inv.os}
                  </span>
                  {inv.active_command ? (
                    <span className="inline-flex items-center gap-field-gap text-[11px] text-ink-muted">
                      {ACP_HOST_DEFAULT_PREFIX}
                      <code className="rounded-control border border-line-subtle bg-surface-inset px-field-gap py-0.5 font-mono text-xs text-accent">
                        {inv.active_command}
                      </code>
                    </span>
                  ) : (
                    <span className="text-[11px] text-ink-muted">{ACP_HOST_NO_DEFAULT_HINT}</span>
                  )}
                </div>
              )}
              <p className="text-[11px] text-ink-muted">{ACP_HOST_HINT}</p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </Page>
  );
}

function AgentCard({
  a,
  onCopy,
}: {
  a: ACPAgentStatus;
  onCopy: (text: string, what: string) => void;
}) {
  return (
    <section
      aria-label={a.name}
      className={cn(
        "flex h-full flex-col gap-row-gap rounded-control border bg-surface-raised p-inline",
        a.installed ? "border-line-subtle" : "border-line-default",
      )}
    >
      <div className="flex items-center gap-field-gap">
        <span className="text-sm font-semibold text-ink-primary">{a.name}</span>
        {a.active && (
          <span title={ACP_DEFAULT_TITLE} className="inline-flex items-center text-accent">
            <Star className="size-3.5 fill-current" />
          </span>
        )}
        {a.installed ? (
          <Badge tone="good">{ACP_INSTALLED_LABEL}</Badge>
        ) : (
          <Badge>{ACP_MISSING_LABEL}</Badge>
        )}
        <span className="ml-auto font-mono text-xs text-ink-muted">{a.slug}</span>
      </div>

      {a.description && <div className="text-xs text-ink-muted">{a.description}</div>}

      {a.installed && a.version && (
        <div className="truncate font-mono text-xs text-ink-secondary" title={a.path}>
          {a.version}
        </div>
      )}

      {a.installed ? (
        <button
          type="button"
          onClick={() => onCopy(a.command, "command")}
          title={ACP_COPY_COMMAND_TITLE}
          className="group flex items-center gap-field-gap truncate rounded-control border border-line-subtle bg-surface-inset px-field-gap py-1 text-left font-mono text-xs text-ink-muted transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
          <span className="truncate">$ {a.command}</span>
        </button>
      ) : a.install ? (
        <button
          type="button"
          onClick={() => onCopy(a.install!, "install command")}
          title={ACP_COPY_INSTALL_TITLE}
          className="group flex items-center gap-field-gap truncate rounded-control border border-line-subtle bg-surface-inset px-field-gap py-1 text-left font-mono text-xs text-ink-muted transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
          <span className="truncate">{a.install}</span>
        </button>
      ) : null}

      <div className="mt-auto flex items-center gap-field-gap pt-1 text-xs text-ink-muted">
        <span className="truncate">{acpUsageHint(a)}</span>
        {a.docs && (
          <a
            href={a.docs}
            target="_blank"
            rel="noreferrer"
            title={ACP_DOCS_TITLE}
            className="ml-auto inline-flex shrink-0 items-center gap-0.5 hover:text-accent"
          >
            {ACP_DOCS_LABEL} <ExternalLink className="size-3" />
          </a>
        )}
      </div>
    </section>
  );
}
