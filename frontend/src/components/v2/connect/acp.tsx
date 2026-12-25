// ACP agents: coding programs on this computer that the agents can hand work to.
//
// The daemon looks for them; nothing is installed from here. The page says which are there,
// and gives the command that installs one that is not.
import * as React from "react";
import { Copy, ExternalLink, RefreshCw } from "lucide-react";
import { getJSON } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { ACP_DESCRIPTION, ACP_NO_DEFAULT_HINT, acpGroups, type ACPAgentStatus, type ACPInventory } from "@/lib/acp";

export function AcpV2() {
  const [inv, setInv] = React.useState<ACPInventory | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const reload = React.useCallback(async () => {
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
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const { installed, others } = React.useMemo(() => acpGroups(inv), [inv]);

  return (
    <Page
      title="ACP Agents"
      description={ACP_DESCRIPTION}
      className="gap-section"
      actions={
        <Button variant="ghost" size="icon" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {err ? (
        <ErrorState title="The programs could not be read" message={err} onRetry={() => void reload()} />
      ) : !inv ? (
        <LoadingState label="ACP Agents" />
      ) : inv.agents.length === 0 ? (
        <EmptyState title="No program is known" description="The coding programs AGEZT knows about appear here." />
      ) : (
        <>
          <Section title="Installed">
            {installed.length > 0 ? (
              <Programs label="Installed" items={installed} />
            ) : (
              <p className="text-sm text-ink-muted">None of them is installed on this computer yet.</p>
            )}
          </Section>
          {others.length > 0 && (
            <Section title="Not installed">
              <Programs label="Not installed" items={others} />
            </Section>
          )}
          <Disclosure summary="How agents use them">
            <div className="flex max-w-prose flex-col gap-row-gap px-field-gap pt-field-gap text-sm text-ink-secondary">
              <p>
                Ask an agent to give the work to one of them by name.
                {installed.length > 0 && " The installed ones are called "}
                {installed.map((a, i) => (
                  <React.Fragment key={a.slug}>
                    {i > 0 && (i === installed.length - 1 ? " and " : ", ")}
                    <code className="font-mono text-xs">{a.slug}</code>
                  </React.Fragment>
                ))}
                {installed.length > 0 && "."}
              </p>
              {inv.active_command ? (
                <p>
                  Without a name it uses <code className="break-all font-mono text-xs">{inv.active_command}</code>.
                </p>
              ) : (
                <p>{ACP_NO_DEFAULT_HINT}</p>
              )}
              <p>
                A program that speaks ACP but is not listed here works too, when its command is set as the default.
                {inv.os && ` Searched on ${inv.os}.`}
              </p>
            </div>
          </Disclosure>
        </>
      )}
    </Page>
  );
}

function Programs({ label, items }: { label: string; items: ACPAgentStatus[] }) {
  return (
    <ul aria-label={label} className="divide-y divide-line-subtle border-y border-line-subtle">
      {items.map((a) => (
        <li key={a.slug} className="flex flex-col gap-1 py-inline">
          <div className="flex flex-wrap items-baseline gap-x-row-gap gap-y-1">
            <h3 className="text-base font-semibold text-ink-primary">{a.name}</h3>
            {a.active && <Badge tone="accent">Default</Badge>}
            {a.installed && a.version && (
              <span className="break-all text-sm text-ink-muted" title={a.path}>
                {a.version}
              </span>
            )}
            {a.docs && (
              <a
                href={a.docs}
                target="_blank"
                rel="noreferrer"
                aria-label={`Help for ${a.name}`}
                className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
              >
                Help <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </div>
          {a.description && <p className="max-w-prose text-sm text-ink-muted">{a.description}</p>}
          {a.installed ? (
            <Command text={a.command} label={`Copy the command that starts ${a.name}`} />
          ) : (
            a.install && <Command text={a.install} label={`Copy the command that installs ${a.name}`} />
          )}
        </li>
      ))}
    </ul>
  );
}

function Command({ text, label }: { text: string; label: string }) {
  const { toast } = useUI();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast("Command copied", "success");
    } catch {
      // Without https, or when the person said no, the browser does not let a page copy.
      toast("The command could not be copied", "error");
    }
  }
  return (
    <div className="flex min-w-0 items-center gap-field-gap">
      <code className="min-w-0 break-all font-mono text-xs text-ink-secondary">{text}</code>
      <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => void copy()} title="Copy" aria-label={label}>
        <Copy />
      </Button>
    </div>
  );
}
