// Workflows: the list. A workflow has an address (`#workflows/<name>`) that opens it on
// the canvas; `#workflows/_new` opens the list with the form for a new one.
//
// There is no "Run now" here: running saves the canvas first, so it belongs to the canvas.
import * as React from "react";
import { GitFork, Plus, RefreshCw } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI, type ConfirmOptions } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { DropdownMenuItem } from "@/components/ui/v2/dropdown-menu";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { WorkflowCanvasV2 } from "@/components/v2/automate/workflow-canvas";
import { WorkflowCreateDialog } from "@/components/v2/automate/workflow-create";
import { useNow } from "@/components/v2/observe/people";
import { runBadge } from "@/components/v2/observe/story";
import { moment, plural, took } from "@/components/v2/observe/words";
import { workflowDraft } from "@/lib/workflowcanvas";
import { WORKFLOW_NEW, closeWorkflow, openWorkflow, openWorkflowCreate, workflowNameFromHash } from "@/lib/workflownav";
import {
  WORKFLOW_WINDOW,
  filterWorkflows,
  workflowCounts,
  type Wf,
  type WfTemplate,
  type WorkflowFilter,
  type WorkflowRow,
} from "@/lib/workflows";
import { Machine, RowMenu } from "./parts";
import { workflowStart } from "./rhythm";

const KINDS: Record<WorkflowFilter, string> = {
  all: "All",
  draft: "Off",
  scheduled: "By the clock",
  reactive: "When something happens",
  "on-demand": "On request",
};

export function WorkflowsV2() {
  const ui = useUI();
  const now = useNow();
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

  const addressed = workflowNameFromHash();
  const wantsCreate = addressed === WORKFLOW_NEW;
  const canvasName = addressed && !wantsCreate ? addressed : null;
  const showList = !draft && !canvasName;

  async function reload() {
    setLoading(true);
    try {
      // with_runs adds how each one went the last time.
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
    // The canvas has its own live updates; the list does not poll behind it.
    if (!showList) return;
    reload();
    const id = setInterval(reload, 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showList]);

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

  // A new graph is not saved yet, so it is handed over; one with an address is loaded by
  // the canvas itself.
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
    // Another address is another canvas: nothing of the one before may be saved over it.
    return <WorkflowCanvasV2 key={canvasName} name={canvasName} onClose={closeWorkflow} />;
  }

  const newWorkflow = (
    <Button variant="primary" onClick={openWorkflowCreate}>
      <Plus className="size-4" /> New workflow
    </Button>
  );

  return (
    <Page
      title="Workflows"
      description="Fixed series of steps that run the same way every time."
      actions={
        <>
          <Button size="icon" variant="ghost" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
          {rows && rows.length > 0 && newWorkflow}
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

      {err && rows && (
        <p role="alert" className="rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
          The workflows could not be read again ({err}). This is the list from the last time.
        </p>
      )}
      {err && !rows ? (
        <ErrorState title="The workflows could not be read" message={err} onRetry={() => void reload()} />
      ) : !rows ? (
        <LoadingState label="workflows" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No workflows yet"
          description="Put steps together on a canvas: when this comes in, ask a model, use a tool, wait for a yes. Start from a template or describe what you want."
          action={newWorkflow}
        />
      ) : (
        <>
          <FilterChips
            items={chips.map((c) => ({ id: c.id, label: KINDS[c.id], count: c.count }))}
            value={filter}
            onChange={setFilter}
            ariaLabel="Filter the workflows by how they start"
          />
          {shown.length === 0 ? (
            <EmptyState title="No workflow of this kind" action={<Button onClick={() => setFilter("all")}>Show all workflows</Button>} />
          ) : (
            <ul aria-label="Workflows" className="divide-y divide-line-subtle">
              {visible.map((w) => (
                <WorkflowItem
                  key={w.id || w.name}
                  row={w}
                  now={now}
                  busy={busy === w.name}
                  onToggle={() =>
                    void act(
                      w.name,
                      "/api/workflows/enable",
                      { ref: w.name, enabled: w.enabled ? "false" : "true" },
                      { success: w.enabled ? `${w.name} no longer starts by itself` : `${w.name} is on` },
                    )
                  }
                  onRemove={() =>
                    void act(w.name, "/api/workflows/remove", { ref: w.name }, {
                      confirm: {
                        title: `Remove ${w.name}?`,
                        message: "Its steps are deleted for good. What it did before stays in the history.",
                        confirmLabel: "Remove",
                        danger: true,
                      },
                      success: `${w.name} removed`,
                    })
                  }
                />
              ))}
            </ul>
          )}
        </>
      )}

      {shown.length > rowWin && (
        <Button className="self-start" onClick={() => setRowWin((v) => v + WORKFLOW_WINDOW)}>
          Load more, {shown.length - rowWin} left
        </Button>
      )}
    </Page>
  );
}

function WorkflowItem({ row: w, now, busy, onToggle, onRemove }: { row: WorkflowRow; now: number; busy: boolean; onToggle: () => void; onRemove: () => void }) {
  const run = w.last_run;
  const badge = run?.status ? runBadge(run.status) : null;
  const start = workflowStart(w.trigger_kind, w.trigger_detail);
  return (
    <li className="flex items-start gap-inline py-inline">
      <Machine icon={GitFork} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-field-gap text-base font-medium text-ink-primary">
          <a href={`#workflows/${encodeURIComponent(w.name)}`} className="min-w-0 break-words hover:underline">
            {w.name}
          </a>
          {!w.enabled && <Badge title="It does not start by itself. You can still run it from the canvas.">Off</Badge>}
          {badge && <Badge tone={badge.tone}>{badge.tone === "bad" ? "Failed last time" : badge.word}</Badge>}
        </p>
        {w.description && <p className="line-clamp-2 max-w-prose break-words text-sm text-ink-secondary">{w.description}</p>}
        <p className="mt-0.5 break-words text-sm text-ink-muted">
          {start.words}
          {start.raw && (
            <>
              {" "}
              <code className="break-words font-mono text-xs">{start.raw}</code>
            </>
          )}
          . {w.node_count == null ? "" : `${plural(w.node_count, "step")}. `}
          {run?.status
            ? `Last run ${run.at_ms ? moment(run.at_ms, now) : "at a time that is not known"}${run.duration_ms ? `, took ${took(run.duration_ms)}` : ""}.`
            : "Never run."}
        </p>
      </div>
      <RowMenu label={`More for ${w.name}`} disabled={busy}>
        <DropdownMenuItem onSelect={() => openWorkflow(w.name)}>Open on the canvas</DropdownMenuItem>
        <DropdownMenuItem onSelect={onToggle}>{w.enabled ? "Turn off" : "Turn on"}</DropdownMenuItem>
        <DropdownMenuItem tone="danger" onSelect={onRemove}>
          Remove
        </DropdownMenuItem>
      </RowMenu>
    </li>
  );
}
