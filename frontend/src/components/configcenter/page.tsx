// page.tsx — configcenter page + helpers + sub-components (extracted from ConfigCenter.tsx). Day 23 god file split.
//
// Still ~1045 satır because the sub-components stay inline (the
// page uses them; future slices can peel off nodes/panels/flow once the
// cross-import graph is mapped out).

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  SlidersHorizontal,
  RefreshCw,
  Save,
  Trash2,
  Zap,
  RotateCw,
  Search,
  Shield,
  ArrowRight,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Page } from "@/components/ui/page";
import { Disclosure } from "@/components/ui/disclosure";
import { ConfigInventory } from "@/components/ConfigInventory";
import { EmptyState } from "@/components/ui/empty";
import { ErrorText } from "@/components/JsonView";
import { SkeletonList } from "@/components/ui/skeleton";
import { useUI } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { SectionPanel } from "@/components/ui/section-panel";
import { FieldRow } from "@/components/v2/admin/configcenter-field";
import {
  AgentRuntimeKeyDialog,
  QuickConfigDialog,
} from "@/components/v2/admin/configcenter-dialogs";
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
  type Field,
  type QuickConfigAction,
  type ReloadBoundary,
  type Section,
  type ValueEntry,
} from "@/lib/configcenter";
// The Config Center is the editable companion to the read-only Config view:
// schema-driven forms (one section per channel/area) backed by the daemon's
// config store + vault. The schema is dynamic — built-in sections plus any a
// skill/plugin has registered (M695) — so this view groups sections into Core /
// Channels / Skills & Plugins, offers a sticky section nav and a search filter,
// and badges registered sections by their provenance. Secrets stay write-only
// (presence only, never the value); externally-pinned fields are read-only because
// the real process environment wins. Each save reports live (provider/model) vs restart.

export type { Section };

function ReloadBoundarySummary({ boundaries, setCount }: { boundaries: ReloadBoundary[]; setCount: number }) {
  const summary = summarizeReloadBoundaries(boundaries);
  if (summary.live + summary.restart === 0) return null;
  const live = boundaries.find((b) => b.apply === "live")?.envs || [];
  const restart = boundaries.find((b) => b.apply === "restart")?.envs || [];
  return (
    <section className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
      <div className="mr-1 flex items-center gap-2 font-medium text-foreground">
        <RefreshCw className="size-3.5 text-accent" />
        <span>{CONFIG_BOUNDARIES_TITLE}</span>
      </div>
      <Badge variant="accent" title={envPreview(live)}>
        <Zap className="size-2.5" /> {summary.live} live
      </Badge>
      <Badge variant="default" title={envPreview(restart)}>
        <RotateCw className="size-2.5" /> {summary.restart} restart
      </Badge>
      {setCount > 0 && <span className="text-muted">{setCount} configured</span>}
    </section>
  );
}

export function ConfigCenter() {
  const { toast } = useUI();
  const [sections, setSections] = useState<Section[] | null>(null);
  const [reloadBoundaries, setReloadBoundaries] = useState<ReloadBoundary[]>([]);
  const [values, setValues] = useState<Record<string, ValueEntry>>({});
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");

  const loadValues = useCallback(async () => {
    const v = await getJSON("/api/config/values");
    const map: Record<string, ValueEntry> = {};
    for (const f of v.fields || []) map[f.env] = f;
    setValues(map);
  }, []);

  const reload = useCallback(async () => {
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

  useEffect(() => {
    reload();
  }, [reload]);

  const setCount = useMemo(() => configSetCount(values), [values]);
  const boundarySummary = useMemo(
    () => (reloadBoundaries.length ? reloadBoundaries : sections ? reloadBoundariesFromSections(sections) : []),
    [reloadBoundaries, sections],
  );

  // Filter fields by the search query (env or label substring); drop emptied sections.
  const filtered = useMemo(() => (sections ? configFilterSections(sections, query) : []), [sections, query]);

  // Group the (filtered) sections into ordered categories.
  const grouped = useMemo(() => configGroupSections(filtered), [filtered]);

  const quickActions = useMemo(() => buildQuickConfigActions(sections || [], values), [sections, values]);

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
      className="gap-4"
      actions={
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={CONFIG_SEARCH_PLACEHOLDER}
              className="h-8 w-44 pl-7 sm:w-56"
              aria-label={CONFIG_SEARCH_LABEL}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={reload} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> Refresh
          </Button>
        </>
      }
    >

      {sections && <ReloadBoundarySummary boundaries={boundarySummary} setCount={setCount} />}

      {sections && <QuickConfigDeck actions={quickActions} values={values} onSaved={loadValues} toast={toast} />}

      <AgentRuntimeConfigPanel toast={toast} />

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !sections ? (
        <SkeletonList count={4} lines={2} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} title={CONFIG_EMPTY_TITLE} hint={configEmptyHint(query)} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[12rem_1fr]">
          {/* Sticky section nav (desktop only). */}
          <nav className="hidden self-start lg:sticky lg:top-2 lg:block">
            <div className="space-y-3">
              {CATEGORY_ORDER.filter((c) => grouped[c]?.length).map((cat) => (
                <div key={cat}>
                  <div className="mb-1 px-2 text-xs font-semibold uppercase text-muted">{cat}</div>
                  <div className="space-y-0.5">
                    {grouped[cat].map((sec) => {
                      const Icon = iconFor(sec);
                      return (
                        <button
                          key={sec.id}
                          onClick={() => jumpTo(sec.id)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-foreground/80 transition-colors hover:bg-card hover:text-foreground"
                        >
                          <Icon className="size-3.5 shrink-0 text-muted" />
                          <span className="truncate">{sec.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </nav>

          {/* Sections, grouped by category. */}
          <div className="min-w-0 space-y-5">
            {CATEGORY_ORDER.filter((c) => grouped[c]?.length).map((cat) => (
              <section key={cat} className="space-y-3">
                <h3 className="text-[11px] font-semibold uppercase text-muted">{cat}</h3>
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

      {/* Effective configuration — the read-only inventory that used to be its
          own "Config" nav item. Folded, per the declutter law: the editors above
          are what you came for; this answers "did my env actually land?". */}
      <Disclosure summary={CONFIG_EFFECTIVE_SUMMARY}>
        <ConfigInventory />
      </Disclosure>
    </Page>
  );
}

function QuickConfigDeck({
  actions,
  values,
  onSaved,
  toast,
}: {
  actions: QuickConfigAction[];
  values: Record<string, ValueEntry>;
  onSaved: () => Promise<void>;
  toast: (text: string, kind?: "success" | "error" | "info") => void;
}) {
  const [active, setActive] = useState<QuickConfigAction | null>(null);
  if (!actions.length) return null;
  return (
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <button
            key={action.id}
            onClick={() => setActive(action)}
            className={cn(
              "group flex min-h-28 flex-col rounded-lg border border-border bg-card p-3 text-left shadow-e1 transition-all hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg",
              action.tone === "good" && "border-good/30",
              action.tone === "warn" && "border-warn/30",
            )}
          >
            <span className="flex items-start gap-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent ring-1 ring-inset ring-accent/25">
                <Icon className="size-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">{action.title}</span>
                <span className="mt-0.5 block text-xs text-muted">{action.detail}</span>
              </span>
              <Badge variant={action.tone === "good" ? "good" : action.tone === "warn" ? "warn" : "accent"}>
                {action.configured}/{action.total}
              </Badge>
            </span>
            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-medium text-accent opacity-80 transition-opacity group-hover:opacity-100">
              Configure <ArrowRight className="size-3" />
            </span>
          </button>
        );
      })}
      {active && (
        <QuickConfigDialog
          key={active.id}
          action={active}
          values={values}
          onSaved={onSaved}
          toast={toast}
          onClose={() => setActive(null)}
        />
      )}
    </section>
  );
}

function AgentRuntimeConfigPanel({ toast }: { toast: (text: string, kind?: "success" | "error" | "info") => void }) {
  const ui = useUI();
  const [entries, setEntries] = useState<AgentConfigEntry[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const summary = useMemo(() => summarizeAgentConfigEntries(entries || []), [entries]);

  const load = useCallback(async () => {
    const res = await getJSON("/api/configcenter/list");
    setEntries(res.entries || []);
  }, []);

  useEffect(() => {
    load().catch((e) => {
      toast(configAgentLoadFailed((e as Error).message), "error");
      setEntries([]);
    });
  }, [load, toast]);

  async function remove(entry: AgentConfigEntry) {
    if (!(await ui.confirm(agentConfigDeleteAsk(entry)))) return;
    setBusy(true);
    try {
      await postJSON("/api/configcenter/delete", { key: entry.key });
      await load();
      toast(CONFIG_AGENT_DELETED_TOAST, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card p-3">
      {/* Power-user panel: a calm one-line summary leads; the badge breakdown,
          actions, and per-key table fold underneath (humane progressive disclosure). */}
      <Disclosure
        summary={
          <span className="flex min-w-0 items-center gap-2">
            <Shield className="size-4 shrink-0 text-accent" />
            <h3 className="text-xs font-semibold text-foreground">{CONFIG_AGENT_PANEL_TITLE}</h3>
            <span className="ml-auto truncate text-[11px] font-normal text-muted">
              {agentConfigRuntimeSummary(entries !== null, summary)}
            </span>
          </span>
        }
      >
      <div className="flex flex-wrap items-center gap-3 pt-1">
        {entries && (
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="default">{summary.total} total</Badge>
            <Badge variant="accent">{summary.identityBound} identity-bound</Badge>
            <Badge variant="default">{summary.shared} shared</Badge>
            <Badge variant="warn">{summary.restricted} restricted</Badge>
            <Badge variant="bad">{summary.secret} secret</Badge>
          </div>
        )}
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => load()} disabled={busy}>
            <RefreshCw className={cn("size-3.5", busy && "animate-spin")} /> Refresh
          </Button>
          <Button size="sm" onClick={() => setOpen(true)} disabled={busy}>
            <Save className="size-3.5" /> {CONFIG_AGENT_ADD_LABEL}
          </Button>
        </span>
      </div>

      <div className="mt-3 overflow-hidden rounded-lg border border-border">
        {!entries ? (
          <div className="p-3 text-xs text-muted">{CONFIG_AGENT_LOADING}</div>
        ) : entries.length === 0 ? (
          <div className="p-3 text-xs text-muted">{CONFIG_AGENT_EMPTY}</div>
        ) : (
          <div className="divide-y divide-border">
            {entries.map((entry) => {
              const access = agentConfigAccessLines(entry);
              return (
                <div key={entry.key} className="grid gap-2 p-2 text-xs md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_7rem_minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-foreground" title={entry.key}>{entry.key}</div>
                    <div className="truncate text-[11px] text-muted">
                      {agentConfigScopeLabel(entry)}
                      {entry.description ? ` · ${entry.description}` : ""}
                    </div>
                  </div>
                  <div className="truncate font-mono text-muted" title={entry.rating === "secret" ? undefined : entry.value}>
                    {entry.rating === "secret" ? CONFIG_AGENT_MASKED : entry.value || "—"}
                  </div>
                  <Badge variant={agentConfigRatingTone(entry.rating)}>{entry.rating || "internal"}</Badge>
                  <div className="min-w-0 text-[11px] text-muted">
                    {access.allow && <div className="truncate">{access.allow}</div>}
                    {access.deny && <div className="truncate">{access.deny}</div>}
                    {access.allEligible && CONFIG_AGENT_ALL_ELIGIBLE}
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => remove(entry)} disabled={busy} title="Delete agent config">
                    <Trash2 className="size-3.5 text-bad" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </Disclosure>
      {open && (
        <AgentRuntimeKeyDialog
          open={open}
          onOpenChange={setOpen}
          onSaved={load}
          toast={toast}
        />
      )}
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
  toast: (text: string, kind?: "success" | "error" | "info") => void;
}) {
  const Icon = iconFor(section);
  const registered = isRegistered(section);
  const setCount = configSectionSetCount(section, values);
  return (
    <div id={sectionDomID(section.id)} className="scroll-mt-2">
      <SectionPanel
        ariaLabel={`Config section: ${section.name}`}
        icon={Icon}
        tone="accent"
        title={section.name}
        status={
          <>
            {setCount}/{section.fields.length} set
            {registered && <span className="ml-2">Registered by {section.source}</span>}
          </>
        }
      >
        {section.help && <p className="text-[11px] text-muted mb-2">{section.help}</p>}
        <div className="space-y-3">
          {section.fields.map((f) => (
            <FieldRow key={f.env} field={f} entry={values[f.env]} onSaved={onSaved} toast={toast} />
          ))}
        </div>
      </SectionPanel>
    </div>
  );
}


