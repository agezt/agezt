// V2 Config Center — Admin › Config Center (V2-3h).
//
// WHY THIS EXISTS
//
// Config Center is the editable companion to the read-only Config inventory:
// schema-driven sections (one per channel/area) backed by the daemon's config
// store + vault, a quick-action deck for the common routes, and the agent
// runtime configuration store. The legacy page answered with glass cards, a
// hand-rolled `ConfigModal`, a legacy `<Disclosure>` and every rule copied
// inline.
//
// This is the same contract on the V2 layer:
//
//   - the sections are grouped into Core / Channels / Skills & Plugins with a
//     sticky section nav and a search box; registered sections carry their
//     provenance;
//   - each setting row is the SHARED `./configcenter-field` — one
//     implementation the legacy page renders too — and its edit form is the
//     shared Radix dialog;
//   - the quick-config cards open the shared `./configcenter-dialogs` quick
//     dialog, and the agent runtime key form is the shared agent dialog —
//     again the same ones the legacy page opens;
//   - reload boundaries sit above the deck, the agent runtime config folds
//     inside an Accordion, and the effective inventory folds at the foot;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, an empty search is the shared `EmptyState`.
//
// The rules moved UP to `lib/configcenter.ts` (R2) and the legacy page reads
// the same copy: the types, categories and icons, the reload-boundary folds,
// the search filter, the quick-action builder, the field derivations, the
// save toasts and the agent-runtime rules.
import * as React from "react";
import {
  ArrowRight,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  Zap,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/v2/controls";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { ConfigInventory } from "@/components/ConfigInventory";
import { FieldRow, type ConfigToastFn } from "./configcenter-field";
import { AgentRuntimeKeyDialog, QuickConfigDialog } from "./configcenter-dialogs";
import {
  CATEGORY_ORDER,
  CONFIG_AGENT_ADD_LABEL,
  CONFIG_AGENT_ALL_ELIGIBLE,
  CONFIG_AGENT_DELETED_TOAST,
  CONFIG_AGENT_EMPTY,
  CONFIG_AGENT_LOADING,
  CONFIG_AGENT_MASKED,
  CONFIG_AGENT_PANEL_TITLE,
  CONFIG_BOUNDARIES_TITLE,
  CONFIG_EFFECTIVE_SUMMARY,
  CONFIG_EMPTY_TITLE,
  CONFIG_REFRESH_LABEL,
  CONFIG_SEARCH_LABEL,
  CONFIG_SEARCH_PLACEHOLDER,
  agentConfigAccessLines,
  agentConfigDeleteAsk,
  agentConfigRatingTone,
  agentConfigRuntimeSummary,
  agentConfigScopeLabel,
  buildQuickConfigActions,
  configAgentLoadFailed,
  configEmptyHint,
  configFilterSections,
  configGroupSections,
  configSectionSetCount,
  configSetCount,
  envPreview,
  iconFor,
  isRegistered,
  reloadBoundariesFromSections,
  sectionDomID,
  summarizeAgentConfigEntries,
  summarizeReloadBoundaries,
  type AgentConfigEntry,
  type QuickConfigAction,
  type ReloadBoundary,
  type Section,
  type ValueEntry,
} from "@/lib/configcenter";

const SEARCH_CLASS =
  "h-7 w-44 rounded-control border border-line-control bg-surface-inset pl-7 pr-2 text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-56";

export function ConfigCenterV2() {
  const { toast, confirm } = useUI();
  const [sections, setSections] = React.useState<Section[] | null>(null);
  const [reloadBoundaries, setReloadBoundaries] = React.useState<ReloadBoundary[]>([]);
  const [values, setValues] = React.useState<Record<string, ValueEntry>>({});
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeQuick, setActiveQuick] = React.useState<QuickConfigAction | null>(null);
  const [agentEntries, setAgentEntries] = React.useState<AgentConfigEntry[] | null>(null);
  const [agentBusy, setAgentBusy] = React.useState(false);
  const [agentOpen, setAgentOpen] = React.useState(false);

  const loadValues = React.useCallback(async () => {
    const v = await getJSON("/api/config/values");
    const map: Record<string, ValueEntry> = {};
    for (const f of v.fields || []) map[f.env] = f;
    setValues(map);
  }, []);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      const [sch] = await Promise.all([getJSON("/api/config/schema"), loadValues()]);
      const nextSections: Section[] = (sch.sections ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        help: s.help,
        source: s.source,
        fields: s.fields ?? [],
      }));
      setSections(nextSections);
      const boundaries: ReloadBoundary[] = (sch.reload_boundaries ?? []).map((b) => ({
        apply: b.apply,
        envs: b.envs ?? [],
      }));
      setReloadBoundaries(boundaries.length ? boundaries : reloadBoundariesFromSections(nextSections));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [loadValues]);

  const loadAgent = React.useCallback(async () => {
    const res = await getJSON("/api/configcenter/list");
    setAgentEntries(res.entries || []);
  }, []);

  const refreshAgent = React.useCallback(() => {
    void loadAgent().catch((e) => {
      toast(configAgentLoadFailed((e as Error).message), "error");
      setAgentEntries([]);
    });
  }, [loadAgent, toast]);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  React.useEffect(() => {
    refreshAgent();
  }, [refreshAgent]);

  async function removeAgent(entry: AgentConfigEntry) {
    if (!(await confirm(agentConfigDeleteAsk(entry)))) return;
    setAgentBusy(true);
    try {
      await postJSON("/api/configcenter/delete", { key: entry.key });
      await loadAgent();
      toast(CONFIG_AGENT_DELETED_TOAST, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setAgentBusy(false);
    }
  }

  const setCount = React.useMemo(() => configSetCount(values), [values]);
  const boundarySummary = React.useMemo(
    () =>
      reloadBoundaries.length
        ? reloadBoundaries
        : sections
          ? reloadBoundariesFromSections(sections)
          : [],
    [reloadBoundaries, sections],
  );
  const filtered = React.useMemo(
    () => (sections ? configFilterSections(sections, query) : []),
    [sections, query],
  );
  const grouped = React.useMemo(() => configGroupSections(filtered), [filtered]);
  const quickActions = React.useMemo(
    () => buildQuickConfigActions(sections || [], values),
    [sections, values],
  );
  const agentSummary = React.useMemo(
    () => summarizeAgentConfigEntries(agentEntries || []),
    [agentEntries],
  );

  const jumpTo = (id: string) => {
    const el = typeof document !== "undefined" ? document.getElementById(sectionDomID(id)) : null;
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  return (
    <Page
      icon={SlidersHorizontal}
      title="Config Center"
      width="readable"
      mode="scroll"
      className="gap-block"
      actions={
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={CONFIG_SEARCH_PLACEHOLDER}
              className={SEARCH_CLASS}
              aria-label={CONFIG_SEARCH_LABEL}
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reload()}
            disabled={loading}
            aria-label={CONFIG_REFRESH_LABEL}
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />{" "}
            {CONFIG_REFRESH_LABEL}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-block px-gutter pb-section">
        {sections && <ReloadBoundarySummary boundaries={boundarySummary} setCount={setCount} />}

        {sections && quickActions.length > 0 && (
          <QuickConfigDeck actions={quickActions} onPick={setActiveQuick} />
        )}
        {activeQuick && (
          <QuickConfigDialog
            key={activeQuick.id}
            action={activeQuick}
            values={values}
            onSaved={loadValues}
            toast={toast}
            onClose={() => setActiveQuick(null)}
          />
        )}

        <AgentRuntimeConfigPanel
          entries={agentEntries}
          summary={agentSummary}
          busy={agentBusy}
          onRefresh={refreshAgent}
          onAdd={() => setAgentOpen(true)}
          onRemove={(entry) => void removeAgent(entry)}
        />
        {agentOpen && (
          <AgentRuntimeKeyDialog
            open={agentOpen}
            onOpenChange={setAgentOpen}
            onSaved={loadAgent}
            toast={toast}
          />
        )}

        {err ? (
          <ErrorState message={err} onRetry={() => void reload()} />
        ) : !sections ? (
          <LoadingState label="Config Center" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title={CONFIG_EMPTY_TITLE}
            description={configEmptyHint(query)}
          />
        ) : (
          <div className="grid gap-block lg:grid-cols-[12rem_minmax(0,1fr)]">
            <nav className="hidden self-start lg:sticky lg:top-2 lg:block" aria-label="Config sections">
              <div className="flex flex-col gap-block">
                {CATEGORY_ORDER.filter((c) => grouped[c]?.length).map((cat) => (
                  <div key={cat}>
                    <div className="mb-1 px-row-gap text-xs font-semibold uppercase text-ink-muted">
                      {cat}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {grouped[cat].map((sec) => {
                        const Icon = iconFor(sec);
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => jumpTo(sec.id)}
                            className="flex w-full items-center gap-row-gap rounded-control px-row-gap py-field-gap text-left text-xs text-ink-secondary transition-colors hover:bg-surface-sunken hover:text-ink-primary"
                          >
                            <Icon className="size-3.5 shrink-0 text-ink-muted" />
                            <span className="truncate">{sec.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </nav>

            <div className="flex min-w-0 flex-col gap-section">
              {CATEGORY_ORDER.filter((c) => grouped[c]?.length).map((cat) => (
                <section key={cat} className="flex flex-col gap-row-gap">
                  <h3 className="text-[11px] font-semibold uppercase text-ink-muted">{cat}</h3>
                  {grouped[cat].map((sec) => (
                    <SectionCard
                      key={sec.id + (query.trim() ? "·q" : "")}
                      section={sec}
                      values={values}
                      onSaved={loadValues}
                      toast={toast}
                    />
                  ))}
                </section>
              ))}
            </div>
          </div>
        )}

        <Accordion
          type="single"
          collapsible
          className="rounded-control border border-line-subtle bg-surface-raised px-inline"
        >
          <AccordionItem value="effective" className="border-b-0">
            <AccordionTrigger>
              <span className="truncate text-xs font-semibold text-ink-primary">
                {CONFIG_EFFECTIVE_SUMMARY}
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <ConfigInventory />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
    </Page>
  );
}

function ReloadBoundarySummary({
  boundaries,
  setCount,
}: {
  boundaries: ReloadBoundary[];
  setCount: number;
}) {
  const summary = summarizeReloadBoundaries(boundaries);
  if (summary.live + summary.restart === 0) return null;
  const live = boundaries.find((b) => b.apply === "live")?.envs || [];
  const restart = boundaries.find((b) => b.apply === "restart")?.envs || [];
  return (
    <section className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-field-gap text-xs">
      <div className="mr-1 flex items-center gap-row-gap font-medium text-ink-primary">
        <RefreshCw className="size-3.5 text-accent" />
        <span>{CONFIG_BOUNDARIES_TITLE}</span>
      </div>
      <Badge tone="accent" title={envPreview(live)}>
        <Zap className="size-2.5" /> {summary.live} live
      </Badge>
      <Badge tone="neutral" title={envPreview(restart)}>
        <RotateCw className="size-2.5" /> {summary.restart} restart
      </Badge>
      {setCount > 0 && <span className="text-ink-muted">{setCount} configured</span>}
    </section>
  );
}

function QuickConfigDeck({
  actions,
  onPick,
}: {
  actions: QuickConfigAction[];
  onPick: (action: QuickConfigAction) => void;
}) {
  return (
    <section className="grid gap-block sm:grid-cols-2 xl:grid-cols-3">
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <button
            key={action.id}
            type="button"
            onClick={() => onPick(action)}
            className={cn(
              "group flex min-h-28 flex-col rounded-control border border-line-subtle bg-surface-raised p-block text-left shadow-e1 transition-colors hover:border-accent/60",
              action.tone === "good" && "border-status-good/30",
              action.tone === "warn" && "border-status-warn/30",
            )}
          >
            <span className="flex items-start gap-row-gap">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-accent/30 bg-accent/10 text-accent">
                <Icon className="size-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink-primary">
                  {action.title}
                </span>
                <span className="mt-0.5 block text-xs text-ink-muted">{action.detail}</span>
              </span>
              <Badge
                tone={
                  action.tone === "good" ? "good" : action.tone === "warn" ? "warn" : "accent"
                }
              >
                {action.configured}/{action.total}
              </Badge>
            </span>
            <span className="mt-auto inline-flex items-center gap-field-gap pt-block text-xs font-medium text-accent">
              Configure <ArrowRight className="size-3" />
            </span>
          </button>
        );
      })}
    </section>
  );
}

function SectionCard({
  section,
  values,
  onSaved,
  toast,
}: {
  section: Section;
  values: Record<string, ValueEntry>;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
}) {
  const Icon = iconFor(section);
  const registered = isRegistered(section);
  const setCount = configSectionSetCount(section, values);
  return (
    <section
      id={sectionDomID(section.id)}
      aria-label={`Config section: ${section.name}`}
      className="scroll-mt-2 rounded-control border border-line-subtle bg-surface-raised"
    >
      <div className="flex items-center gap-row-gap border-b border-line-subtle px-inline py-row-gap">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
          <Icon className="size-3.5 text-ink-muted" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-ink-primary">{section.name}</div>
          <div className="text-[11px] text-ink-muted">
            {setCount}/{section.fields.length} set
            {registered && (
              <span className="ml-row-gap">Registered by {section.source}</span>
            )}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-row-gap px-inline py-block">
        {section.help && <p className="text-xs text-ink-muted">{section.help}</p>}
        {section.fields.map((f) => (
          <FieldRow
            key={f.env}
            field={f}
            entry={values[f.env]}
            onSaved={onSaved}
            toast={toast}
          />
        ))}
      </div>
    </section>
  );
}

function AgentRuntimeConfigPanel({
  entries,
  summary,
  busy,
  onRefresh,
  onAdd,
  onRemove,
}: {
  entries: AgentConfigEntry[] | null;
  summary: ReturnType<typeof summarizeAgentConfigEntries>;
  busy: boolean;
  onRefresh: () => void;
  onAdd: () => void;
  onRemove: (entry: AgentConfigEntry) => void;
}) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised px-inline">
      <Accordion type="single" collapsible>
        <AccordionItem value="agent" className="border-b-0">
          <AccordionTrigger>
            <span className="flex min-w-0 flex-1 items-center gap-row-gap">
              <Shield className="size-4 shrink-0 text-accent" />
              <span
                role="heading"
                aria-level={3}
                className="truncate text-xs font-semibold text-ink-primary"
              >
                {CONFIG_AGENT_PANEL_TITLE}
              </span>
              <span className="ml-auto truncate text-[11px] font-normal text-ink-muted">
                {agentConfigRuntimeSummary(entries !== null, summary)}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-row-gap">
              <div className="flex flex-wrap items-center gap-row-gap">
                {entries && (
                  <div className="flex flex-wrap gap-field-gap">
                    <Badge tone="neutral">{summary.total} total</Badge>
                    <Badge tone="accent">{summary.identityBound} identity-bound</Badge>
                    <Badge tone="neutral">{summary.shared} shared</Badge>
                    <Badge tone="warn">{summary.restricted} restricted</Badge>
                    <Badge tone="bad">{summary.secret} secret</Badge>
                  </div>
                )}
                <span className="ml-auto flex items-center gap-row-gap">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={onRefresh}
                    disabled={busy}
                    aria-label="Refresh agent config"
                  >
                    <RefreshCw className={cn("size-3.5", busy && "animate-spin")} /> Refresh
                  </Button>
                  <Button size="sm" variant="primary" onClick={onAdd} disabled={busy}>
                    <Plus className="size-3.5" /> {CONFIG_AGENT_ADD_LABEL}
                  </Button>
                </span>
              </div>

              {!entries ? (
                <div className="py-row-gap text-xs text-ink-muted">{CONFIG_AGENT_LOADING}</div>
              ) : entries.length === 0 ? (
                <div className="py-row-gap text-xs text-ink-muted">{CONFIG_AGENT_EMPTY}</div>
              ) : (
                <div className="overflow-hidden rounded-control border border-line-subtle">
                  <Table caption="Agent runtime config">
                    <TableHead>
                      <TableHeaderRow>
                        <TableHeaderCell>Key</TableHeaderCell>
                        <TableHeaderCell>Value</TableHeaderCell>
                        <TableHeaderCell>Rating</TableHeaderCell>
                        <TableHeaderCell>Access</TableHeaderCell>
                        <TableHeaderCell align="right">Actions</TableHeaderCell>
                      </TableHeaderRow>
                    </TableHead>
                    <TableBody>
                      {entries.map((entry) => {
                        const access = agentConfigAccessLines(entry);
                        return (
                          <TableRow key={entry.key}>
                            <TableCell>
                              <div className="min-w-0">
                                <div
                                  className="truncate font-mono text-xs text-ink-primary"
                                  title={entry.key}
                                >
                                  {entry.key}
                                </div>
                                <div className="truncate text-[11px] text-ink-muted">
                                  {agentConfigScopeLabel(entry)}
                                  {entry.description ? ` · ${entry.description}` : ""}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell mono>
                              <span
                                className="block truncate"
                                title={entry.rating === "secret" ? undefined : entry.value}
                              >
                                {entry.rating === "secret"
                                  ? CONFIG_AGENT_MASKED
                                  : entry.value || "—"}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge tone={agentConfigRatingTone(entry.rating)}>
                                {entry.rating || "internal"}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="min-w-0 text-[11px] text-ink-muted">
                                {access.allow && <div className="truncate">{access.allow}</div>}
                                {access.deny && <div className="truncate">{access.deny}</div>}
                                {access.allEligible && CONFIG_AGENT_ALL_ELIGIBLE}
                              </div>
                            </TableCell>
                            <TableCell align="right">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onRemove(entry)}
                                disabled={busy}
                                title="Delete agent config"
                                aria-label={`Delete agent config ${entry.key}`}
                              >
                                <Trash2 className="size-3.5 text-status-bad" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
