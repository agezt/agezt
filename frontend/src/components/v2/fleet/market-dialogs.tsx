// The two marketplace dialogs — ONE implementation, both shells.
//
// WHY THIS EXISTS
//
// The legacy marketplace page hand-rolled its dialogs: a `MarketModal` div
// with `role="dialog"` and `aria-modal`, an overlay that closed on click, and
// no focus trap, no Escape handling and no focus restore. It was on the
// hand-rolled-dialog ledger (`src/ds.v2.test.ts`) for exactly that reason, and
// the ledger entry is paid HERE — by deleting the hand-rolled modal and drawing
// both dialogs on the V2 Radix skin instead.
//
// Both shells render these: the V2 row
// (`components/v2/fleet/market.tsx`) and the legacy page
// (`features/market/components/page.tsx`), which the console still serves while
// the V2 flag is off. The operator sees the same dialog either way, so a fix to
// one is a fix to both — and there is no second modal left to drift.
//
// Every sentence, tone and threshold these dialogs draw with comes from
// `lib/market.ts`; this file is presentation only.
//
// It also carries `MarketProgressList` — the streamed install/uninstall steps.
// That is not a dialog, but it is the same kind of thing: one rendering both
// shells draw, so a step that shows a red shield in one surface cannot show a
// green tick in the other.
import * as React from "react";
import {
  Check,
  Download,
  Globe,
  Package,
  Plus,
  RefreshCw,
  RotateCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
  Store,
  Terminal,
  Trash2,
  TrendingUp,
} from "lucide-react";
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
import { Markdown } from "@/components/Markdown";
import {
  compactCount,
  marketFindingTitle,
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

/**
 * The remote-marketplace sources panel: what is wired, what a sync reports, and
 * the form that adds one.
 *
 * The add form's fields are the DIALOG's own state — they are dialog-local, and
 * the surface behind it only ever hears `onAdd`. `onAdd` resolves true when the
 * daemon accepted the source, so a rejected URL keeps what the operator typed
 * instead of wiping it.
 */
export function MarketSourcesDialog({
  open,
  onOpenChange,
  sources,
  syncing,
  onAdd,
  onRemove,
  onSync,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: MarketSource[];
  syncing: boolean;
  /** Resolves true when the daemon accepted the source, so the form can clear. */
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
          <Globe className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <DialogTitle>Remote marketplaces</DialogTitle>
            <DialogDescription>{marketSourceSentence(sources.length)}</DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={syncing || sources.length === 0}
            onClick={() => onSync()}
            title="Sync every source"
          >
            <RotateCw className={syncing ? "size-3.5 animate-spin" : "size-3.5"} />
            Sync all
          </Button>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <p className="rounded-control border border-accent/30 bg-accent/5 p-inline text-xs leading-relaxed text-ink-muted">
            Remote packs are verified on sync: content is SHA-256 pinned, signatures are checked against a
            source&apos;s pinned key, and every pack runs the same pre-install security review as built-ins.
            Unsigned packs still install (default-allow), just flagged.
          </p>

          {sources.length === 0 ? (
            <p className="rounded-control border border-line-default bg-surface-sunken p-inline text-xs text-ink-muted">
              No remote sources yet. Add a marketplace.json URL below; its packs appear in the gallery after
              sync.
            </p>
          ) : (
            <ul className="space-y-field-gap">
              {sources.map((s) => (
                <li
                  key={s.name}
                  className="flex items-center gap-row-gap rounded-control border border-line-subtle px-row-gap py-field-gap text-xs"
                >
                  <span className="font-medium text-ink-primary">{s.name}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-ink-muted">{s.url}</span>
                  {s.pubkey ? (
                    <ShieldCheck
                      className="size-3.5 shrink-0 text-status-good"
                      aria-label="signer key pinned"
                    />
                  ) : (
                    <ShieldQuestion
                      className="size-3.5 shrink-0 text-ink-muted"
                      aria-label="no signer key pinned"
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={syncing}
                    onClick={() => onSync(s.name)}
                    title="Sync"
                    aria-label={`Sync ${s.name}`}
                  >
                    <RotateCw className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onRemove(s.name)}
                    title="Remove"
                    aria-label={`Remove ${s.name}`}
                  >
                    <Trash2 className="size-3.5 text-status-bad" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-field-gap border-t border-line-default pt-block sm:grid-cols-[1fr_10rem_auto] sm:items-end">
            <Field id="market-source-url" label="Marketplace URL">
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://.../marketplace.json"
                className="h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </Field>
            <Field id="market-source-name" label="Source name">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="name"
                className="h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </Field>
            <Button
              variant="primary"
              size="md"
              disabled={!url.trim() || adding}
              onClick={() => void submit()}
            >
              <Plus className="size-3.5" />
              Add
            </Button>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The full pack page: the security review in full, the contents, and the pack's
 * README rendered — so the operator can read exactly what the agent will be
 * instructed with BEFORE installing, the way a serious registry shows a package
 * page.
 *
 * It is a dialog rather than a route because a pack is not an address: the
 * operator opens it from a row, reads it, and returns to the same row.
 */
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
  const VetIcon = tone.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <Store className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <DialogTitle className="flex flex-wrap items-center gap-row-gap">
              <span>{pack.name}</span>
              <span className="font-mono text-xs font-normal text-ink-muted">{pack.version}</span>
              {pack.signed ? (
                <span title={marketTrustTitle(true)}>
                  <ShieldCheck className="size-3.5 text-status-good" aria-label="signed" />
                </span>
              ) : (
                <span title={marketTrustTitle(false)}>
                  <ShieldQuestion className="size-3.5 text-ink-muted" aria-label="unsigned" />
                </span>
              )}
              {pack.featured && (
                <Sparkles className="size-3.5 text-accent" aria-label="editor's pick" />
              )}
            </DialogTitle>
            {pack.description && <DialogDescription>{pack.description}</DialogDescription>}
          </div>
        </DialogHeader>

        <DialogBody className="space-y-block">
          <div className="flex flex-wrap items-center gap-row-gap">
            {pack.category && <Badge tone="neutral">{pack.category}</Badge>}
            {vet && (
              <Badge tone={tone.tone} title={marketFindingTitle(findings.length)}>
                <VetIcon className="size-3" />
                {tone.label}
                {findings.length > 0 ? ` (${findings.length})` : ""}
              </Badge>
            )}
            {(pack.downloads ?? 0) > 0 && (
              <Badge tone="neutral">
                <TrendingUp className="size-3" />
                {compactCount(pack.downloads ?? 0)} installs
              </Badge>
            )}
            <div className="ml-auto flex items-center gap-row-gap">
              {pack.installed ? (
                <>
                  {pack.update_available && (
                    <Button variant="primary" size="sm" disabled={busy} onClick={onInstall}>
                      {busy ? (
                        <RefreshCw className="size-3.5 animate-spin" />
                      ) : (
                        <RotateCw className="size-3.5" />
                      )}
                      Update
                    </Button>
                  )}
                  <Button variant="danger" size="sm" disabled={busy} onClick={onUninstall}>
                    <Trash2 className="size-3.5" />
                    Uninstall
                  </Button>
                </>
              ) : (
                <Button variant="primary" size="sm" disabled={busy} onClick={onInstall}>
                  {busy ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  Install
                </Button>
              )}
            </div>
          </div>

          {progress && progress.length > 0 && <MarketProgressList steps={progress} />}

          {findings.length > 0 && (
            <section className="space-y-field-gap">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Security review
              </h3>
              <ul className="space-y-field-gap">
                {findings.map((f, i) => {
                  const severity = marketFindingTone(f.severity);
                  return (
                    <li
                      key={i}
                      className={
                        severity === "bad"
                          ? "flex items-start gap-row-gap rounded-control border border-status-bad/30 bg-status-bad/5 px-row-gap py-field-gap text-xs"
                          : severity === "warn"
                            ? "flex items-start gap-row-gap rounded-control border border-status-warn/30 bg-status-warn/5 px-row-gap py-field-gap text-xs"
                            : "flex items-start gap-row-gap rounded-control border border-line-default bg-surface-sunken px-row-gap py-field-gap text-xs"
                      }
                    >
                      <Badge tone={severity}>{f.severity}</Badge>
                      <span className="min-w-0 text-ink-secondary">
                        <span className="font-mono text-ink-muted">{f.where}</span> — {f.detail}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="grid gap-block sm:grid-cols-3">
            <ContentColumn icon={Package} label="Skills" count={contents.skills}>
              {detail === "loading" || !d ? (
                <span className="text-ink-muted">loading…</span>
              ) : d.skills.length === 0 ? (
                <span className="text-ink-muted">none</span>
              ) : (
                d.skills.map((s, i) => (
                  <div key={i} className="text-ink-primary">
                    {s.name}
                    {s.description && (
                      <span className="block text-[11px] text-ink-muted">{s.description}</span>
                    )}
                  </div>
                ))
              )}
            </ContentColumn>
            <ContentColumn icon={Server} label="MCP servers" count={contents.mcp}>
              {d && d.mcp_servers.length > 0 ? (
                d.mcp_servers.map((m, i) => (
                  <div key={i} className="text-ink-primary">
                    {m}
                  </div>
                ))
              ) : (
                <span className="text-ink-muted">none</span>
              )}
            </ContentColumn>
            <ContentColumn icon={Terminal} label="CLI tools" count={contents.tools}>
              {d && d.tools.length > 0 ? (
                d.tools.map((t, i) => (
                  <div key={i} className="font-mono text-ink-primary">
                    {t}
                  </div>
                ))
              ) : (
                <span className="text-ink-muted">none</span>
              )}
            </ContentColumn>
          </section>

          {readme && (
            <section className="space-y-field-gap">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Readme
              </h3>
              <div className="rounded-control border border-line-default bg-surface-sunken p-inline">
                <Markdown source={readme} />
              </div>
            </section>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** One contents column: a labelled list, or the word "none". */
function ContentColumn({
  icon: Icon,
  label,
  count,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  /** The catalogue's own count for this column — read before the contents load. */
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-field-gap">
      <div className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-wide text-ink-muted">
        <Icon className="size-3" />
        {label}
        <span className="tabular-nums opacity-70">({count})</span>
      </div>
      <div className="space-y-field-gap text-xs">{children}</div>
    </div>
  );
}

/** The streamed install/uninstall steps (vet/skill/mcp/tool/done), as they land. */
export function MarketProgressList({ steps }: { steps: MarketStep[] }) {
  return (
    <ul className="space-y-field-gap rounded-control border border-line-subtle bg-surface-sunken px-row-gap py-field-gap text-xs">
      {steps.map((s, i) => (
        <li key={i} className="flex items-center gap-row-gap font-mono">
          {s.ok ? (
            <Check className="size-3 shrink-0 text-status-good" />
          ) : (
            <ShieldAlert className="size-3 shrink-0 text-status-bad" />
          )}
          <span className="text-ink-muted">{s.stage}</span>
          {s.name && <span className="text-ink-primary">{s.name}</span>}
          {s.detail && <span className="truncate text-ink-muted">— {s.detail}</span>}
        </li>
      ))}
    </ul>
  );
}
