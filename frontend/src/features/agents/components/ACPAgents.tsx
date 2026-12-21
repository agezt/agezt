import { useEffect, useMemo, useState } from "react";
import {
  Plug, RefreshCw, Cpu, PackageCheck, PackageX, Boxes, ExternalLink, Star, Copy,
} from "lucide-react";
import { getJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorText } from "@/components/JsonView";
import { useUI } from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { Disclosure } from "@/components/ui/disclosure";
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
  ACP_TITLE,
  acpCensus,
  acpCopiedToast,
  acpHostSummary,
  acpInstalledTone,
  acpMissingTone,
  acpUsageHint,
  type ACPAgentStatus,
  type ACPInventory,
} from "@/lib/acp";

// ACP Agents — discovery of the Agent Client Protocol coding agents installed on
// this host (Gemini CLI, Claude Code's adapter, Codex, …). AGEZT can delegate a
// task to any installed one via the acp_agent tool. Detection runs in the Go
// backend (kernel/acpcatalog); this view renders what's available and how to use
// it. Read-only.
export function ACPAgents() {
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
    reload();
  }, []);

  const agents = inv?.agents || [];
  const cen = useMemo(() => acpCensus(inv), [inv]);

  return (
    <Page
      icon={Plug}
      title={ACP_TITLE}
      description={ACP_DESCRIPTION}
      width="wide"
      actions={
        <Button variant="ghost" size="sm" onClick={reload} disabled={loading} title={ACP_REFRESH_TITLE}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </Button>
      }
    >
      {inv && (
        <div className="grid grid-cols-3 gap-2">
          <BigStat icon={Boxes} label={ACP_STAT_CATALOG} value={cen.total} tone="muted" />
          <BigStat icon={PackageCheck} label={ACP_STAT_INSTALLED} value={cen.installed} tone={acpInstalledTone(cen.installed)} />
          <BigStat icon={PackageX} label={ACP_STAT_MISSING} value={cen.missing} tone={acpMissingTone(cen.missing)} />
        </div>
      )}

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !inv ? (
        <SkeletonList count={3} lines={2} />
      ) : agents.length === 0 ? (
        <EmptyState icon={Plug} title={ACP_EMPTY_TITLE} hint={ACP_EMPTY_HINT} />
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {agents.map((a) => (
            <AgentCard key={a.slug} a={a} onCopy={(text, what) => {
              void navigator.clipboard?.writeText(text);
              ui.toast(acpCopiedToast(what), "success");
            }} />
          ))}
        </div>
      )}

      <Disclosure
        summary={
          <span className="text-xs font-semibold uppercase tracking-normal text-muted">
            {acpHostSummary(inv)}
          </span>
        }
      >
        <div className="flex flex-col gap-2 px-2 pb-1">
          {inv && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Cpu className="size-3" /> {inv.os}
              </span>
              {inv.active_command ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                  {ACP_HOST_DEFAULT_PREFIX}
                  <code className="rounded bg-card px-1.5 py-0.5 font-mono text-xs text-accent">{inv.active_command}</code>
                </span>
              ) : (
                <span className="text-[11px] text-muted">
                  {ACP_HOST_NO_DEFAULT_HINT}
                </span>
              )}
            </div>
          )}
          <p className="text-[11px] text-muted">
            {ACP_HOST_HINT}
          </p>
        </div>
      </Disclosure>
    </Page>
  );
}

function AgentCard({ a, onCopy }: { a: ACPAgentStatus; onCopy: (text: string, what: string) => void }) {
  return (
    <div className={cn("glass flex flex-col gap-2 rounded-xl p-3", !a.installed && "border-border/60")}>
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">{a.name}</span>
        {a.active && (
          <span title={ACP_DEFAULT_TITLE} className="inline-flex items-center gap-0.5 text-accent2">
            <Star className="size-3.5 fill-current" />
          </span>
        )}
        {a.installed ? <Badge variant="good">{ACP_INSTALLED_LABEL}</Badge> : <Badge variant="default" className="text-muted">{ACP_MISSING_LABEL}</Badge>}
        <span className="ml-auto font-mono text-xs text-muted">{a.slug}</span>
      </div>

      {a.description && <div className="text-[11px] text-muted">{a.description}</div>}

      {a.installed && a.version && (
        <div className="truncate font-mono text-xs text-foreground/70" title={a.path}>{a.version}</div>
      )}

      {/* Launch command (installed) or install hint (missing) */}
      {a.installed ? (
        <button
          onClick={() => onCopy(a.command, "command")}
          title={ACP_COPY_COMMAND_TITLE}
          className="group flex items-center gap-1 truncate rounded bg-card px-1.5 py-1 text-left font-mono text-xs text-muted hover:text-accent"
        >
          <Copy className="size-3 shrink-0 opacity-0 group-hover:opacity-100" />
          <span className="truncate">$ {a.command}</span>
        </button>
      ) : a.install ? (
        <button
          onClick={() => onCopy(a.install!, "install command")}
          title={ACP_COPY_INSTALL_TITLE}
          className="group flex items-center gap-1 truncate rounded bg-card px-1.5 py-1 text-left font-mono text-xs text-muted hover:text-accent"
        >
          <Copy className="size-3 shrink-0 opacity-0 group-hover:opacity-100" />
          <span className="truncate">{a.install}</span>
        </button>
      ) : null}

      <div className="mt-auto flex items-center gap-2 pt-1 text-xs text-muted">
        <span className="truncate">{acpUsageHint(a)}</span>
        {a.docs && (
          <a
            href={a.docs}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-0.5 shrink-0 hover:text-accent"
            title={ACP_DOCS_TITLE}
          >
            {ACP_DOCS_LABEL} <ExternalLink className="size-3" />
          </a>
        )}
      </div>
    </div>
  );
}

const STAT_TONE = {
  accent: { fg: "text-accent", ring: "border-accent/40 bg-card" },
  good: { fg: "text-good", ring: "border-good/40 bg-card" },
  warn: { fg: "text-warn", ring: "border-warn/40 bg-card" },
  bad: { fg: "text-bad", ring: "border-bad/40 bg-card" },
  muted: { fg: "", ring: "" },
} as const;

function BigStat({ icon: Icon, label, value, tone = "muted" }: { icon: typeof Boxes; label: string; value: number | string; tone?: keyof typeof STAT_TONE }) {
  const t = STAT_TONE[tone];
  return (
    <div className={cn("rounded-xl p-2.5", tone === "muted" ? "glass" : cn("border", t.ring))}>
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-normal text-muted">
        <Icon className={cn("size-3", t.fg)} /> {label}
      </div>
      <div className={cn("mt-0.5 text-lg font-semibold tabular-nums", t.fg)}>{value}</div>
    </div>
  );
}
