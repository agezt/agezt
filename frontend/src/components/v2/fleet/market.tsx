// V2 Marketplace — what this agent can be GIVEN, as a table you can vet.
//
// WHY THIS EXISTS
//
// The marketplace answers one question: what capability packs exist, and which
// of them may I hand to my agents? The legacy page answered it with a featured
// strip of glass cards, a grid of glass cards, and a hand-rolled modal per pack.
// The shape was right and the pieces were not: a pack's trust posture, its
// contents and its install state were three different ideas scattered across
// three card layouts, the "sort" control was a native `<select>` that could not
// say what it was sorting by, and the front strip and the grid below it printed
// the same pack twice on one screen.
//
// So this is a TABLE of packs, with the census in tiles above it:
//
//   - the tiles answer "what is in this catalogue?" before the operator reads a
//     row — how many packs, how many are installed, how many are signed, and how
//     many have an update waiting;
//   - a pack row says the same things the card said (version, trust, contents,
//     installs) in one line, and opens the pack's own page;
//   - the filter row is one row: search, order, category chips, and the
//     installed-only switch;
//   - the pack's page and the sources panel are the SHARED dialogs
//     (`market-dialogs.tsx`) the legacy page renders too.
//
// THE RULES ARE SHARED
//
// Every rule this row draws with — which packs a filter leaves, how they are
// ordered, what a signing posture is called, what an install's stream said, and
// what the console says back — comes from `lib/market.ts`, which the legacy page
// reads too (src/boundaries.test.ts, R2).
import * as React from "react";
import {
  Check,
  Download,
  Globe,
  Package,
  RefreshCw,
  RotateCw,
  Server,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
  Store,
  Terminal,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button } from "@/components/ui/v2/button";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { Field } from "@/components/ui/v2/field";
import { Label, Switch } from "@/components/ui/v2/controls";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import {
  MarketPackDialog,
  MarketProgressList,
  MarketSourcesDialog,
} from "@/components/v2/fleet/market-dialogs";
import {
  MARKET_PACK_WINDOW,
  MARKET_SORTS,
  compactCount,
  fetchPackDetails,
  marketCatalogueSentence,
  marketCategories,
  marketCensus,
  marketInstallToasts,
  marketPackContents,
  marketRemoveSourceConfirm,
  marketSourceAddedToasts,
  marketSourceRemovedToasts,
  marketSyncToasts,
  marketTrustTitle,
  marketUninstallConfirm,
  marketUninstallToasts,
  marketVisiblePacks,
  stepFromFrame,
  streamMarket,
  type MarketSource,
  type MarketStep,
  type Pack,
  type PackDetails,
  type SortKey,
} from "@/lib/market";

export function MarketV2() {
  const ui = useUI();
  const [packs, setPacks] = React.useState<Pack[] | null>(null);
  const [sources, setSources] = React.useState<MarketSource[]>([]);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [sort, setSort] = React.useState<SortKey>("featured");
  const [installedOnly, setInstalledOnly] = React.useState(false);
  const [win, setWin] = React.useState(MARKET_PACK_WINDOW);
  // A SET, not one name: two installs can be in flight at once, and a single
  // string made the second clear the first's spinner and the first's finish
  // clear the second's.
  const [busy, setBusy] = React.useState<Set<string>>(new Set());
  const [progress, setProgress] = React.useState<Record<string, MarketStep[]>>({});
  // Lazily-loaded pack contents, keyed by pack name ("loading" while fetching).
  const [details, setDetails] = React.useState<Record<string, PackDetails | "loading">>({});
  const [detailPack, setDetailPack] = React.useState<Pack | null>(null);
  const [showSources, setShowSources] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);

  async function reload() {
    setLoading(true);
    try {
      const res = await getJSON("/api/market");
      setPacks(res.packs || []);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function loadSources() {
    try {
      const res = await getJSON("/api/market/sources");
      setSources(res.sources || []);
    } catch {
      /* sources are optional; ignore */
    }
  }

  React.useEffect(() => {
    void reload();
    void loadSources();
  }, []);

  // Reset the render window whenever a filter changes, so a new result set
  // starts at the top instead of inheriting a scrolled-open window.
  React.useEffect(() => {
    setWin(MARKET_PACK_WINDOW);
  }, [query, category, installedOnly, sort]);

  const census = React.useMemo(() => marketCensus(packs), [packs]);
  const categories = React.useMemo(() => marketCategories(packs), [packs]);
  const visible = React.useMemo(
    () => marketVisiblePacks(packs, { query, category, installedOnly, sort }),
    [packs, query, category, installedOnly, sort],
  );

  // The dialog reads the LIVE row, so installing from inside it turns its own
  // Install button into Uninstall instead of leaving a stale snapshot open.
  const openPack = detailPack
    ? (packs ?? []).find((p) => p.name === detailPack.name) ?? detailPack
    : null;

  function markBusy(name: string, on: boolean) {
    setBusy((cur) => {
      const next = new Set(cur);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  }

  /** Forget a pack's cached contents — its skills changed on disk. */
  function dropDetails(name: string) {
    setDetails((m) => {
      const { [name]: _drop, ...rest } = m;
      return rest;
    });
  }

  function dropProgress(name: string) {
    setProgress((m) => {
      const { [name]: _drop, ...rest } = m;
      return rest;
    });
  }

  async function ensureDetails(p: Pack) {
    if (details[p.name] !== undefined) return;
    setDetails((m) => ({ ...m, [p.name]: "loading" }));
    try {
      const d = await fetchPackDetails(p.name, p.marketplace);
      setDetails((m) => ({ ...m, [p.name]: d }));
    } catch {
      setDetails((m) => ({ ...m, [p.name]: { skills: [], mcp_servers: [], tools: [] } }));
    }
  }

  function openDetail(p: Pack) {
    setDetailPack(p);
    void ensureDetails(p);
  }

  async function sync(name?: string) {
    setSyncing(true);
    try {
      const res = await postJSON("/api/market/sync", { name: name || "" });
      for (const t of marketSyncToasts(res)) ui.toast(t.message, t.kind);
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSyncing(false);
    }
  }

  async function addSource(url: string, name: string): Promise<boolean> {
    try {
      await postJSON("/api/market/source/add", { url, name });
      for (const t of marketSourceAddedToasts()) ui.toast(t.message, t.kind);
      await loadSources();
      await sync();
      return true;
    } catch (e) {
      ui.toast((e as Error).message, "error");
      return false;
    }
  }

  async function removeSource(name: string) {
    const ok = await ui.confirm(marketRemoveSourceConfirm(name));
    if (!ok) return;
    try {
      await postJSON("/api/market/source/remove", { name });
      for (const t of marketSourceRemovedToasts(name)) ui.toast(t.message, t.kind);
      await loadSources();
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  /** Run one install/uninstall stream and report what it said. */
  async function runStream(
    path: "/api/market/install" | "/api/market/uninstall",
    body: Record<string, unknown>,
    p: Pack,
  ): Promise<{ ok: boolean; result: Record<string, unknown> }> {
    let result: Record<string, unknown> = {};
    let streamErr = "";
    try {
      await streamMarket(path, body, (f) => {
        const step = stepFromFrame(f);
        if (step) setProgress((m) => ({ ...m, [p.name]: [...(m[p.name] || []), step] }));
        else if (f.kind === "done") result = f.result || {};
        else if (f.kind === "error") streamErr = f.error || `${path} failed`;
      });
    } catch (e) {
      streamErr = (e as Error).message;
    }
    if (streamErr) ui.toast(streamErr, "error");
    return { ok: !streamErr, result };
  }

  async function install(p: Pack) {
    markBusy(p.name, true);
    setProgress((m) => ({ ...m, [p.name]: [] }));
    const { ok, result } = await runStream(
      "/api/market/install",
      { name: p.name, marketplace: p.marketplace || "" },
      p,
    );
    if (ok) {
      for (const t of marketInstallToasts(p.name, result)) ui.toast(t.message, t.kind);
      dropDetails(p.name);
      await reload();
    }
    markBusy(p.name, false);
    dropProgress(p.name);
  }

  async function uninstall(p: Pack) {
    const ok = await ui.confirm(marketUninstallConfirm(p.name));
    if (!ok) return;
    markBusy(p.name, true);
    setProgress((m) => ({ ...m, [p.name]: [] }));
    const outcome = await runStream("/api/market/uninstall", { name: p.name }, p);
    if (outcome.ok) {
      for (const t of marketUninstallToasts(p.name)) ui.toast(t.message, t.kind);
      dropDetails(p.name);
      await reload();
    }
    markBusy(p.name, false);
    dropProgress(p.name);
  }

  const shown = visible.slice(0, win);

  return (
    <Page
      icon={Store}
      title="Marketplace"
      description={
        packs
          ? `${marketCatalogueSentence(packs)} — browse, vet and install capability packs.`
          : undefined
      }
      width="full"
      actions={
        <>
          <Button variant="ghost" onClick={() => setShowSources(true)}>
            <Globe className="size-3.5" />
            Sources{sources.length > 0 ? ` (${sources.length})` : ""}
          </Button>
          <Button
            variant="ghost"
            onClick={() => void reload()}
            disabled={packs === null || loading}
            title="Reload"
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          </Button>
        </>
      }
    >
      {packs && packs.length > 0 && (
        <StatGrid>
          <StatTile
            icon={Store}
            label="Packs"
            value={census.packs}
            hint="Every capability pack the catalogue lists — built-in and remote"
          />
          <StatTile
            icon={Check}
            label="Installed"
            value={census.installed}
            tone="good"
            hint="Packs whose skills and MCP servers this daemon already serves"
          />
          <StatTile
            icon={ShieldCheck}
            label="Signed"
            value={census.signed}
            tone="accent"
            hint="Packs whose bytes a publisher attested to (Ed25519 over canonical bytes)"
          />
          <StatTile
            icon={RotateCw}
            label="Updates waiting"
            value={census.updates}
            tone={census.updates > 0 ? "warn" : "muted"}
            hint="Installed packs whose catalogued version is newer than the one on disk"
          />
        </StatGrid>
      )}

      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !packs ? (
        <LoadingState label="Marketplace" />
      ) : packs.length === 0 ? (
        <EmptyState
          icon={Store}
          title="The catalogue is empty"
          description="Add a remote marketplace under Sources and sync it; its packs appear here."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-block">
            <Field id="market-search" label="Search packs" className="w-64">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="search packs…"
                className="h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </Field>
            <div className="grid gap-field-gap">
              <Label htmlFor="market-sort">Sort packs</Label>
              <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                <SelectTrigger id="market-sort" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MARKET_SORTS.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {census.installed > 0 && (
              <div className="flex items-center gap-field-gap pb-1">
                <Switch
                  id="market-installed-only"
                  checked={installedOnly}
                  onCheckedChange={setInstalledOnly}
                />
                <Label htmlFor="market-installed-only">Installed only</Label>
              </div>
            )}
            {categories.length > 2 && (
              <FilterChips
                className="pb-1"
                ariaLabel="Filter packs by category"
                items={categories.map((c) => ({ id: c, label: c }))}
                value={category}
                onChange={setCategory}
              />
            )}
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon={Store}
              title="No packs match"
              description="Try a different search, category or order."
            />
          ) : (
            <>
              <Table caption="The capability packs the catalogue lists">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-[26rem]">Pack</TableHeaderCell>
                    <TableHeaderCell className="w-32">Category</TableHeaderCell>
                    <TableHeaderCell className="w-40">Contents</TableHeaderCell>
                    <TableHeaderCell className="w-28" align="right">
                      Installs
                    </TableHeaderCell>
                    <TableHeaderCell className="w-44" align="right">
                      Actions
                    </TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {shown.map((p) => {
                    const contents = marketPackContents(p);
                    const isBusy = busy.has(p.name);
                    const steps = progress[p.name];
                    return (
                      <React.Fragment key={p.name}>
                        <TableRow>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-row-gap">
                              <button
                                type="button"
                                onClick={() => openDetail(p)}
                                title={`Open ${p.name}`}
                                className="font-medium text-ink-primary outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
                              >
                                {p.name}
                              </button>
                              <span className="font-mono text-xs text-ink-muted">{p.version}</span>
                              {p.signed ? (
                                <span title={marketTrustTitle(true)}>
                                  <ShieldCheck
                                    className="size-3.5 text-status-good"
                                    aria-label="signed"
                                  />
                                </span>
                              ) : (
                                <span title={marketTrustTitle(false)}>
                                  <ShieldQuestion
                                    className="size-3.5 text-ink-muted"
                                    aria-label="unsigned"
                                  />
                                </span>
                              )}
                              {p.featured && (
                                <Sparkles
                                  className="size-3.5 text-accent"
                                  aria-label="editor's pick"
                                />
                              )}
                              {p.installed && (
                                <Badge tone="good">
                                  <Check className="size-3" />
                                  installed
                                </Badge>
                              )}
                              {p.update_available && <Badge tone="warn">update</Badge>}
                            </div>
                            {p.description && (
                              <p className="mt-field-gap line-clamp-2 text-xs text-ink-muted">
                                {p.description}
                              </p>
                            )}
                          </TableCell>
                          <TableCell>
                            {p.category ? (
                              <Badge tone="neutral">{p.category}</Badge>
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-row-gap text-xs text-ink-muted">
                              <span className="inline-flex items-center gap-1" title="Skills">
                                <Package className="size-3" />
                                {contents.skills}
                              </span>
                              <span className="inline-flex items-center gap-1" title="MCP servers">
                                <Server className="size-3" />
                                {contents.mcp}
                              </span>
                              <span className="inline-flex items-center gap-1" title="CLI tools">
                                <Terminal className="size-3" />
                                {contents.tools}
                              </span>
                            </span>
                          </TableCell>
                          <TableCell align="right" className="tabular-nums">
                            {(p.downloads ?? 0) > 0 ? (
                              <span
                                className="inline-flex items-center gap-1 text-xs text-ink-muted"
                                title="installs"
                              >
                                <TrendingUp className="size-3" />
                                {compactCount(p.downloads ?? 0)}
                              </span>
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <span className="inline-flex items-center gap-row-gap">
                              {p.installed ? (
                                <>
                                  {p.update_available && (
                                    <Button
                                      variant="primary"
                                      size="sm"
                                      disabled={isBusy}
                                      onClick={() => void install(p)}
                                      title="Update to the catalogued version"
                                    >
                                      {isBusy ? (
                                        <RefreshCw className="size-3.5 animate-spin" />
                                      ) : (
                                        <RotateCw className="size-3.5" />
                                      )}
                                      Update
                                    </Button>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={isBusy}
                                    onClick={() => void uninstall(p)}
                                    title="Uninstall"
                                  >
                                    <Trash2 className="size-3.5 text-status-bad" />
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => void install(p)}
                                >
                                  {isBusy ? (
                                    <RefreshCw className="size-3.5 animate-spin" />
                                  ) : (
                                    <Download className="size-3.5" />
                                  )}
                                  Install
                                </Button>
                              )}
                            </span>
                          </TableCell>
                        </TableRow>
                        {steps && steps.length > 0 && (
                          <TableRow>
                            <TableCell colSpan={5}>
                              <MarketProgressList steps={steps} />
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })}
                </TableBody>
              </Table>
              {visible.length > MARKET_PACK_WINDOW && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={() => setWin((w) => w + MARKET_PACK_WINDOW)}
                >
                  Load {Math.min(MARKET_PACK_WINDOW, visible.length - win)} more packs
                </Button>
              )}
            </>
          )}
        </>
      )}

      <MarketSourcesDialog
        open={showSources}
        onOpenChange={setShowSources}
        sources={sources}
        syncing={syncing}
        onAdd={addSource}
        onRemove={(name) => void removeSource(name)}
        onSync={(name) => void sync(name)}
      />

      {openPack && (
        <MarketPackDialog
          open
          onOpenChange={(o) => !o && setDetailPack(null)}
          pack={openPack}
          detail={details[openPack.name]}
          busy={busy.has(openPack.name)}
          progress={progress[openPack.name]}
          onInstall={() => void install(openPack)}
          onUninstall={() => void uninstall(openPack)}
        />
      )}
    </Page>
  );
}
