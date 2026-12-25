// The marketplace's two dialogs, where packs come from and one pack in full, and the steps an
// install prints while it runs.
import * as React from "react";
import { Check, RotateCw, Trash2, X } from "lucide-react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Badge, Button } from "@/components/ui/v2/button";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { ActionsMenu, Unread } from "@/components/v2/fleet/parts";
import { count, plain } from "@/components/v2/fleet/words";
import { Markdown } from "@/components/Markdown";
import {
  compactCount,
  marketFindingTone,
  marketPackContents,
  marketReadme,
  marketSourceSentence,
  marketTrustTitle,
  marketVetTone,
  type MarketSource,
  type MarketStep,
  type Pack,
  type PackDetails,
} from "@/lib/market";

/** Where packs come from. `onAdd` answers true when the source was taken, so a refused address
 *  stays in the form. */
export function MarketSourcesDialog({
  open,
  onOpenChange,
  sources,
  error,
  onRetry,
  syncing,
  onAdd,
  onRemove,
  onSync,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: MarketSource[];
  /** Why the list could not be read. */
  error?: string | null;
  onRetry?: () => void;
  syncing: boolean;
  onAdd: (url: string, name: string) => Promise<boolean>;
  onRemove: (name: string) => void;
  onSync: (name?: string) => void;
}) {
  const [url, setUrl] = React.useState("");
  const [name, setName] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  async function submit() {
    const trimmed = url.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    try {
      if (await onAdd(trimmed, name.trim())) {
        setUrl("");
        setName("");
      }
    } finally {
      setAdding(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>Sources</DialogTitle>
            <DialogDescription>
              Packs come from here. Every pack is checked before it is installed, and you see what was found.
            </DialogDescription>
          </div>
          <Button size="sm" disabled={syncing || sources.length === 0} onClick={() => onSync()} title="Look for new packs in every source">
            {syncing ? "Syncing…" : "Sync all"}
          </Button>
        </DialogHeader>

        <DialogBody className="space-y-block">
          {error ? (
            <Unread reads={[{ what: "your sources", error }]} onRetry={() => onRetry?.()} />
          ) : sources.length === 0 ? (
            <p className="text-sm text-ink-muted">No source yet. The built-in packs are always there.</p>
          ) : (
            <ul aria-label={marketSourceSentence(sources.length)} className="divide-y divide-line-subtle">
              {sources.map((s) => (
                <li key={s.name} className="flex items-center gap-inline py-field-gap text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink-primary">{s.name}</p>
                    <p className="break-all font-mono text-xs text-ink-muted">{s.url}</p>
                    <p className="text-xs text-ink-muted">{s.pubkey ? "Signatures are checked against its key" : "It has no key, so signatures cannot be checked"}</p>
                  </div>
                  <ActionsMenu
                    of={s.name}
                    actions={[
                      { label: "Sync", icon: RotateCw, disabled: syncing, onSelect: () => onSync(s.name) },
                      { label: "Remove", icon: Trash2, danger: true, onSelect: () => onRemove(s.name) },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}

          <form
            className="grid gap-block border-t border-line-subtle pt-block sm:grid-cols-[1fr_10rem_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Field id="market-source-url" label="Marketplace URL">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/marketplace.json" />
            </Field>
            <Field id="market-source-name" label="Source name">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" />
            </Field>
            <Button type="submit" variant="primary" disabled={!url.trim() || adding}>
              Add
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** One pack in full, so what an agent will be told can be read before it is installed. */
export function MarketPackDialog({
  open,
  onOpenChange,
  pack,
  detail,
  busy,
  progress,
  onInstall,
  onUninstall,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pack: Pack;
  detail: PackDetails | "loading" | undefined;
  busy: boolean;
  progress?: MarketStep[];
  onInstall: () => void;
  onUninstall: () => void;
}) {
  const d = detail && detail !== "loading" ? detail : null;
  const readme = marketReadme(d);
  const contents = marketPackContents(pack);
  const vet = d?.vet;
  const findings = vet?.findings ?? [];
  const tone = marketVetTone(vet?.verdict);
  const facts = [
    pack.category,
    pack.version && `version ${pack.version}`,
    pack.signed ? "signed by its publisher" : "not signed",
    pack.featured && "editor’s pick",
    (pack.downloads ?? 0) > 0 && `installed ${compactCount(pack.downloads ?? 0)} times`,
  ].filter(Boolean);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{pack.name}</DialogTitle>
            {pack.description && <DialogDescription>{pack.description}</DialogDescription>}
          </div>
        </DialogHeader>

        <DialogBody className="space-y-gutter">
          <div className="flex flex-wrap items-center justify-between gap-inline">
            <p className="min-w-0 text-sm text-ink-muted" title={marketTrustTitle(pack.signed)}>
              {plain(facts.join(", "))}
            </p>
            <span className="flex gap-field-gap">
              {(!pack.installed || pack.update_available) && (
                <Button variant="primary" disabled={busy} onClick={onInstall}>
                  {pack.installed ? "Update" : "Install"}
                </Button>
              )}
              {pack.installed && (
                <Button variant="danger" disabled={busy} onClick={onUninstall}>
                  Uninstall
                </Button>
              )}
            </span>
          </div>

          {progress && progress.length > 0 && <MarketProgressList steps={progress} />}

          {vet && (
            <section className="space-y-field-gap">
              <h3 className="flex flex-wrap items-center gap-row-gap text-base font-semibold text-ink-primary">
                Security review <Badge tone={tone.tone}>{tone.label}</Badge>
              </h3>
              {findings.length === 0 ? (
                <p className="text-sm text-ink-muted">Nothing risky was found.</p>
              ) : (
                <ul className="divide-y divide-line-subtle">
                  {findings.map((f, i) => (
                    <li key={i} className="flex items-start gap-row-gap py-field-gap text-sm">
                      <Badge tone={marketFindingTone(f.severity)}>{plain(f.severity)}</Badge>
                      <span className="min-w-0 break-words text-ink-secondary">
                        {f.detail} <code className="font-mono text-xs text-ink-muted">{f.where}</code>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="grid gap-block sm:grid-cols-3">
            <ContentColumn label="Skills" n={contents.skills} loading={!d}>
              {(d?.skills ?? []).map((s, i) => (
                <li key={i}>
                  <span className="break-words text-ink-primary">{s.name}</span>
                  {s.description && <span className="block text-ink-muted">{s.description}</span>}
                </li>
              ))}
            </ContentColumn>
            <ContentColumn label="MCP servers" n={contents.mcp} loading={!d}>
              {(d?.mcp_servers ?? []).map((m, i) => (
                <li key={i} className="break-words text-ink-primary">
                  {m}
                </li>
              ))}
            </ContentColumn>
            <ContentColumn label="Command line tools" n={contents.tools} loading={!d}>
              {(d?.tools ?? []).map((t, i) => (
                <li key={i}>
                  <code className="font-mono text-xs text-ink-primary">{t}</code>
                </li>
              ))}
            </ContentColumn>
          </section>

          {readme && (
            <section className="space-y-field-gap">
              <h3 className="text-base font-semibold text-ink-primary">Readme</h3>
              <Markdown source={readme} />
            </section>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** What the catalogue counts for this kind, and the names once they were read. */
function ContentColumn({
  label,
  n,
  loading,
  children,
}: {
  label: string;
  n: number;
  loading: boolean;
  children: React.ReactNode[];
}) {
  return (
    <div className="space-y-field-gap text-sm">
      <h3 className="font-medium text-ink-primary">
        {label} <span className="font-normal tabular-nums text-ink-muted">{n}</span>
      </h3>
      {loading && n > 0 ? (
        <p className="text-ink-muted">Loading…</p>
      ) : children.length === 0 ? (
        <p className="text-ink-muted">{n > 0 ? `${count(n, "name")} could not be read.` : "None."}</p>
      ) : (
        <ul className="space-y-field-gap">{children}</ul>
      )}
    </div>
  );
}

/** The steps of an install, as they land. */
export function MarketProgressList({ steps }: { steps: MarketStep[] }) {
  return (
    <ul aria-label="Progress" className="mt-field-gap space-y-1 rounded-xl bg-surface-sunken p-inline text-sm">
      {steps.map((s, i) => (
        <li key={i} className="flex items-start gap-field-gap">
          {s.ok ? (
            <Check className="mt-0.5 size-4 shrink-0 text-status-good" aria-label="Done" />
          ) : (
            <X className="mt-0.5 size-4 shrink-0 text-status-bad" aria-label="Failed" />
          )}
          <span className="min-w-0 break-words text-ink-primary">
            {plain(s.stage)}
            {s.name ? ` ${s.name}` : ""}
            {s.detail && <span className="text-ink-muted">: {s.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
