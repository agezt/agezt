// page.tsx — the legacy marketplace page. It draws the SAME rules as the V2 row
// (`components/v2/fleet/market.tsx`) and the SAME two dialogs
// (`components/v2/fleet/market-dialogs.tsx`); what it keeps of its own is the
// legacy layout — a featured front strip above a card grid — and the legacy
// primitives the console still serves while the V2 flag is off.
//
// The hand-rolled `MarketModal` is GONE: both dialogs are Radix now, which is
// what took `features/market/components/page.tsx` off the hand-rolled-dialog
// ledger in `src/ds.v2.test.ts`.

import { useEffect, useMemo, useState } from "react";
import {
  Store,
  RefreshCw,
  Search,
  Download,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Check,
  Globe,
  RotateCw,
  ChevronDown,
  Sparkles,
  TrendingUp,
  ArrowDownUp,
  Package,
  Server,
  Terminal,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Page } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { useUI } from "@/components/ui/feedback";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { Segmented, ToggleChip } from "@/components/ui/segmented";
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
  marketFeatured,
  marketFilterActive,
  marketFindingTitle,
  marketInstallToasts,
  marketPackContents,
  marketRemoveSourceConfirm,
  marketSourceAddedToasts,
  marketSourceRemovedToasts,
  marketSyncToasts,
  marketTrustTitle,
  marketUninstallConfirm,
  marketUninstallToasts,
  marketVetTone,
  marketVisiblePacks,
  stepFromFrame,
  streamMarket,
  type MarketSource,
  type MarketStep,
  type Pack,
  type PackDetails,
  type SortKey,
  type VetReport,
} from "@/lib/market";

// TrustChip renders the pack's signing posture — the primary trust signal
// (Ed25519 signature over canonical bytes). The sentence behind it is the
// shared one (`marketTrustTitle`), so the two surfaces cannot promise
// different things.
function TrustChip({ signed }: { signed?: boolean }) {
  return signed ? (
    <span className="inline-flex items-center gap-1 text-good" title={marketTrustTitle(true)}>
      <ShieldCheck className="size-3" aria-label="signed" />
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted" title={marketTrustTitle(false)}>
      <ShieldQuestion className="size-3" aria-label="unsigned" />
    </span>
  );
}

// VetBadge surfaces the pre-install static review verdict — informational, never
// a blocker (default-allow posture), in the spirit of ClawHub/Hermes install
// scanning after the ClawHavoc supply-chain campaign. The verdict's tone, label
// and glyph are the shared rule; the legacy Badge is this surface's own skin.
function VetBadge({ vet }: { vet?: VetReport }) {
  if (!vet) return null;
  const tone = marketVetTone(vet.verdict);
  const Icon = tone.icon;
  const n = vet.findings?.length ?? 0;
  return (
    <Badge variant={tone.tone} title={marketFindingTitle(n)}>
      <Icon className="size-2.5" /> {tone.label}
      {n > 0 ? ` (${n})` : ""}
    </Badge>
  );
}

// Marketplace — browse + install capability packs (skills + MCP servers + CLI
// tools). Leads with featured picks and a security posture on every card; pack
// internals stay one line (counts) until you open a pack, per the humane
// progressive-disclosure direction.
export function Market() {
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [sort, setSort] = useState<SortKey>("featured");
  const [installedOnly, setInstalledOnly] = useState(false);
  // A SET, not one name: two installs can be in flight at once, and a single
  // string made the second clear the first's spinner and the first's finish
  // clear the second's.
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<Record<string, MarketStep[]>>({});
  // Lazily-loaded "What's inside" details, keyed by pack name ("loading" while fetching).
  const [details, setDetails] = useState<Record<string, PackDetails | "loading">>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [detailPack, setDetailPack] = useState<Pack | null>(null);
  const [sources, setSources] = useState<MarketSource[]>([]);
  const [showSources, setShowSources] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [win, setWin] = useState(MARKET_PACK_WINDOW);
  const ui = useUI();

  // Reset the render window whenever a filter changes so a new query always
  // starts from the top of its result set.
  useEffect(() => {
    setWin(MARKET_PACK_WINDOW);
  }, [query, cat, installedOnly, sort]);

  async function load() {
    try {
      const res = await getJSON("/api/market");
      setPacks(res.packs || []);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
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
  useEffect(() => {
    load();
    loadSources();
  }, []);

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
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function sync(name?: string) {
    setSyncing(true);
    try {
      const res = await postJSON("/api/market/sync", { name: name || "" });
      for (const t of marketSyncToasts(res)) ui.toast(t.message, t.kind);
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSyncing(false);
    }
  }

  const categories = useMemo(() => marketCategories(packs), [packs]);
  const filterActive = marketFilterActive(query, cat, installedOnly);

  // Featured strip: editor's picks, shown only on the unfiltered gallery so it
  // reads as a curated front page rather than duplicating filtered results.
  const featured = useMemo(() => marketFeatured(packs), [packs]);
  const featuredShown = !filterActive && featured.length > 0;
  const featuredNames = useMemo(() => new Set(featured.map((p) => p.name)), [featured]);

  const visible = useMemo(
    () => marketVisiblePacks(packs, { query, category: cat, installedOnly, sort }),
    [packs, query, cat, installedOnly, sort],
  );

  // The strip is ABOVE this grid on the unfiltered gallery, so a pick rendered
  // here too would print the same pack twice on one screen. The strip owns its
  // packs; the grid is the rest of the library. Filtering brings them back.
  // This is a LAYOUT rule of this surface — `marketVisiblePacks` says which
  // packs match, not which of them this page already drew above.
  const shown = useMemo(
    () => (featuredShown ? visible.filter((p) => !featuredNames.has(p.name)) : visible),
    [visible, featuredShown, featuredNames],
  );

  // The dialog reads the LIVE row, so installing from inside it turns its own
  // Install button into Uninstall instead of leaving a stale snapshot open.
  const openPack = detailPack
    ? (packs || []).find((p) => p.name === detailPack.name) ?? detailPack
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

  // toggleDetails expands/collapses a pack's "What's inside" panel, lazily
  // fetching its contents the first time it's opened.
  async function toggleDetails(p: Pack) {
    setExpanded((cur) => {
      const next = new Set(cur);
      next.has(p.name) ? next.delete(p.name) : next.add(p.name);
      return next;
    });
    void ensureDetails(p);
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
      await load();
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
      await load();
    }
    markBusy(p.name, false);
    dropProgress(p.name);
  }

  const installedCount = marketCensus(packs).installed;

  return (
    <Page
      icon={Store}
      title="Marketplace"
      description={
        packs
          ? marketCatalogueSentence(packs)
          : "Install capability packs — skills, MCP servers, and tools"
      }
      width="wide"
      mode="scroll"
      actions={
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search packs…"
              className="h-8 w-44 pl-7 sm:w-56"
              aria-label="Search packs"
            />
          </div>
          <div className="relative">
            <ArrowDownUp className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              aria-label="Sort packs"
              className="h-8 rounded-md border border-border bg-panel pl-7 pr-2 text-xs outline-none transition-[border-color,box-shadow] hover:border-accent/40 focus-glow"
            >
              {MARKET_SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setShowSources(true)}>
            <Globe className="size-3.5" /> Sources{sources.length > 0 ? ` (${sources.length})` : ""}
          </Button>
          <Button variant="ghost" size="sm" onClick={load} disabled={packs === null}>
            <RefreshCw className={cn("size-3.5", packs === null && "animate-spin")} /> Refresh
          </Button>
        </>
      }
    >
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

      {/* Featured front page — curated picks, only on the unfiltered gallery. */}
      {!filterActive && featured.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-label text-accent">
            <Sparkles className="size-3.5" /> Featured
          </div>
          <div className="grid gap-2 stagger-in sm:grid-cols-2 xl:grid-cols-3">
            {featured.map((p) => (
              <Card
                key={p.name}
                glass
                interactive
                onClick={() => openDetail(p)}
                className="relative overflow-hidden p-3"
              >
                <div
                  className="pointer-events-none absolute -right-8 -top-8 size-24 rounded-full opacity-40 blur-2xl"
                  style={{ background: "radial-gradient(circle, var(--accent), transparent 70%)" }}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display text-sm font-semibold text-foreground">{p.name}</span>
                    <TrustChip signed={p.signed} />
                  </div>
                  {p.installed ? (
                    <Badge variant="good">
                      <Check className="size-2.5" /> installed
                    </Badge>
                  ) : (
                    <Badge variant="accent">
                      <Sparkles className="size-2.5" /> pick
                    </Badge>
                  )}
                </div>
                {p.description && <p className="mt-1 line-clamp-2 text-[11px] text-muted">{p.description}</p>}
                <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
                  <ContentCounts p={p} />
                  {(p.downloads ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <TrendingUp className="size-3" /> {compactCount(p.downloads!)}
                    </span>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {(categories.length > 2 || installedCount > 0) && (
        <div className="flex flex-wrap items-center gap-1">
          {categories.length > 2 && (
            <Segmented
              ariaLabel="Filter packs by category"
              className="flex-wrap"
              value={cat}
              onChange={setCat}
              options={categories.map((c) => ({ value: c, label: c }))}
            />
          )}
          {installedCount > 0 && (
            <ToggleChip
              className="ml-auto inline-flex items-center gap-1"
              on={installedOnly}
              onToggle={() => setInstalledOnly((v) => !v)}
              title="Show only packs already installed"
            >
              <Check className="size-3" /> Installed only
            </ToggleChip>
          )}
        </div>
      )}

      {err ? (
        <div className="text-xs text-bad">{err}</div>
      ) : packs === null ? (
        <SkeletonList count={6} lines={2} />
      ) : shown.length === 0 ? (
        <EmptyState icon={Store} title="No packs match" hint="Try a different search or category." />
      ) : (
        <>
          {featuredShown && (
            <div className="flex items-center gap-1.5 text-label text-muted">
              <Store className="size-3.5" /> The rest of the library
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {shown.slice(0, win).map((p) => (
              <Card key={p.name} glass className="p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => openDetail(p)}
                        className="font-medium text-foreground transition-colors hover:text-accent"
                        title="Open pack details"
                      >
                        {p.name}
                      </button>
                      <span className="font-mono text-xs text-muted">{p.version}</span>
                      <TrustChip signed={p.signed} />
                      {p.featured && (
                        <span className="inline-flex items-center gap-0.5 text-accent" title="Editor's pick">
                          <Sparkles className="size-3" />
                        </span>
                      )}
                      {p.installed && (
                        <Badge variant="good">
                          <Check className="size-2.5" /> installed
                        </Badge>
                      )}
                      {p.update_available && <Badge variant="warn">update</Badge>}
                    </div>
                    {p.description && <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{p.description}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                      {p.category && <span className="rounded bg-panel px-1.5 py-0.5 capitalize">{p.category}</span>}
                      <ContentCounts p={p} />
                      {(p.downloads ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5" title="installs">
                          <TrendingUp className="size-3" /> {compactCount(p.downloads!)}
                        </span>
                      )}
                      <button
                        onClick={() => toggleDetails(p)}
                        aria-expanded={expanded.has(p.name)}
                        className="inline-flex items-center gap-0.5 text-accent transition-colors hover:text-accent2"
                      >
                        <ChevronDown className={cn("size-3 transition-transform", expanded.has(p.name) && "rotate-180")} />
                        What's inside
                      </button>
                    </div>
                    {expanded.has(p.name) && (
                      <div className="mt-1.5 space-y-1 border-t border-border/50 pt-1.5 text-xs">
                        {details[p.name] === "loading" || details[p.name] === undefined ? (
                          <span className="text-muted">loading…</span>
                        ) : (
                          <>
                            {(details[p.name] as PackDetails).vet && (
                              <div className="pb-1">
                                <VetBadge vet={(details[p.name] as PackDetails).vet} />
                              </div>
                            )}
                            {(details[p.name] as PackDetails).skills.map((s, i) => (
                              <div key={`s${i}`}>
                                <span className="text-accent">skill</span>{" "}
                                <span className="text-foreground">{s.name}</span>
                                {s.description && <span className="text-muted"> — {s.description}</span>}
                              </div>
                            ))}
                            {(details[p.name] as PackDetails).mcp_servers.map((m, i) => (
                              <div key={`m${i}`}>
                                <span className="text-accent2">mcp</span> <span className="text-foreground">{m}</span>
                              </div>
                            ))}
                            {(details[p.name] as PackDetails).tools.length > 0 && (
                              <div>
                                <span className="text-muted">CLI tools needed:</span>{" "}
                                {(details[p.name] as PackDetails).tools.join(", ")}
                              </div>
                            )}
                            <button
                              onClick={() => openDetail(p)}
                              className="pt-0.5 text-accent transition-colors hover:text-accent2"
                            >
                              Full details →
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {p.installed ? (
                      <>
                        {p.update_available && (
                          <Button
                            variant="default"
                            size="sm"
                            disabled={busy.has(p.name)}
                            onClick={() => install(p)}
                            title="Update to the catalogued version"
                          >
                            {busy.has(p.name) ? <RefreshCw className="size-3.5 animate-spin" /> : <RotateCw className="size-3.5" />}
                            Update
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" disabled={busy.has(p.name)} onClick={() => uninstall(p)} title="Uninstall">
                          <Trash2 className="size-3.5 text-bad" />
                        </Button>
                      </>
                    ) : (
                      <Button variant="accent" size="sm" disabled={busy.has(p.name)} onClick={() => install(p)}>
                        {busy.has(p.name) ? <RefreshCw className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                        Install
                      </Button>
                    )}
                  </div>
                </div>
                {progress[p.name] && progress[p.name].length > 0 && <MarketProgressList steps={progress[p.name]} />}
              </Card>
            ))}
          </div>
          {shown.length > MARKET_PACK_WINDOW && (
            <LoadMoreFooter
              hasMore={win < shown.length}
              loadingMore={false}
              onLoadMore={() => setWin((w) => w + MARKET_PACK_WINDOW)}
              pageSize={Math.min(MARKET_PACK_WINDOW, Math.max(1, shown.length - win))}
              label="packs"
            />
          )}
        </>
      )}
    </Page>
  );
}

// ContentCounts is the "N skills · N MCP · N tools" line, shared by cards. The
// three numbers are the shared rule (`marketPackContents`); the glyphs are this
// surface's own.
function ContentCounts({ p }: { p: Pack }) {
  const c = marketPackContents(p);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex items-center gap-0.5">
        <Package className="size-3" /> {c.skills}
      </span>
      <span className="inline-flex items-center gap-0.5">
        <Server className="size-3" /> {c.mcp}
      </span>
      <span className="inline-flex items-center gap-0.5">
        <Terminal className="size-3" /> {c.tools}
      </span>
    </span>
  );
}
