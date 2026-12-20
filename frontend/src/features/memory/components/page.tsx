// page.tsx — memory page + helpers + sub-components (extracted from Memory.tsx). Day 23 god file split.
//
// V2-3f-5 moved the rules UP to `lib/memory.ts` (R2 — the V2 layer may not
// import a feature) and the two write forms to
// `components/v2/knowledge/memory-dialogs.tsx` — the shared Radix dialogs the
// V2 Memory row opens too. What is left here is the legacy page's chrome,
// which the legacy console still serves while the V2 flag is off.

import { useEffect, useMemo, useRef, useState } from "react";
import { Brain, RefreshCw, Search, Trash2, Plus, X, Pencil, Download, Upload, Lock, Share2, Users, Sparkles, ShieldCheck, AlertTriangle, UserRound, History } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtTime } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { useUI } from "@/components/ui/feedback";
import { SkeletonGrid } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { Muted, ErrorText } from "@/components/JsonView";
import { BreakdownBar } from "@/components/Widgets";
import { Page } from "@/components/ui/page";
import { SectionPanel } from "@/components/ui/section-panel";
import { MetricWidget, MetricGrid } from "@/components/ui/metric-widget";
import { Badge } from "@/components/ui/badge";
import { useMemoryLogPager, useMemoryPager } from "@/app/cursor-pager";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { LogHistoryPanel } from "@/components/LogHistoryPanel";
import { Segmented } from "@/components/ui/segmented";
import { ReviseFactDialog, TeachFactDialog } from "@/components/v2/knowledge/memory-dialogs";
import {
  MEMORY_EXPORT_FILE,
  MEMORY_EXPORT_LIMIT,
  MEMORY_FORGOTTEN_TOAST,
  MEMORY_PROMOTED_TOAST,
  MEMORY_REVISED_TOAST,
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

// Memory is the knowledge browser: every durable fact the agent has stored —
// searchable by subject/content/tag, each card showing its type, confidence,
// age and source, with one-click forget.
export function Memory() {
  const ui = useUI();
  // Cursor-paginated record list: /api/memory pages on (CreatedMS, ID) with
  // limit+cursor; the pager pulls MEM_PAGE_SIZE at a time and LoadMoreFooter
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
  const [total, setTotal] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Bulk-cleanup selection: ids of currently loaded records ticked for a
  // one-shot soft-delete via /api/memory/bulk_forget.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [audit, setAudit] = useState<MemoryAudit | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Scope filter (M915): null = all, "" = shared brain, "<scope>" = that
  // agent's private notes. Each agent keeps its own memory; this lets the
  // owner browse them side by side.
  const [scopeFilter, setScopeFilter] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Cursor-paginated write/forget history (the journal-backed /api/memory_log).
  const {
    paged: writeLogRows,
    loading: writeLogLoading,
    loadMore: loadMoreWriteLog,
    loadingMore: loadingMoreWriteLog,
    moreError: writeLogError,
    hasMore: hasMoreWriteLog,
  } = useMemoryLogPager(MEM_LOG_PAGE_SIZE);

  // loadedOnce discriminates boot (skeleton) from a genuinely empty store:
  // the pager starts with an empty page for one pre-fetch frame, so track the
  // first list load's completion explicitly.
  const sawLoad = useRef(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  useEffect(() => {
    if (loading) sawLoad.current = true;
    else if (sawLoad.current) setLoadedOnce(true);
  }, [loading]);

  // Selection survives load-more but drops ids that left the loaded set
  // (forgotten elsewhere, or a reload shrank the pages).
  useEffect(() => {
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
  useEffect(() => {
    // The pager fetches the list on mount by itself; only the meta reads
    // need a kick here.
    void reloadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      const dry = await postAction("/api/memory/prune", { older_than_days: String(PRUNE_DAYS), dry_run: "true" });
      const n = dry.prunable ?? 0;
      if (n === 0) {
        ui.toast(memoryPruneNothingToast(), "success");
        return;
      }
      const ok = await ui.confirm(memoryPruneConfirm(n));
      if (!ok) return;
      const res = await postAction("/api/memory/prune", { older_than_days: String(PRUNE_DAYS), dry_run: "false" });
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

  // byType drives the breakdown bar (over all LOADED records, not the filtered view).
  const byType = useMemo(() => memoryByType(records), [records]);

  // Per-agent memory map (M915): shared count + each private scope's count,
  // driving the filter chips.
  const scopes = useMemo(() => memoryScopes(records), [records]);

  const shown = useMemo(
    () => memoryVisibleRecords(records, q, scopeFilter),
    [records, q, scopeFilter],
  );

  // The learned operator profile (M1000): PREFERENCE facets on reserved subjects.
  // A brain nobody has taught yet. The page used to answer that with three
  // panels of nothing (profile "no profile yet", four zero tiles, "nothing in
  // the loaded pages") wrapped around the one panel that says it plainly.
  // Lead with the empty state; the diagnostics return with the first memory.
  const brandNew = memoryBrandNew({
    loading,
    recordCount: records.length,
    total,
    query: q,
    usable: audit?.usable ?? 0,
  });

  const profile = useMemo(() => memoryProfile(records), [records]);
  const editingRecord = useMemo(
    () => (editingId ? records.find((r) => r.id === editingId) || null : null),
    [editingId, records],
  );

  // ─────────────── bulk select + cleanup (over loaded/filtered records) ───────────────
  const shownIds = useMemo(() => shown.map((r) => r.id).filter((id): id is string => !!id), [shown]);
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
            <span className="text-xs text-muted">
              {shown.length}/{records.length}
              {total != null && total !== records.length ? ` · ${records.length} of ${total} loaded` : ""}
            </span>
          )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="search memories..."
                className="h-7 w-48 rounded-md border border-border bg-panel pl-7 pr-2 text-xs outline-none focus:border-accent"
              />
            </div>
            <Button size="sm" onClick={() => setShowForm(true)} title="Teach the agent a fact">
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
            <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()} title="Import memories from a file">
              <Upload className="size-3.5" /> Import
            </Button>
            <Button variant="ghost" size="sm" onClick={exportMemory} disabled={records.length === 0} title="Export memories to a file">
              <Download className="size-3.5" /> Export
            </Button>
            <Button variant="ghost" size="sm" onClick={tidy} title="Collapse near-duplicate auto-distilled notes — keep the strongest per subject">
              <Sparkles className="size-3.5" /> Tidy
            </Button>
            <Button variant="ghost" size="sm" onClick={cleanLowValue} title="Forget active records that look like logs or low-value automatic notes">
              <ShieldCheck className="size-3.5" /> Clean
            </Button>
            <Button variant="ghost" size="sm" onClick={prune} title="Permanently remove forgotten/superseded records older than 30 days">
              <Trash2 className="size-3.5" /> Prune
            </Button>
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading}>
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            </Button>
          </>
        }
    >
      <SectionPanel
        icon={UserRound}
        title="Operator Profile"
        status={`${profile.length} facet${profile.length === 1 ? "" : "s"}`}
        tone="accent"
      >
        <div className="flex items-center justify-between gap-2 pb-2">
          <p className="text-xs text-muted">
            What AGEZT has learned about you — injected into every run so it knows who it works for. Synthesized daily from your accumulated memory.
          </p>
          <Button size="sm" variant="ghost" onClick={rebuildProfile} title="Rebuild the operator profile from accumulated memory now">
            <Sparkles className="size-3.5" /> Rebuild
          </Button>
        </div>
        {profile.length === 0 ? (
          <p className="text-xs text-muted">No profile yet — it builds up as you work, or click Rebuild to synthesize one now.</p>
        ) : (
          <ul className="space-y-1.5">
            {profile.map((r) => (
              <li key={r.id} className="text-sm">
                <span className="font-medium capitalize text-accent">{(r.subject || "").slice(PROFILE_PREFIX.length)}</span>
                <span className="text-muted">: {r.content}</span>
              </li>
            ))}
          </ul>
        )}
      </SectionPanel>

      {audit && !brandNew && (
        <SectionPanel
          icon={ShieldCheck}
          title="Hygiene"
          status={`${audit.usable ?? 0} usable`}
          tone="good"
        >
          <MetricGrid>
            <MetricWidget
              icon={ShieldCheck}
              label="Usable"
              value={audit.usable ?? 0}
              tone="good"
            />
            <MetricWidget
              icon={Brain}
              label="Expired"
              value={audit.expired ?? 0}
              tone={(audit.expired ?? 0) > 0 ? "bad" : "muted"}
            />
            <MetricWidget
              icon={Brain}
              label="Suspended"
              value={audit.suspended ?? 0}
              tone={(audit.suspended ?? 0) > 0 ? "bad" : "muted"}
            />
            <MetricWidget
              icon={AlertTriangle}
              label="Conflict load"
              value={audit.contradiction_load ?? 0}
              tone={(audit.contradiction_load ?? 0) > 0 ? "warn" : "muted"}
            />
          </MetricGrid>
        </SectionPanel>
      )}

      {scopes.scoped.length > 0 && (
        <Segmented
          ariaLabel="Memory scope filter"
          className="flex-wrap"
          // null (every scope) has no string of its own; "*" stands in for it
          // inside the control and is translated back on the way out.
          value={scopeFilter === null ? "*" : scopeFilter}
          onChange={(v) => setScopeFilter(v === "*" ? null : v)}
          options={[
            { value: "*", label: "All", count: records.length },
            { value: "", label: "Shared", count: scopes.shared, icon: Users },
            ...scopes.scoped.map(([s, n]) => ({ value: s, label: s, count: n, icon: Lock })),
          ]}
        />
      )}

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !loadedOnce ? (
        <SkeletonGrid count={6} />
      ) : shown.length === 0 ? (
        records.length === 0 ? (
          <EmptyState
            icon={Brain}
            title="No memories yet"
            hint="As the agent works, it distills durable facts and preferences here — searchable and one-click to forget."
          />
        ) : (
          <Muted>no memories match “{q.trim()}”</Muted>
        )
      ) : (
        <div className="space-y-2">
          {byType.length > 0 && <BreakdownBar segments={byType} />}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-panel/45 px-3 py-1.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                className="size-3.5 accent-accent"
                checked={allSelected}
                onChange={toggleSelectAll}
                aria-label="Select all loaded records"
              />
              Select all ({shownIds.length})
            </label>
            {selected.size > 0 && (
              <div className="ml-auto flex items-center gap-2" role="toolbar" aria-label="Bulk memory actions">
                <span className="text-xs font-semibold text-foreground">{selected.size} selected</span>
                <Button size="sm" variant="danger" onClick={bulkForget} disabled={bulkBusy} title="Soft-delete every selected record">
                  <Trash2 className="size-3.5" /> Forget selected
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={bulkBusy}>
                  <X className="size-3.5" /> Clear selection
                </Button>
              </div>
            )}
          </div>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {shown.map((r, i) => {
              const scope = memoryRecordScope(r);
              return (
              <li key={r.id || i} className="glass rounded-xl p-3">
                <div className="mb-1 flex items-center gap-2">
                  {r.id && (
                    <input
                      type="checkbox"
                      className="size-3.5 shrink-0 accent-accent"
                      checked={selected.has(r.id)}
                      onChange={() => toggleSelect(r.id!)}
                      aria-label={`Select memory ${r.subject || r.id}`}
                    />
                  )}
                  {r.type && (
                    <span className="rounded bg-accent/15 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-normal text-accent">
                      {r.type}
                    </span>
                  )}
                  {scope && (
                    <span
                      title={`Private to “${scope}” — only that agent recalls this note`}
                      className="flex items-center gap-1 rounded bg-panel px-1.5 py-0.5 text-xs font-semibold text-muted"
                    >
                      <Lock className="size-3" /> {scope}
                    </span>
                  )}
                  <span className="truncate text-sm font-semibold">{r.subject || "—"}</span>
                  <div className="ml-auto flex items-center gap-2">
                    {r.confidence != null && (
                      <span className="text-xs tabular-nums text-muted">conf {Math.round((r.confidence || 0) * 100)}%</span>
                    )}
                    {r.id && scope && (
                      <button
                        onClick={() => promote(r.id!, scope, r.subject)}
                        disabled={busy === r.id}
                        title="Share with every agent (promote to shared memory)"
                        className="text-muted transition-colors hover:text-accent disabled:opacity-50"
                      >
                        <Share2 className="size-3.5" />
                      </button>
                    )}
                    {r.id && (
                      <button
                        onClick={() => setEditingId(r.id!)}
                        title="Revise this memory"
                        className={cn(
                          "transition-colors",
                          editingId === r.id ? "text-accent" : "text-muted hover:text-accent",
                        )}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    )}
                    {r.id && (
                      <button
                        onClick={() => forget(r.id!, r.subject)}
                        disabled={busy === r.id}
                        title="Forget this memory"
                        className="text-muted transition-colors hover:text-bad disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="whitespace-pre-wrap break-words text-xs text-foreground/85">{r.content}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  {r.created_ms ? <span>{fmtTime(r.created_ms)}</span> : null}
                  {r.added_by && (
                    <span title={r.updated_by && r.updated_by !== r.added_by ? `last updated by ${r.updated_by}` : "who added this"}>
                      by <span className="text-foreground/70">{r.added_by}</span>
                      {r.updated_by && r.updated_by !== r.added_by && (
                        <> · upd. <span className="text-foreground/70">{r.updated_by}</span></>
                      )}
                    </span>
                  )}
                  {r.tags &&
                    Object.entries(r.tags)
                      .filter(([k]) => k !== "scope") // scope has its own badge up top
                      .map(([k, v]) => (
                        <span key={k} className="rounded-full bg-panel px-1.5 py-0.5">
                          {k}:{v}
                        </span>
                      ))}
                </div>
              </li>
              );
            })}
          </ul>
          <LoadMoreFooter
            hasMore={hasMore}
            loadingMore={loadingMore}
            moreError={moreError}
            onLoadMore={loadMore}
            pageSize={MEM_PAGE_SIZE}
            label="memory"
          />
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
      <LogHistoryPanel
        icon={History}
        title="Write history"
        rows={writeLogRows}
        loading={writeLogLoading}
        loadMore={loadMoreWriteLog}
        loadingMore={loadingMoreWriteLog}
        moreError={writeLogError}
        hasMore={hasMoreWriteLog}
        pageSize={MEM_LOG_PAGE_SIZE}
        renderRow={(r) => {
          const row = memoryWriteRow(r);
          return (
            <>
              <Badge variant="default">{row.op}</Badge>
              <span className="font-mono text-foreground">{row.recordId}</span>
              <span className="shrink-0 text-muted">{row.agent}</span>
              <span className="min-w-0 flex-1 truncate text-muted">{row.summary}</span>
            </>
          );
        }}
      />
      )}
    </Page>
  );
}

