// Memory: what the agents remember about you and your work, as notes you can read.
//
// The notes come a page at a time and the search looks through the loaded ones only, so
// the page says so while there are more. What the agents know about you, the upkeep of
// the store and its history are folds beside the notes.
import * as React from "react";
import { Lock, MoreHorizontal, Pencil, Plus, RefreshCw } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { downloadText } from "@/app/export";
import { cn, fmtDateTime, fmtWhen } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Checkbox } from "@/components/ui/v2/controls";
import { Disclosure } from "@/components/ui/v2/disclosure";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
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
  memoryWriteWords,
  parseMemoryJSON,
  type MemoryAudit,
  type MemRecord,
} from "@/lib/memory";
import { ReviseFactDialog, TeachFactDialog } from "./memory-dialogs";
import { More } from "./more";
import { Who, useAgentNames, whoName, type AgentNames } from "./who";
import { capital, count } from "./words";

export function MemoryV2() {
  const ui = useUI();
  const names = useAgentNames();
  // Cursor-paginated record list: /api/memory pages on (CreatedMS, ID) with
  // limit+cursor. The search and the scope filter apply over the loaded pages.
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
  const [selecting, setSelecting] = React.useState(false);
  // undefined until it is read, null when it could not be.
  const [audit, setAudit] = React.useState<MemoryAudit | null | undefined>(undefined);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  // Scope filter: null = all, "" = shared brain, "<scope>" = that
  // agent's private notes. Each agent keeps its own memory; this lets the
  // owner browse them side by side.
  const [scopeFilter, setScopeFilter] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  // Cursor-paginated write/forget history (the journal-backed /api/memory_log).
  const {
    paged: writeLogRows,
    error: writeLogReadError,
    loading: writeLogLoading,
    loadMore: loadMoreWriteLog,
    loadingMore: loadingMoreWriteLog,
    moreError: writeLogError,
    hasMore: hasMoreWriteLog,
    reload: reloadWriteLog,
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
      ui.toast(memoryOpFailedToast("export the notes", e), "error");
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
      ui.toast(memoryOpFailedToast("import the file", e), "error");
    }
  }

  // reloadMeta refreshes the sidecar reads: the hygiene audit plus the store's
  // total active-record count, which the pager does not hand on.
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
    reloadWriteLog();
    await reloadMeta();
  }

  React.useEffect(() => {
    // The pager fetches the list on mount by itself; only the meta reads
    // need a kick here.
    void reloadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The daemon also does this once a day.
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
      ui.toast(memoryOpFailedToast("forget the note", e), "error");
    } finally {
      setBusy(null);
    }
  }

  // prune hard-removes soft-deleted (forgotten/superseded) records older than the
  // cutoff — the "no memory-bomb" sweep. Dry-run first, then confirm.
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
      ui.toast(memoryOpFailedToast("delete the old notes", e), "error");
    }
  }

  // tidy collapses the near-duplicate auto-distilled notes that built up before
  // the write-time subject gate — the "1000+ nonsense entries" cleanup. Keeps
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
      ui.toast(memoryOpFailedToast("merge the duplicates", e), "error");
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
      ui.toast(memoryOpFailedToast("delete the weak notes", e), "error");
    }
  }

  // promote shares a private (agent-scoped) record with every agent —
  // the selective-sharing valve: agents keep their own notes by default, the
  // owner promotes the few worth everyone knowing.
  async function promote(id: string, scope: string, subject?: string) {
    const ok = await ui.confirm(memoryPromoteConfirm(whoName(scope, names), subject));
    if (!ok) return;
    setBusy(id);
    try {
      await postAction("/api/memory/promote", { id });
      ui.toast(MEMORY_PROMOTED_TOAST, "success");
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("share the note", e), "error");
    } finally {
      setBusy(null);
    }
  }

  // byType drives the type breakdown (over all LOADED records, not the filtered view).
  const byType = React.useMemo(() => memoryByType(records), [records]);

  // Per-agent memory map: shared count + each private scope's count,
  // driving the filter chips.
  const notes = React.useMemo(() => memoryVisibleRecords(records, "", null), [records]);
  const scopes = React.useMemo(() => memoryScopes(notes), [notes]);

  const shown = React.useMemo(
    () => memoryVisibleRecords(records, q, scopeFilter),
    [records, q, scopeFilter],
  );

  // The learned operator profile: PREFERENCE facets on reserved subjects.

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
      setSelecting(false);
      await reload();
    } catch (e) {
      ui.toast(memoryOpFailedToast("forget the notes", e), "error");
    } finally {
      setBulkBusy(false);
    }
  }

  const searching = q.trim() !== "" || scopeFilter !== null;
  const known = (total ?? records.length) - (records.length - notes.length);

  return (
    <Page
      title="Memory"
      description="What your agents remember about you and your work."
      className="gap-section"
      actions={
        <>
          <Button variant="primary" onClick={() => setShowForm(true)}>
            <Plus className="size-4" /> Teach something
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void reload()}
            disabled={loading}
            title="Refresh"
            aria-label="Reload memory"
          >
            <RefreshCw className={cn(loading && "animate-spin")} />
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" title="More" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => fileRef.current?.click()}>Import notes from a file</DropdownMenuItem>
              <DropdownMenuItem disabled={records.length === 0} onSelect={() => void exportMemory()}>
                Export all notes to a file
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      <div className="grid gap-section lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex min-w-0 flex-col gap-block">
          {records.length > 0 && (
            <>
              <SearchInput label="Search memories" value={q} onChange={(e) => setQ(e.target.value)} className="sm:w-full" />
              {scopes.scoped.length > 0 && (
                <FilterChips
                  ariaLabel="Memory scope filter"
                  value={memoryScopeFilterId(scopeFilter)}
                  onChange={(id) => setScopeFilter(memoryScopeFromChipId(id))}
                  items={[
                    { id: MEMORY_SCOPE_ALL, label: "All", count: notes.length },
                    { id: memoryScopeChipId(""), label: "Shared", count: scopes.shared },
                    ...scopes.scoped.map(([s, n]) => ({ id: memoryScopeChipId(s), label: `Only ${whoName(s, names)}`, count: n })),
                  ]}
                />
              )}
            </>
          )}

          {err && <ErrorState title="The notes could not be read" message={err} onRetry={() => void reload()} />}

          {!loadedOnce ? (
            !err && <LoadingState label="notes" />
          ) : records.length === 0 ? (
            !err && (
              <EmptyState
                title="No notes yet"
                description="As your agents work they write down what is worth keeping: how you like things done, names, dates. Those notes appear here, and you can add your own."
                action={<Button onClick={() => setShowForm(true)}>Teach something</Button>}
              />
            )
          ) : (
            <>
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-field-gap text-sm text-ink-muted">
                {selecting ? (
                  <>
                    <span className="flex items-center gap-field-gap">
                      <Checkbox
                        id="memory-select-all"
                        checked={allSelected}
                        onCheckedChange={toggleSelectAll}
                        aria-label="Select all loaded records"
                      />
                      <label htmlFor="memory-select-all" className="cursor-pointer">
                        {selected.size === 0 ? "Select all" : `${selected.size} selected`}
                      </label>
                    </span>
                    <span className="flex gap-field-gap" role="toolbar" aria-label="Bulk memory actions">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void bulkForget()}
                        disabled={bulkBusy || selected.size === 0}
                      >
                        Forget selected
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSelected(new Set());
                          setSelecting(false);
                        }}
                        disabled={bulkBusy}
                      >
                        Cancel
                      </Button>
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {searching ? `${shown.length} found` : count(hasMore ? known : shown.length, "note")}
                      {hasMore && `, looking at the newest ${notes.length}`}
                    </span>
                    {shown.length > 0 && (
                      <Button variant="ghost" size="sm" onClick={() => setSelecting(true)}>
                        Select
                      </Button>
                    )}
                  </>
                )}
              </div>

              {shown.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  {q.trim() ? `No note matches “${q.trim()}”.` : "No notes here."}
                  {hasMore && " Older notes are not loaded yet."}
                </p>
              ) : (
                <ul aria-label="Memory records" className="-mt-field-gap divide-y divide-line-subtle">
                  {shown.map((r, i) => (
                    <Note
                      key={r.id || i}
                      record={r}
                      names={names}
                      busy={busy === r.id}
                      selecting={selecting}
                      selected={!!r.id && selected.has(r.id)}
                      onSelect={() => toggleSelect(r.id!)}
                      onRevise={() => setEditingId(r.id!)}
                      onForget={() => void forget(r.id!, r.subject)}
                      onShare={() => void promote(r.id!, memoryRecordScope(r), r.subject)}
                    />
                  ))}
                </ul>
              )}

              {hasMore && (
                <More
                  label={`Load ${MEM_PAGE_SIZE} more notes`}
                  onMore={() => void loadMore()}
                  busy={loadingMore}
                  error={moreError}
                />
              )}
            </>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-field-gap" aria-label="About this memory">
          <Disclosure summary="What they know about you">
            <div className="flex flex-col gap-inline px-field-gap pb-inline text-sm">
              {profile.length === 0 ? (
                <p className="text-ink-muted">
                  {hasMore
                    ? "Nothing in the notes loaded so far."
                    : "Nothing yet. It is put together from the notes once a day."}
                </p>
              ) : (
                <dl aria-label="What they know about you" className="flex flex-col gap-inline">
                  {profile.map((r) => (
                    <div key={r.id}>
                      <dt className="text-xs text-ink-muted">{capital((r.subject || "").slice(PROFILE_PREFIX.length))}</dt>
                      <dd className="break-words text-ink-primary">{r.content}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="text-xs text-ink-muted">Every agent reads this before it starts working.</p>
              <Button size="sm" className="w-fit" onClick={() => void rebuildProfile()}>
                Write it again now
              </Button>
            </div>
          </Disclosure>

          {!brandNew && (
            <Disclosure
              summary={
                <span className="flex items-center justify-between gap-field-gap">
                  Upkeep
                  {(audit?.contradiction_load ?? 0) > 0 && (
                    <Badge tone="warn">{count(audit!.contradiction_load!, "conflict")}</Badge>
                  )}
                </span>
              }
            >
              <div className="flex flex-col gap-block px-field-gap pb-inline text-sm">
                {audit === null ? (
                  <p role="alert" className="text-status-bad">
                    The state of the notes could not be read.
                  </p>
                ) : (
                  audit && (
                    <dl aria-label="State of the notes" className="grid grid-cols-[1fr_auto] gap-x-inline gap-y-1">
                      {(
                        [
                          ["In use", audit.usable, false],
                          ["Out of date", audit.expired, true],
                          ["Set aside", audit.suspended, true],
                          ["Conflicts between notes", audit.contradiction_load, true],
                        ] as const
                      ).map(([label, n, off]) => (
                        <React.Fragment key={label}>
                          <dt className="text-ink-muted">{label}</dt>
                          <dd className={cn("text-right tabular-nums", off && (n ?? 0) > 0 ? "text-status-warn" : "text-ink-primary")}>
                            {n ?? 0}
                          </dd>
                        </React.Fragment>
                      ))}
                      {byType.map((b) => (
                        <React.Fragment key={b.label}>
                          <dt className="text-ink-muted">{`${capital(b.label.toLowerCase())} notes${hasMore ? " loaded" : ""}`}</dt>
                          <dd className="text-right tabular-nums text-ink-primary">{b.count}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                  )
                )}
                <Chore
                  title="Merge duplicates"
                  what="Keeps the best automatic note on each subject."
                  onRun={() => void tidy()}
                />
                <Chore
                  title="Delete weak notes"
                  what="Automatic notes that look like a log or a passing remark."
                  onRun={() => void cleanLowValue()}
                />
                <Chore
                  title="Delete forgotten notes"
                  what={`Those forgotten or replaced more than ${PRUNE_DAYS} days ago, for good.`}
                  onRun={() => void prune()}
                />
              </div>
            </Disclosure>
          )}

          {!brandNew && (
            <Disclosure summary="History">
              <div className="flex flex-col gap-inline px-field-gap pb-inline text-sm">
                {writeLogReadError ? (
                  <p role="alert" className="text-status-bad">
                    The history could not be read: {writeLogReadError}
                  </p>
                ) : writeLogLoading && writeLogRows.length === 0 ? (
                  <p className="text-ink-muted">Loading…</p>
                ) : writeLogRows.length === 0 ? (
                  <p className="text-ink-muted">
                    {hasMoreWriteLog ? "Nothing in the part loaded so far." : "Nothing has been written yet."}
                  </p>
                ) : (
                  <ul aria-label="Write history entries" className="flex flex-col gap-inline">
                    {writeLogRows.map((raw, i) => {
                      const row = memoryWriteRow(raw);
                      const { did, note } = memoryWriteWords(row, records);
                      return (
                        <li key={row.seq || i} title={row.recordId}>
                          <p className="break-words text-ink-primary">
                            {did}: {note}
                          </p>
                          <p className="text-xs text-ink-muted">{fmtWhen(row.ts ?? undefined)}</p>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {hasMoreWriteLog && (
                  <More
                    label={`Load ${MEM_LOG_PAGE_SIZE} more`}
                    onMore={() => void loadMoreWriteLog()}
                    busy={loadingMoreWriteLog}
                    error={writeLogError}
                  />
                )}
              </div>
            </Disclosure>
          )}
        </aside>
      </div>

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
        names={names}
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
    </Page>
  );
}

function Note({
  record: r,
  names,
  busy,
  selecting,
  selected,
  onSelect,
  onRevise,
  onForget,
  onShare,
}: {
  record: MemRecord;
  names: AgentNames;
  busy: boolean;
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  onRevise: () => void;
  onForget: () => void;
  onShare: () => void;
}) {
  const scope = memoryRecordScope(r);
  const sure = r.confidence == null ? 1 : r.confidence;
  const title = r.subject || r.content?.slice(0, 40) || r.id;
  return (
    <li className="flex items-start gap-inline py-block">
      {selecting && r.id && (
        <Checkbox checked={selected} onCheckedChange={onSelect} aria-label={`Select memory ${title}`} className="mt-1" />
      )}
      <div className="min-w-0 flex-1">
        <p className="max-w-prose whitespace-pre-wrap break-words text-base text-ink-primary">{r.content}</p>
        <div className="mt-field-gap flex flex-wrap items-center gap-x-inline gap-y-1 text-xs text-ink-muted">
          {r.subject && <span className="font-medium text-ink-secondary">{r.subject}</span>}
          {r.type && <span>{capital(r.type.toLowerCase())}</span>}
          {r.added_by && (
            <span className="inline-flex min-w-0 items-center gap-1">
              from <Who actor={r.added_by} names={names} />
            </span>
          )}
          {r.created_ms ? <time title={fmtDateTime(r.created_ms)}>{fmtWhen(r.created_ms)}</time> : null}
          {sure < 1 && <span>{Math.round(sure * 100)}% sure</span>}
          {scope && (
            <span className="inline-flex items-center gap-1" title="Other agents do not see this note">
              <Lock className="size-3" aria-hidden /> only {whoName(scope, names)}
            </span>
          )}
        </div>
      </div>
      {r.id && !selecting && (
        <div className="-mr-2 flex shrink-0">
          <Button variant="ghost" size="icon" onClick={onRevise} title="Change this note" aria-label={`Change ${title}`}>
            <Pencil />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" disabled={busy} title="More" aria-label={`More for ${title}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {scope && <DropdownMenuItem onSelect={onShare}>Share with every agent</DropdownMenuItem>}
              <DropdownMenuItem tone="danger" onSelect={onForget}>
                Forget
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </li>
  );
}

/** One cleaning job. It counts first and asks before it changes anything. */
function Chore({ title, what, onRun }: { title: string; what: string; onRun: () => void }) {
  return (
    <div>
      <Button size="sm" onClick={onRun}>
        {title}
      </Button>
      <p className="mt-1 text-xs text-ink-muted">{what}</p>
    </div>
  );
}
