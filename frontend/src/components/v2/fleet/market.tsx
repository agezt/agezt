// Packs of skills and tools somebody made. The list says what is in each; a pack's own page
// (a dialog) holds the security review, the contents and the readme.
import * as React from "react";
import { Search } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button } from "@/components/ui/v2/button";
import { Label, Switch } from "@/components/ui/v2/controls";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { Input } from "@/components/ui/v2/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import {
  MarketPackDialog,
  MarketProgressList,
  MarketSourcesDialog,
} from "@/components/v2/fleet/market-dialogs";
import { ReloadButton } from "@/components/v2/fleet/parts";
import { count, plain } from "@/components/v2/fleet/words";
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
  const [sourcesErr, setSourcesErr] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [sort, setSort] = React.useState<SortKey>("featured");
  const [installedOnly, setInstalledOnly] = React.useState(false);
  const [win, setWin] = React.useState(MARKET_PACK_WINDOW);
  // A set: two installs can run at the same time.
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
      setSourcesErr(null);
    } catch (e) {
      setSourcesErr((e as Error).message);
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

  const says = [
    marketCatalogueSentence(packs),
    census.updates > 0 && `${count(census.updates, "update")} waiting`,
  ].filter(Boolean);

  return (
    <Page
      title="Marketplace"
      description={packs && packs.length > 0 ? `${says.join(", ")}.` : "Skills and tools other people made."}
      actions={
        <>
          <ReloadButton onClick={() => void reload()} loading={loading} />
          <Button onClick={() => setShowSources(true)}>Sources</Button>
        </>
      }
    >
      {err ? (
        <ErrorState title="The marketplace could not be read" message={err} onRetry={() => void reload()} />
      ) : !packs ? (
        <LoadingState label="Marketplace" />
      ) : packs.length === 0 ? (
        <EmptyState
          title="No packs yet"
          description="Add a source, and the packs it offers show up here."
          action={<Button onClick={() => setShowSources(true)}>Add a source</Button>}
        />
      ) : (
        <>
          <div className="grid gap-inline">
            <div className="flex flex-wrap items-center gap-inline">
              <div className="relative min-w-0 flex-1 basis-56">
                <Search className="pointer-events-none absolute left-inline top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search packs"
                  aria-label="Search packs"
                  className="pl-9"
                />
              </div>
              <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                <SelectTrigger aria-label="Sort packs" className="w-44">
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
              {census.installed > 0 && (
                <div className="flex items-center gap-field-gap">
                  <Switch id="market-installed-only" checked={installedOnly} onCheckedChange={setInstalledOnly} />
                  <Label htmlFor="market-installed-only" className="text-sm font-normal">
                    Installed only
                  </Label>
                </div>
              )}
            </div>
            {categories.length > 2 && (
              <FilterChips
                ariaLabel="Filter packs by category"
                items={categories.map((c) => ({ id: c, label: plain(c) }))}
                value={category}
                onChange={setCategory}
              />
            )}
          </div>

          {visible.length === 0 ? (
            <EmptyState
              title="No pack like that"
              description="Try another word or another category."
              action={
                <Button
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                    setInstalledOnly(false);
                  }}
                >
                  Show all packs
                </Button>
              }
            />
          ) : (
            <>
              <ul aria-label="Packs" className="divide-y divide-line-subtle">
                {shown.map((p) => (
                  <PackRow
                    key={p.name}
                    pack={p}
                    busy={busy.has(p.name)}
                    steps={progress[p.name]}
                    onOpen={() => openDetail(p)}
                    onInstall={() => void install(p)}
                    onUninstall={() => void uninstall(p)}
                  />
                ))}
              </ul>
              {visible.length > win && (
                <Button className="justify-self-start self-start" onClick={() => setWin((w) => w + MARKET_PACK_WINDOW)}>
                  Show {Math.min(MARKET_PACK_WINDOW, visible.length - win)} more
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
        error={sourcesErr}
        onRetry={() => void loadSources()}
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

function PackRow({
  pack: p,
  busy,
  steps,
  onOpen,
  onInstall,
  onUninstall,
}: {
  pack: Pack;
  busy: boolean;
  steps?: MarketStep[];
  onOpen: () => void;
  onInstall: () => void;
  onUninstall: () => void;
}) {
  const contents = marketPackContents(p);
  const facts = [
    contents.skills > 0 && count(contents.skills, "skill"),
    contents.mcp > 0 && count(contents.mcp, "MCP server"),
    contents.tools > 0 && count(contents.tools, "command line tool"),
    p.version && `version ${p.version}`,
    p.signed && "signed",
    p.featured && "editor’s pick",
    (p.downloads ?? 0) > 0 && `installed ${compactCount(p.downloads ?? 0)} times`,
  ].filter(Boolean);
  return (
    <li className="py-inline">
      <div className="flex flex-wrap items-start gap-x-inline gap-y-field-gap">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
            <button
              type="button"
              onClick={onOpen}
              title={`Open ${p.name}`}
              className="min-w-0 break-words rounded text-left font-medium text-ink-primary outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {p.name}
            </button>
            {p.update_available ? <Badge tone="accent">Update ready</Badge> : p.installed && <Badge tone="good">Installed</Badge>}
          </p>
          {p.description && <p className="line-clamp-2 max-w-prose text-sm text-ink-secondary">{p.description}</p>}
          <p className="text-sm text-ink-muted">{plain(facts.join(", "))}</p>
        </div>
        <span className="flex shrink-0 gap-field-gap">
          {(!p.installed || p.update_available) && (
            <Button size="sm" disabled={busy} onClick={onInstall}>
              {p.installed ? "Update" : "Install"}
            </Button>
          )}
          {p.installed && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={onUninstall}>
              Uninstall
            </Button>
          )}
        </span>
      </div>
      {steps && steps.length > 0 && <MarketProgressList steps={steps} />}
    </li>
  );
}
