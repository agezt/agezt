// V2 Memory — Knowledge › Memory (V2-3f-5), the last cut in O12.
//
// WHY THIS EXISTS
//
// Memory is the knowledge browser and the ONLY Knowledge surface that writes:
// teach a fact, revise (supersede) one, forget one or many, promote a private
// note to the shared brain, prune soft-deleted records, tidy near-duplicate
// distilled notes, clean low-value ones, rebuild the operator profile, and
// import/export the store. The legacy page answered with a hand-styled card
// list, a hand-rolled `role="dialog"` (`MemoryModal`), a legacy `Segmented`
// switch, a legacy `LogHistoryPanel` for the write history and a
// `SkeletonGrid` / `ErrorText` pair — none of which the V2 layer may reuse.
//
// This is the same contract on the V2 layer:
//
//   - the loaded records are the cursor pager's pages (100 at a time); search
//     and the scope chips filter over what is loaded, and the header says how
//     many of the store's total are loaded;
//   - the Operator Profile card shows the learned facets and rebuilds them on
//     demand; the Hygiene card is four `StatTile`s and stays hidden until the
//     brain has its first memory (or record);
//   - teach/revise open the shared Radix dialogs in `./memory-dialogs`, which
//     the legacy page opens too;
//   - forget/promote/bulk-forget/prune/tidy/clean ask the dry run first where
//     they need one, then confirm through the shared object and toast what
//     they did — every sentence comes from `lib/memory.ts`;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, an empty store is the shared `EmptyState`;
//   - the write history is the same `/api/memory_log` cursor pager drawn with
//     V2 primitives (no legacy panel).
//
// The rules moved UP to `lib/memory.ts` (R2) and the legacy page reads the same
// copy.
import * as React from "react";
import {
  AlertTriangle,
  Brain,
  Download,
  History,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtDateTime, fmtTime } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Checkbox } from "@/components/ui/v2/controls";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { useMemoryLogPager, useMemoryPager } from "@/app/cursor-pager";
import {
  MEMORY_EXPORT_FILE,
  MEMORY_EXPORT_LIMIT,
  MEMORY_FORGOTTEN_TOAST,
  MEMORY_PROMOTED_TOAST,
  MEMORY_REVISED_TOAST,
  MEMORY_SCOPE_ALL,
  MEM_LOG_PAGE_SIZE,
  MEM_PAGE_SIZE,
  PROFILE_PREFIX,
  PRUNE_DAYS,
  memoryBrandNew,
  memoryBulkForgetConfirm,
  memoryBulkForgetDoneToast,
  memoryByType,
  memoryCleanConfirm,
  memoryCleanDoneToast,
  memoryCleanNothingToast,
  memoryExportJSON,
  memoryForgetConfirm,
  memoryImportToast,
  memoryLearnedToast,
  memoryOpFailedToast,
  memoryProfile,
  memoryProfileRebuiltToast,
  memoryPromoteConfirm,
  memoryPruneConfirm,
  memoryPruneDoneToast,
  memoryPruneNothingToast,
  memoryRecordScope,
  memoryScopeChipId,
  memoryScopeFilterId,
  memoryScopeFromChipId,
  memoryScopes,
  memoryTidyConfirm,
  memoryTidyDoneToast,
  memoryTidyNothingToast,
  memoryVisibleRecords,
  memoryWriteRow,
  parseMemoryJSON,
  type MemoryAudit,
  type MemRecord,
} from "@/lib/memory";
import { ReviseFactDialog, TeachFactDialog } from "./memory-dialogs";

const SEARCH_CLASS =
  "w-48 rounded-full border border-line-control bg-surface-inset py-1 pl-7 pr-3 text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

export function MemoryV2() {
  const ui = useUI();
  // Cursor-paginated record list: /api/memory pages on (CreatedMS, ID) with
  // limit+cursor; the pager pulls MEM_PAGE_SIZE at a time and the footer
  // extends. Client-side search/scope filters apply over the loaded pages.
  const {
    paged,
    error: err,
    loading,
    loadMore,
    loadingMore,
    moreError,
    hasMore,
    reload: reloadList,
  } = useMemoryPager(MEM_PAGE_SIZE);
  const records = paged as unknown as MemRecord[];
  // Store-wide active-record count from the list envelope ("N of TOTAL loaded").
  const [total, setTotal] = React.useState<number | null>(null);
  const [q, setQ] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  // Bulk-cleanup selection: ids of currently loaded records ticked for a
  // one-shot soft-delete via /api/memory/bulk_forget.
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [audit, setAudit] = React.useState<MemoryAudit | null>(null);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  // Scope filter (M915): null = all, "" = shared brain, "<scope>" = that
  // agent's private notes. Each agent keeps its own memory; this lets the
  // owner browse them side by side.
  const [scopeFilter, setScopeFilter] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  // Cursor-paginated write/forget history (the journal-backed /api/memory_log).
  const {
    paged: writeLogRows,
    loading: writeLogLoading,
    loadMore: loadMoreWriteLog,
    loadingMore: loadingMoreWriteLog,
    moreError: writeLogError,
    hasMore: hasMoreWriteLog,
  } = useMemoryLogPager(MEM_LOG_PAGE_SIZE);

  // loadedOnce discriminates boot (loading state) from a genuinely empty
  // store: the pager starts with an empty page for one pre-fetch frame, so
  // track the first list load's completion explicitly.
  const sawLoad = React.useRef(false);
  const [loadedOnce, setLoadedOnce] = React.useState(false);
  React.useEffect(() => {
    if (loading) sawLoad.current = true;
    else if (sawLoad.current) setLoadedOnce(true);
  }, [loading]);

  // Selection survives load-more but drops ids that left the loaded set
  // (forgotten elsewhere, or a reload shrank the pages).
  React.useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const live = new Set(paged.map((r) => r.id));
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [paged]);

  // Export fetches its own snapshot (up to the server's 1000-record page cap)
  // so a backup isn't silently truncated to the pages loaded on screen.
  async function exportMemory() {
    try {
      const d = await getJSON("/api/memory", { limit: MEMORY_EXPORT_LIMIT });
      downloadText(MEMORY_EXPORT_FILE, memoryExportJSON(d.records ?? []), "application/json");
    } catch (e) {
      ui.toast(memoryOpFailedToast("export", e), "error");
    }
  }

  // Restore memories from a file: re-add each via memory_add. Memory is
  // content-addressed, so re-importing a fact the agent already knows dedupes
  // (no duplicate) — import is naturally idempotent, unlike standing/schedules.
  async function importMemory(file: File) {
    try {
      const list = parseMemoryJSON(await file.text());
      let added = 0;
      for (const args of list) {
        try {
          await postJSON("/api/memory/add", args);
          added++;
        } catch {
          /* skip one the daemon rejects; keep importing the rest */
        }
      }
      const t = memoryImportToast(added, list.length);
      ui.toast(t.message, t.tone);
      void reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("Import", e), "error");
    }
  }

  // reloadMeta refreshes the sidecar reads: the hygiene audit plus the store's
  // total active-record count. The list itself is cursor-paged, so the header's
  // "N of TOTAL loaded" needs the envelope total from a cheap limit=1 probe
  // (the pager hook doesn't surface it).
  async function reloadMeta() {
    const [a, t] = await Promise.all([
      getJSON("/api/memory/audit").catch(() => null),
      getJSON("/api/memory", { limit: "1" }).catch(() => null),
    ]);
    setAudit(a && typeof a.usable === "number" ? a : null);
    setTotal(t && typeof t.total === "number" ? t.total : null);
  }

  // reload refreshes both the paged list (back to page 1) and the meta reads.
  async function reload() {
    reloadList();
    await reloadMeta();
  }

  React.useEffect(() => {
    // The pager fetches the list on mount by itself; only the meta reads
    // need a kick here.
    void reloadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // rebuildProfile (M1000) synthesizes the operator profile from accumulated
  // memory on demand — the daemon also does this on a daily timer.
  async function rebuildProfile() {
    try {
      const res = await postAction("/api/profile/rebuild", {});
      const t = memoryProfileRebuiltToast(res.facets_written ?? 0, res.input_records ?? 0);
      ui.toast(t.message, t.tone);
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function forget(id: string, subject?: string) {
    const ok = await ui.confirm(memoryForgetConfirm(subject));
    if (!ok) return;
    setBusy(id);
    try {
      await postAction("/api/memory/forget", { id });
      ui.toast(MEMORY_FORGOTTEN_TOAST, "success");
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("forget", e), "error");
    } finally {
      setBusy(null);
    }
  }

  // prune hard-removes soft-deleted (forgotten/superseded) records older than the
  // cutoff — the "no memory-bomb" sweep (M857). Dry-run first, then confirm.
  async function prune() {
    try {
      const dry = await postAction("/api/memory/prune", {
        older_than_days: String(PRUNE_DAYS),
        dry_run: "true",
      });
      const n = dry.prunable ?? 0;
      if (n === 0) {
        ui.toast(memoryPruneNothingToast(), "success");
        return;
      }
      const ok = await ui.confirm(memoryPruneConfirm(n));
      if (!ok) return;
      const res = await postAction("/api/memory/prune", {
        older_than_days: String(PRUNE_DAYS),
        dry_run: "false",
      });
      ui.toast(memoryPruneDoneToast(res.pruned ?? 0), "success");
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("prune", e), "error");
    }
  }

  // tidy collapses the near-duplicate auto-distilled notes that built up before
  // the write-time subject gate (M994) — the "1000+ nonsense entries" cleanup. Keeps
  // the strongest note per subject, forgets the rest (reversible). Dry-run first.
  async function tidy() {
    try {
      const dry = await postAction("/api/memory/tidy", { dry_run: "true" });
      const n = dry.collapsed ?? 0;
      if (n === 0) {
        ui.toast(memoryTidyNothingToast(), "success");
        return;
      }
      const ok = await ui.confirm(memoryTidyConfirm(n));
      if (!ok) return;
      const res = await postAction("/api/memory/tidy", { dry_run: "false" });
      ui.toast(memoryTidyDoneToast(res.collapsed ?? 0), "success");
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("tidy", e), "error");
    }
  }

  async function cleanLowValue() {
    try {
      const dry = await postAction("/api/memory/clean", { dry_run: "true" });
      const n = dry.rejected ?? 0;
      if (n === 0) {
        ui.toast(memoryCleanNothingToast(), "success");
        return;
      }
      const ok = await ui.confirm(memoryCleanConfirm(n));
      if (!ok) return;
      const res = await postAction("/api/memory/clean", { dry_run: "false" });
      ui.toast(memoryCleanDoneToast(res.removed ?? 0), "success");
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("clean", e), "error");
    }
  }

  // promote shares a private (agent-scoped) record with every agent (M915) —
  // the selective-sharing valve: agents keep their own notes by default, the
  // owner promotes the few worth everyone knowing.
  async function promote(id: string, scope: string, subject?: string) {
    const ok = await ui.confirm(memoryPromoteConfirm(scope, subject));
    if (!ok) return;
    setBusy(id);
    try {
      await postAction("/api/memory/promote", { id });
      ui.toast(MEMORY_PROMOTED_TOAST, "success");
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("promote", e), "error");
    } finally {
      setBusy(null);
    }
  }

  // byType drives the type breakdown (over all LOADED records, not the filtered view).
  const byType = React.useMemo(() => memoryByType(records), [records]);

  // Per-agent memory map (M915): shared count + each private scope's count,
  // driving the filter chips.
  const scopes = React.useMemo(() => memoryScopes(records), [records]);

  const shown = React.useMemo(
    () => memoryVisibleRecords(records, q, scopeFilter),
    [records, q, scopeFilter],
  );

  // The learned operator profile (M1000): PREFERENCE facets on reserved subjects.
  // A brain nobody has taught yet answers with the empty state; the diagnostics
  // return with the first memory.
  const brandNew = memoryBrandNew({
    loading,
    recordCount: records.length,
    total,
    query: q,
    usable: audit?.usable ?? 0,
  });

  const profile = React.useMemo(() => memoryProfile(records), [records]);
  const editingRecord = React.useMemo(
    () => (editingId ? records.find((r) => r.id === editingId) || null : null),
    [editingId, records],
  );

  // ─────────────── bulk select + cleanup (over loaded/filtered records) ───────────────
  const shownIds = React.useMemo(
    () => shown.map((r) => r.id).filter((id): id is string => !!id),
    [shown],
  );
  const allSelected = shownIds.length > 0 && shownIds.every((id) => selected.has(id));

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Select-all covers the records currently shown (loaded pages after
  // search/scope filtering); toggling off removes only those.
  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) for (const id of shownIds) next.delete(id);
      else for (const id of shownIds) next.add(id);
      return next;
    });
  }

  // bulkForget soft-deletes every selected record in one call (idempotent
  // server-side; tombstones stay recoverable until prune).
  async function bulkForget() {
    const ids = [...selected];
    if (ids.length === 0) return;
    const ok = await ui.confirm(memoryBulkForgetConfirm(ids.length));
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await postJSON("/api/memory/bulk_forget", { ids });
      const n = res.forgotten ?? ids.length;
      ui.toast(memoryBulkForgetDoneToast(n), "success");
      setSelected(new Set());
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("bulk forget", e), "error");
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <Page
      icon={Brain}
      title="Memory"
      width="wide"
      actions={
        <>
          {loadedOnce && (
            <span className="text-xs text-ink-muted">
              {shown.length}/{records.length}
              {total != null && total !== records.length ? ` · ${records.length} of ${total} loaded` : ""}
            </span>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="search memories..."
              aria-label="Search memories"
              className={SEARCH_CLASS}
            />
          </div>
          <Button variant="primary" size="sm" onClick={() => setShowForm(true)} title="Teach the agent a fact">
            <Plus className="size-3.5" /> Teach
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-hidden="true"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importMemory(f);
              e.target.value = "";
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fileRef.current?.click()}
            title="Import memories from a file"
          >
            <Upload className="size-3.5" /> Import
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void exportMemory()}
            disabled={records.length === 0}
            title="Export memories to a file"
          >
            <Download className="size-3.5" /> Export
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void tidy()}
            title="Collapse near-duplicate auto-distilled notes — keep the strongest per subject"
          >
            <Sparkles className="size-3.5" /> Tidy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void cleanLowValue()}
            title="Forget active records that look like logs or low-value automatic notes"
          >
            <ShieldCheck className="size-3.5" /> Clean
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void prune()}
            title={`Permanently remove forgotten/superseded records older than ${PRUNE_DAYS} days`}
          >
            <Trash2 className="size-3.5" /> Prune
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reload()}
            disabled={loading}
            title="Reload memory"
            aria-label="Reload memory"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-block px-gutter pb-section">
        <MemoryPanel
          icon={UserRound}
          title="Operator Profile"
          status={`${profile.length} facet${profile.length === 1 ? "" : "s"}`}
          statusTone="accent"
          description="What AGEZT has learned about you — injected into every run so it knows who it works for. Synthesized daily from your accumulated memory."
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void rebuildProfile()}
              title="Rebuild the operator profile from accumulated memory now"
            >
              <Sparkles className="size-3.5" /> Rebuild
            </Button>
          }
        >
          {profile.length === 0 ? (
            <p className="text-xs text-ink-muted">
              No profile yet — it builds up as you work, or click Rebuild to synthesize one now.
            </p>
          ) : (
            <ul className="flex flex-col gap-field-gap">
              {profile.map((r) => (
                <li key={r.id} className="text-sm">
                  <span className="font-medium capitalize text-accent">
                    {(r.subject || "").slice(PROFILE_PREFIX.length)}
                  </span>
                  <span className="text-ink-secondary">: {r.content}</span>
                </li>
              ))}
            </ul>
          )}
        </MemoryPanel>

        {audit && !brandNew && (
          <MemoryPanel
            icon={ShieldCheck}
            title="Hygiene"
            status={`${audit.usable ?? 0} usable`}
            statusTone="good"
          >
            <StatGrid>
              <StatTile icon={ShieldCheck} label="Usable" value={audit.usable ?? 0} tone="good" />
              <StatTile
                icon={Brain}
                label="Expired"
                value={audit.expired ?? 0}
                tone={(audit.expired ?? 0) > 0 ? "bad" : "muted"}
              />
              <StatTile
                icon={Brain}
                label="Suspended"
                value={audit.suspended ?? 0}
                tone={(audit.suspended ?? 0) > 0 ? "bad" : "muted"}
              />
              <StatTile
                icon={AlertTriangle}
                label="Conflict load"
                value={audit.contradiction_load ?? 0}
                tone={(audit.contradiction_load ?? 0) > 0 ? "warn" : "muted"}
              />
            </StatGrid>
          </MemoryPanel>
        )}

        {scopes.scoped.length > 0 && (
          <FilterChips
            ariaLabel="Memory scope filter"
            value={memoryScopeFilterId(scopeFilter)}
            onChange={(id) => setScopeFilter(memoryScopeFromChipId(id))}
            items={[
              { id: MEMORY_SCOPE_ALL, label: "All", count: records.length },
              { id: memoryScopeChipId(""), label: "Shared", count: scopes.shared },
              ...scopes.scoped.map(([s, n]) => ({ id: memoryScopeChipId(s), label: s, count: n })),
            ]}
          />
        )}

        {err ? (
          <ErrorState
            title="The memories could not be read"
            message={err}
            onRetry={() => void reload()}
          />
        ) : !loadedOnce ? (
          <LoadingState label="memories" />
        ) : shown.length === 0 ? (
          records.length === 0 ? (
            <EmptyState
              icon={Brain}
              title="No memories yet"
              description="As the agent works, it distills durable facts and preferences here — searchable and one-click to forget."
            />
          ) : (
            <p className="py-10 text-center text-sm text-ink-muted">no memories match “{q.trim()}”</p>
          )
        ) : (
          <div className="flex flex-col gap-inline">
            {byType.length > 0 && (
              <div className="flex flex-wrap items-center gap-field-gap">
                {byType.map((b) => (
                  <Badge key={b.label} tone="accent">
                    {`${b.label} ${b.count}`}
                  </Badge>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-subtle bg-surface-sunken px-inline py-row-gap">
              <div className="flex items-center gap-field-gap">
                <Checkbox
                  id="memory-select-all"
                  checked={allSelected}
                  onCheckedChange={toggleSelectAll}
                  aria-label="Select all loaded records"
                />
                <label htmlFor="memory-select-all" className="cursor-pointer text-xs text-ink-muted">
                  Select all ({shownIds.length})
                </label>
              </div>
              {selected.size > 0 && (
                <div
                  className="ml-auto flex items-center gap-row-gap"
                  role="toolbar"
                  aria-label="Bulk memory actions"
                >
                  <span className="text-xs font-semibold text-ink-primary">{selected.size} selected</span>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void bulkForget()}
                    disabled={bulkBusy}
                    title="Soft-delete every selected record"
                  >
                    <Trash2 className="size-3.5" /> Forget selected
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelected(new Set())}
                    disabled={bulkBusy}
                  >
                    <X className="size-3.5" /> Clear selection
                  </Button>
                </div>
              )}
            </div>
            <ul aria-label="Memory records" className="grid grid-cols-1 gap-field-gap lg:grid-cols-2">
              {shown.map((r, i) => {
                const scope = memoryRecordScope(r);
                return (
                  <li
                    key={r.id || i}
                    className="flex flex-col gap-field-gap rounded-control border border-line-subtle bg-surface-raised p-inline"
                  >
                    <div className="flex flex-wrap items-center gap-row-gap">
                      {r.id && (
                        <Checkbox
                          checked={selected.has(r.id)}
                          onCheckedChange={() => toggleSelect(r.id!)}
                          aria-label={`Select memory ${r.subject || r.id}`}
                        />
                      )}
                      {r.type && (
                        <Badge tone="accent" className="uppercase tracking-normal">
                          {r.type}
                        </Badge>
                      )}
                      {scope && (
                        <Badge
                          tone="neutral"
                          title={`Private to “${scope}” — only that agent recalls this note`}
                        >
                          <Lock className="size-3" /> {scope}
                        </Badge>
                      )}
                      <span className="truncate text-sm font-semibold text-ink-primary">
                        {r.subject || "—"}
                      </span>
                      <div className="ml-auto flex items-center gap-field-gap">
                        {r.confidence != null && (
                          <span className="text-xs tabular-nums text-ink-muted">
                            conf {Math.round((r.confidence || 0) * 100)}%
                          </span>
                        )}
                        {r.id && scope && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1"
                            onClick={() => void promote(r.id!, scope, r.subject)}
                            disabled={busy === r.id}
                            title="Share with every agent (promote to shared memory)"
                            aria-label={`Share ${r.subject || r.id} with every agent`}
                          >
                            <Share2 className="size-3.5" />
                          </Button>
                        )}
                        {r.id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1"
                            onClick={() => setEditingId(r.id!)}
                            title="Revise this memory"
                            aria-label={`Revise ${r.subject || r.id}`}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        )}
                        {r.id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1 text-ink-muted hover:text-status-bad"
                            onClick={() => void forget(r.id!, r.subject)}
                            disabled={busy === r.id}
                            title="Forget this memory"
                            aria-label={`Forget ${r.subject || r.id}`}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-xs text-ink-primary/85">{r.content}</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                      {r.created_ms ? <span>{fmtTime(r.created_ms)}</span> : null}
                      {r.added_by && (
                        <span
                          title={
                            r.updated_by && r.updated_by !== r.added_by
                              ? `last updated by ${r.updated_by}`
                              : "who added this"
                          }
                        >
                          by <span className="text-ink-secondary">{r.added_by}</span>
                          {r.updated_by && r.updated_by !== r.added_by && (
                            <> · upd. <span className="text-ink-secondary">{r.updated_by}</span></>
                          )}
                        </span>
                      )}
                      {r.tags &&
                        Object.entries(r.tags)
                          .filter(([k]) => k !== "scope") // scope has its own badge up top
                          .map(([k, v]) => (
                            <span key={k} className="rounded-full bg-surface-sunken px-1.5 py-0.5">
                              {k}:{v}
                            </span>
                          ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-col items-center gap-1 py-2">
              {hasMore ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  aria-busy={loadingMore || undefined}
                >
                  {loadingMore ? "loading…" : `Load ${MEM_PAGE_SIZE} more memory`}
                </Button>
              ) : (
                <p className="text-xs text-ink-muted">— end of memory —</p>
              )}
              {moreError && (
                <p className="text-[11px] text-status-bad" role="alert">
                  couldn't load more: {moreError}
                </p>
              )}
            </div>
          </div>
        )}

        <TeachFactDialog
          open={showForm}
          onOpenChange={setShowForm}
          onAdded={(subject) => {
            setShowForm(false);
            ui.toast(memoryLearnedToast(subject), "success");
            void reload();
          }}
          onError={(m) => ui.toast(m, "error")}
        />

        <ReviseFactDialog
          record={editingRecord}
          onOpenChange={(open) => {
            if (!open) setEditingId(null);
          }}
          onRevised={() => {
            setEditingId(null);
            ui.toast(MEMORY_REVISED_TOAST, "success");
            void reload();
          }}
          onError={(m) => ui.toast(m, "error")}
        />

        {!brandNew && (
          <section className="flex flex-col gap-inline rounded-control border border-line-subtle bg-surface-raised p-section">
            <div className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
              <History className="size-3.5" /> Write history
              {!writeLogLoading && (
                <span className="ml-1 normal-case text-ink-muted/70">({writeLogRows.length})</span>
              )}
            </div>
            {writeLogLoading && writeLogRows.length === 0 ? (
              <p className="text-xs text-ink-muted">loading…</p>
            ) : writeLogRows.length === 0 && !hasMoreWriteLog ? (
              <p className="text-xs text-ink-muted">no entries yet</p>
            ) : (
              <>
                {writeLogRows.length === 0 && (
                  <p className="text-xs text-ink-muted">
                    nothing in the loaded pages — load more to search further back
                  </p>
                )}
                {writeLogRows.length > 0 && (
                  <ul aria-label="Write history entries" className="divide-y divide-line-subtle">
                    {writeLogRows.map((raw, i) => {
                      const row = memoryWriteRow(raw);
                      return (
                        <li
                          key={row.seq || i}
                          className="flex items-center gap-row-gap py-row-gap text-xs"
                        >
                          <Badge tone="neutral">{row.op}</Badge>
                          <span className="font-mono text-ink-primary">{row.recordId}</span>
                          <span className="shrink-0 text-ink-muted">{row.agent}</span>
                          <span className="min-w-0 flex-1 truncate text-ink-muted">{row.summary}</span>
                          {row.ts != null && (
                            <span className="ml-auto shrink-0 text-ink-muted">
                              {fmtDateTime(row.ts)}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="flex flex-col items-center gap-1 border-t border-line-subtle px-inline py-row-gap">
                  {hasMoreWriteLog ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void loadMoreWriteLog()}
                      disabled={loadingMoreWriteLog}
                      aria-busy={loadingMoreWriteLog || undefined}
                    >
                      {loadingMoreWriteLog ? "loading…" : `Load ${MEM_LOG_PAGE_SIZE} more`}
                    </Button>
                  ) : (
                    <p className="text-xs text-ink-muted">— end of write history —</p>
                  )}
                  {writeLogError && (
                    <p className="text-[11px] text-status-bad" role="alert">
                      couldn't load more: {writeLogError}
                    </p>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </div>
    </Page>
  );
}

/** One titled section of the memory page: icon plate, title, status badge, action. */
function MemoryPanel({
  icon: Icon,
  title,
  status,
  statusTone = "neutral",
  description,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  status?: string;
  statusTone?: BadgeTone;
  description?: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-inline rounded-control border border-line-subtle bg-surface-raised p-section">
      <div className="flex flex-wrap items-center gap-row-gap">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
          <Icon className="size-3.5 text-ink-muted" />
        </span>
        <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
        {status && <Badge tone={statusTone}>{status}</Badge>}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {description && <p className="text-xs text-ink-muted">{description}</p>}
      {children}
    </section>
  );
}
