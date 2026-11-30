// V2 Workflows — the list, as a table you can scan.
//
// WHY THIS EXISTS
//
// The legacy Workflows view was one 1,537-line page with a React Flow canvas
// in it, and its LIST was a stack of glass cards, one per workflow, each
// carrying its own row of badges: the name, the enabled badge, the chain-kind
// chip, the trigger, the node count, the last run and the two action buttons.
//
// A card that carries six badges is not a row. It is a paragraph with a border
// around it, and the operator cannot compare two graphs without reading both
// of them end to end. "Which one is armed? Which one fires on a cron? Which
// one failed last night?" are questions a COLUMN answers.
//
// So this is a TABLE:
//
//   - one row per workflow, with the columns an operator scans (whether it is
//     armed, what it is called, what starts it, how big it is, and whether it
//     worked last);
//   - the counts on the FILTER CHIPS, so "reactive 2" is visible before the
//     operator opens the bucket.
//
// WHAT THE LIST DELIBERATELY DOES NOT HAVE
//
// There is no "Run now" button on a row. The legacy console runs a workflow
// from its CANVAS — the run needs the saved graph, and the legacy run path
// saves the canvas first and then runs it. A row-level "Run now" would have
// to mean "run the SAVED graph" (a different thing, silently) or "save the
// canvas and run it" (a side effect a list row must not have). So the row
// offers OPEN, and the canvas owns running — as it does today.
//
// THE CANVAS IS V2 TOO (V2-3c-6b)
//
// The table hands off to the canvas through an ADDRESS — `#workflows/<name>`
// (see `lib/workflownav.ts`) — because the V2 layer may not import a feature
// (src/boundaries.test.ts, R2) and an address is the one hand-off both
// directions can make. This table READS that address now, so it can switch
// between three states itself:
//
//   - `#workflows` — the table;
//   - `#workflows/<name>` — the canvas for that workflow;
//   - `#workflows/_new` — the table with the create flow open.
//
// The canvas is the SAME component the legacy console renders
// (`components/v2/automate/workflow-canvas.tsx`), so a bookmark opens the same
// graph in either console.
//
// THE SHARED DERIVATIONS
//
// The wire types, the chain kinds, the counts and the name rule all come from
// `lib/workflows.ts` — the SAME functions the legacy view uses, moved up out
// of `features/` so that the V2 layer can reach them without importing a
// feature (R2). There is one copy of each derivation, and it is the copy the
// legacy view still uses, so the two surfaces cannot drift apart.
import * as React from "react";
import { Network, Pencil, Plus, Power, PowerOff, RefreshCw, Trash2 } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { fmtWhen } from "@/app/utils";
import { useUI, type ConfirmOptions } from "@/components/ui/feedback";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { FilterChips } from "@/components/ui/v2/filter-chips";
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
  closeWorkflow,
  openWorkflow,
  openWorkflowCreate,
  WORKFLOW_NEW,
  workflowNameFromHash,
} from "@/lib/workflownav";
import { workflowDraft } from "@/lib/workflowcanvas";
import { toneForStatus, type Tone } from "@/lib/tone";
import {
  filterWorkflows,
  workflowChainKind,
  workflowCounts,
  WORKFLOW_WINDOW,
  type WorkflowFilter,
  type WorkflowRow,
  type Wf,
  type WfTemplate,
} from "@/lib/workflows";
import { WorkflowCanvasV2 } from "@/components/v2/automate/workflow-canvas";
import { WorkflowCreateDialog } from "@/components/v2/automate/workflow-create";

/**
 * The V2 vocabulary for the console's tone keys.
 *
 * A tone is a MEANING; the two consoles speak different colour vocabularies
 * (the legacy flat tokens and the V2 semantic scale). The key is shared, the
 * class is not.
 */
const TONE_TEXT: Record<Tone, string> = {
  accent: "text-accent",
  good: "text-status-good",
  warn: "text-status-warn",
  bad: "text-status-bad",
  muted: "text-ink-muted",
};

const TONE_BADGE: Record<Tone, BadgeTone> = {
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
  muted: "neutral",
};

/** The dot that carries a last run's tone — the same scale, as a fill. */
const TONE_DOT: Record<Tone, string> = {
  accent: "bg-accent",
  good: "bg-status-good",
  warn: "bg-status-warn",
  bad: "bg-status-bad",
  muted: "bg-ink-muted",
};

export function WorkflowsV2() {
  const ui = useUI();
  const [rows, setRows] = React.useState<WorkflowRow[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<WorkflowFilter>("all");
  const [rowWin, setRowWin] = React.useState(WORKFLOW_WINDOW);
  // The create flow, and the graph it just made. The new graph is UNSAVED,
  // so it has no address of its own yet — it lives here until it is saved.
  const [creating, setCreating] = React.useState(false);
  const [templates, setTemplates] = React.useState<WfTemplate[] | null>(null);
  const [draft, setDraft] = React.useState<Wf | null>(null);

  // The ADDRESS (V2-3c-5): `#workflows/<name>` opens a graph, `#workflows/_new`
  // asks for the create flow. The table reads it, so it can be the table, the
  // canvas or the table with the create flow open.
  const addressed = workflowNameFromHash();
  const wantsCreate = addressed === WORKFLOW_NEW;
  // The workflow the address names — null when the address names no workflow.
  const canvasName = addressed && !wantsCreate ? addressed : null;
  // The table is on screen unless a canvas took its place.
  const showTable = !draft && !canvasName;

  async function reload() {
    setLoading(true);
    try {
      // with_runs makes the daemon fold the journal ONCE for the whole list, so
      // every row can say whether it last succeeded. Without it the list is the
      // cheap answer the CLI wants.
      const d = await getJSON("/api/workflows", { with_runs: "true" });
      setRows((d.workflows || []) as WorkflowRow[]);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    // The canvas has its own live arc; the table does not poll behind it.
    if (!showTable) return;
    reload();
    const id = setInterval(reload, 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTable]);

  // The address asked for the create flow — open it.
  React.useEffect(() => {
    if (wantsCreate) setCreating(true);
  }, [wantsCreate]);

  // The gallery loads lazily, the first time the create form opens.
  React.useEffect(() => {
    if (!creating || templates !== null) return;
    getJSON("/api/workflows/templates")
      .then((d) => setTemplates((d.templates || []) as WfTemplate[]))
      .catch(() => setTemplates([]));
  }, [creating, templates]);

  // A new filter starts from the top of its result set.
  React.useEffect(() => {
    setRowWin(WORKFLOW_WINDOW);
  }, [filter]);

  const chips = React.useMemo(() => workflowCounts(rows), [rows]);
  const shown = React.useMemo(() => filterWorkflows(rows, filter), [rows, filter]);
  const visible = shown.slice(0, rowWin);

  /**
   * One action on one workflow.
   *
   * The action that deletes real work (remove) is confirmed; the one that
   * merely arms or disarms a trigger is not, because the operator asked for
   * exactly that.
   */
  async function act(
    name: string,
    path: "/api/workflows/enable" | "/api/workflows/remove",
    params: Record<string, string>,
    opts: { confirm?: ConfirmOptions; success?: string } = {},
  ) {
    if (opts.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(name);
    try {
      await postAction(path, params);
      if (opts.success) ui.toast(opts.success, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  // ---- the canvas ----
  //
  // The graph the create flow made is UNSAVED, so it is handed over as the
  // canvas's starting graph. A workflow the address names is loaded by the
  // canvas itself — one fetch, one owner.
  if (draft) {
    return (
      <WorkflowCanvasV2
        name={draft.name}
        initial={draft}
        onClose={() => {
          setDraft(null);
          closeWorkflow();
        }}
      />
    );
  }
  if (canvasName) {
    return <WorkflowCanvasV2 name={canvasName} onClose={closeWorkflow} />;
  }

  return (
    <Page
      icon={Network}
      title="Workflows"
      description="The graphs the daemon runs - what starts them, how big they are, and whether they worked last."
      width="full"
      actions={
        <>
          {rows && <span className="text-xs text-ink-muted">{rows.length} workflow(s)</span>}
          <Button variant="ghost" onClick={reload} disabled={loading} title="Refresh">
            <RefreshCw className={loading ? "animate-spin" : undefined} />
          </Button>
          <Button variant="primary" onClick={openWorkflowCreate}>
            <Plus />
            New workflow
          </Button>
        </>
      }
    >
      <WorkflowCreateDialog
        open={creating}
        onOpenChange={(open) => {
          setCreating(open);
          // Closing the create flow gives the ADDRESS back: it asked for the
          // flow, and the flow is over.
          if (!open) closeWorkflow();
        }}
        templates={templates || []}
        onCreate={(name, templateName) => {
          setCreating(false);
          setDraft(workflowDraft(name, templates?.find((t) => t.name === templateName)));
        }}
      />

      <FilterChips
        items={chips.map((c) => ({ id: c.id, label: c.label, count: c.count }))}
        value={filter}
        onChange={setFilter}
        ariaLabel="Filter the workflows by how they start"
      />

      {err ? (
        <ErrorState message={err} onRetry={reload} />
      ) : !rows ? (
        <LoadingState label="Workflows" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={Network}
          title={rows.length === 0 ? "No workflows yet" : "Nothing in this bucket"}
          description={
            rows.length === 0
              ? "Create one and build it on the canvas - or save a graph JSON with `agt workflow save --file`."
              : "No workflow starts this way. Pick another bucket to see the rest."
          }
        />
      ) : (
        <Table caption="The workflows the daemon holds">
          <TableHead>
            <TableHeaderRow>
              <TableHeaderCell className="w-40">Status</TableHeaderCell>
              <TableHeaderCell className="w-64">Workflow</TableHeaderCell>
              <TableHeaderCell className="w-48">Trigger</TableHeaderCell>
              <TableHeaderCell className="w-24">Size</TableHeaderCell>
              <TableHeaderCell className="w-48">Last run</TableHeaderCell>
              <TableHeaderCell className="w-40" align="right">
                Actions
              </TableHeaderCell>
            </TableHeaderRow>
          </TableHead>
          <TableBody>
            {visible.map((w) => {
              const kind = workflowChainKind(w);
              const run = w.last_run;
              const runTone = toneForStatus(run?.status);
              return (
                <TableRow key={w.id || w.name}>
                  <TableCell>
                    <span className="inline-flex items-center gap-field-gap">
                      <Badge tone={w.enabled ? "good" : "neutral"}>
                        {w.enabled ? "enabled" : "disabled"}
                      </Badge>
                      <Badge tone={TONE_BADGE[kind.tone]} title={kind.detail}>
                        {kind.label}
                      </Badge>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="block truncate font-mono text-sm text-ink-primary">
                      {w.name}
                    </span>
                    {w.description && (
                      <span className="block truncate text-xs text-ink-muted">{w.description}</span>
                    )}
                  </TableCell>
                  <TableCell className="truncate text-xs text-ink-secondary">
                    <span title={w.trigger_detail || ""}>
                      {w.trigger_kind}
                      {w.trigger_detail ? ` (${w.trigger_detail})` : ""}
                    </span>
                  </TableCell>
                  <TableCell mono>{`${w.node_count ?? "?"} node(s)`}</TableCell>
                  <TableCell>
                    {run?.status ? (
                      <span
                        className={`inline-flex items-center gap-field-gap text-xs ${TONE_TEXT[runTone]}`}
                        title={`Last run ${run.status}${run.at_ms ? ` at ${new Date(run.at_ms).toLocaleString()}` : ""}`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${TONE_DOT[runTone]} ${run.status === "running" ? "animate-pulse" : ""}`}
                        />
                        {run.status}
                        {run.at_ms ? ` ${fmtWhen(run.at_ms)}` : ""}
                        {run.duration_ms ? ` · ${(run.duration_ms / 1000).toFixed(1)}s` : ""}
                      </span>
                    ) : (
                      <span className="text-xs text-ink-muted">never run</span>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <span className="inline-flex items-center justify-end gap-field-gap">
                      <Button
                        variant="ghost"
                        onClick={() => openWorkflow(w.name)}
                        title={`Open ${w.name} on the canvas`}
                      >
                        <Pencil />
                        Open
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy === w.name}
                        onClick={() =>
                          act(
                            w.name,
                            "/api/workflows/enable",
                            { ref: w.name, enabled: w.enabled ? "false" : "true" },
                            {},
                          )
                        }
                        title={w.enabled ? `Disable ${w.name}` : `Enable ${w.name}`}
                      >
                        {w.enabled ? <PowerOff /> : <Power />}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy === w.name}
                        onClick={() =>
                          act(
                            w.name,
                            "/api/workflows/remove",
                            { ref: w.name },
                            {
                              confirm: {
                                title: `Remove workflow ${w.name}?`,
                                message: "The graph is deleted; past runs stay in the journal.",
                                confirmLabel: "Remove",
                                danger: true,
                              },
                              success: `${w.name} removed`,
                            },
                          )
                        }
                        title={`Remove ${w.name}`}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {shown.length > rowWin && (
        <div className="flex items-center justify-center gap-row-gap py-inline text-xs text-ink-muted">
          <span>
            {rowWin} of {shown.length}
          </span>
          <Button variant="ghost" onClick={() => setRowWin((v) => v + WORKFLOW_WINDOW)}>
            Load more
          </Button>
        </div>
      )}
    </Page>
  );
}
