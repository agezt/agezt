// Config Center: every setting of AGEZT.
//
// There are more than two hundred settings, so the page never lists them all: it opens on
// what people look for most, the groups stand on the left, and a search looks in all of them.
import * as React from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { ConfigInventory } from "@/components/ConfigInventory";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { ErrorState, LoadingState, Page, Section as PageSection } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/v2/select";
import { AgentRuntimeKeyDialog, QuickConfigDialog } from "./configcenter-dialogs";
import { FieldRow, type ConfigToastFn } from "./configcenter-field";
import {
  CATEGORY_ORDER,
  agentConfigDeleteAsk,
  agentConfigRating,
  agentConfigReaders,
  buildQuickConfigActions,
  configFilterSections,
  configGroupSections,
  configNoMatch,
  configWindow,
  isRegistered,
  reloadBoundariesFromSections,
  reloadBoundariesSentence,
  type AgentConfigEntry,
  type QuickConfigAction,
  type ReloadBoundary,
  type Section,
  type ValueEntry,
} from "@/lib/configcenter";
import { TunnelState } from "./tunnel-state";

const LIST = "divide-y divide-line-subtle border-y border-line-subtle";
/** How many settings a search draws at once. */
const WINDOW = 40;
/** A group with more sections than this opens on demand in the list on the left. */
const LONG_GROUP = 14;

/** The parts that are not a section of settings. */
const COMMON = "·common";
const AGENTS = "·agents";
const EFFECTIVE = "·effective";
const EXTRA: { id: string; name: string }[] = [
  { id: AGENTS, name: "Values for agents" },
  { id: EFFECTIVE, name: "What AGEZT runs with" },
];

export function ConfigCenterV2() {
  const { toast } = useUI();
  const [sections, setSections] = React.useState<Section[] | null>(null);
  const [boundaries, setBoundaries] = React.useState<ReloadBoundary[]>([]);
  const [values, setValues] = React.useState<Record<string, ValueEntry>>({});
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [limit, setLimit] = React.useState(WINDOW);
  const [part, setPart] = React.useState(COMMON);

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
      const next: Section[] = (sch.sections ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        help: s.help,
        source: s.source,
        fields: s.fields ?? [],
      }));
      const given = (sch.reload_boundaries ?? []).map((b) => ({ apply: b.apply, envs: b.envs ?? [] }));
      setSections(next);
      setBoundaries(given.length ? given : reloadBoundariesFromSections(next));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [loadValues]);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const groups = React.useMemo(() => configGroupSections(sections || []), [sections]);
  const found = React.useMemo(() => configFilterSections(sections || [], query), [sections, query]);
  const searching = query.trim() !== "";
  const { shown, hidden } = configWindow(found, limit);
  const section = sections?.find((s) => s.id === part);
  const total = React.useMemo(() => (sections || []).reduce((n, s) => n + s.fields.length, 0), [sections]);
  const list = (s: Section) => <Settings key={s.id} section={s} values={values} onSaved={loadValues} toast={toast} />;

  return (
    <Page
      title="Config Center"
      description="Every setting of AGEZT."
      className="gap-block"
      actions={
        <Button variant="ghost" size="icon" onClick={() => void reload()} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {err ? (
        <ErrorState title="The settings could not be read" message={err} onRetry={() => void reload()} />
      ) : !sections ? (
        <LoadingState label="Config Center" />
      ) : (
        <>
          <SearchInput
            label="Search settings"
            placeholder={`Search ${total} settings`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(WINDOW);
            }}
          />
          {searching ? (
            found.length === 0 ? (
              <p className="text-sm text-ink-muted">{configNoMatch(query)}</p>
            ) : (
              <div className="flex flex-col gap-section pt-block">
                {shown.map(list)}
                {hidden > 0 && (
                  <Button className="w-fit" onClick={() => setLimit(limit + WINDOW)}>
                    Show more of the {hidden} others
                  </Button>
                )}
              </div>
            )
          ) : (
            <div className="grid gap-section pt-block lg:grid-cols-[13rem_minmax(0,1fr)]">
              <Chooser groups={groups} part={part} onChoose={setPart} />
              <div className="min-w-0">
                {section ? (
                  list(section)
                ) : part === AGENTS ? (
                  <AgentValues toast={toast} />
                ) : part === EFFECTIVE ? (
                  <PageSection title="What AGEZT runs with">
                    <ConfigInventory />
                  </PageSection>
                ) : (
                  <Common sections={sections} boundaries={boundaries} values={values} onSaved={loadValues} toast={toast} />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </Page>
  );
}

/** What to look at: a list beside the settings, and one field on a small screen. */
function Chooser({
  groups,
  part,
  onChoose,
}: {
  groups: Record<string, Section[]>;
  part: string;
  onChoose: (part: string) => void;
}) {
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const shown = CATEGORY_ORDER.filter((c) => groups[c]?.length);
  const item = (id: string, name: string) => (
    <li key={id}>
      <button
        type="button"
        onClick={() => onChoose(id)}
        aria-current={part === id ? "true" : undefined}
        className={cn(
          "w-full truncate rounded-control px-row-gap py-1.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring",
          part === id ? "bg-surface-inset font-medium text-ink-primary" : "text-ink-secondary hover:bg-surface-sunken hover:text-ink-primary",
        )}
      >
        {name}
      </button>
    </li>
  );
  const heading = "px-row-gap text-sm font-semibold text-ink-primary";
  return (
    <>
      <nav aria-label="Groups of settings" className="hidden flex-col gap-block self-start lg:flex">
        <ul>{item(COMMON, "Common")}</ul>
        {shown.map((c) => {
          const long = groups[c].length > LONG_GROUP;
          const isOpen = open[c] ?? (!long || groups[c].some((s) => s.id === part));
          return (
            <div key={c}>
              {long ? (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen((o) => ({ ...o, [c]: !isOpen }))}
                  className={cn(heading, "flex w-full items-center gap-1 rounded-control py-1 text-left outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring")}
                >
                  <span className="flex-1">{c}</span>
                  <ChevronRight className={cn("size-4 text-ink-muted transition-transform motion-reduce:transition-none", isOpen && "rotate-90")} aria-hidden />
                </button>
              ) : (
                <h2 className={cn(heading, "py-1")}>{c}</h2>
              )}
              {isOpen && <ul>{groups[c].map((s) => item(s.id, s.name))}</ul>}
            </div>
          );
        })}
        <div>
          <h2 className={cn(heading, "py-1")}>More</h2>
          <ul>{EXTRA.map((e) => item(e.id, e.name))}</ul>
        </div>
      </nav>
      <div className="lg:hidden">
        <Select value={part} onValueChange={onChoose}>
          <SelectTrigger aria-label="Group of settings" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={COMMON}>Common</SelectItem>
            {shown.map((c) => (
              <SelectGroup key={c}>
                <SelectLabel>{c}</SelectLabel>
                {groups[c].map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
            <SelectGroup>
              <SelectLabel>More</SelectLabel>
              {EXTRA.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
    </>
  );
}

interface ValuesProps {
  values: Record<string, ValueEntry>;
  onSaved: () => Promise<void>;
  toast: ConfigToastFn;
}

function Settings({ section, ...props }: ValuesProps & { section: Section }) {
  return (
    <section aria-label={section.name} className="flex flex-col gap-inline">
      <div>
        <h2 className="text-lg font-semibold text-ink-primary">{section.name}</h2>
        {section.help && <p className="max-w-prose text-sm text-ink-muted">{section.help}</p>}
        {isRegistered(section) && <p className="text-sm text-ink-muted">Added by {section.source}</p>}
      </div>
      {section.id === "tunnel" && <TunnelState toast={props.toast} />}
      <ul aria-label={`Settings of ${section.name}`} className={LIST}>
        {section.fields.map((f) => (
          <FieldRow key={f.env} field={f} entry={props.values[f.env]} onSaved={props.onSaved} toast={props.toast} />
        ))}
      </ul>
    </section>
  );
}

/** What people look for most. Each opens a form with the settings that belong together, even
 *  when they stand in different groups. */
function Common({ sections, boundaries, ...props }: ValuesProps & { sections: Section[]; boundaries: ReloadBoundary[] }) {
  const [active, setActive] = React.useState<QuickConfigAction | null>(null);
  const actions = React.useMemo(() => buildQuickConfigActions(sections), [sections]);
  const live = boundaries.filter((b) => b.apply === "live").flatMap((b) => b.envs);
  return (
    <section aria-label="Common" className="flex flex-col gap-section">
      {actions.length > 0 && (
        <ul aria-label="Common settings" className={LIST}>
          {actions.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => setActive(a)}
                className="flex w-full items-center gap-inline rounded-control py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-ink-primary">{a.title}</span>
                  <span className="block text-sm text-ink-muted">{a.about}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Disclosure summary="When a change takes effect">
        <div className="flex max-w-prose flex-col gap-field-gap px-field-gap pt-field-gap text-sm text-ink-secondary">
          <p>{reloadBoundariesSentence(boundaries)} The form of each setting says which it is.</p>
          {live.length > 0 && (
            <p>
              At once: <span className="break-words font-mono text-xs text-ink-muted">{live.join(", ")}</span>
            </p>
          )}
        </div>
      </Disclosure>
      {active && <QuickConfigDialog key={active.id} action={active} {...props} onClose={() => setActive(null)} />}
    </section>
  );
}

/** Values the agents can look up while they work, and which of them may. */
function AgentValues({ toast }: { toast: ConfigToastFn }) {
  const { confirm } = useUI();
  const [entries, setEntries] = React.useState<AgentConfigEntry[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [adding, setAdding] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await getJSON("/api/configcenter/list");
      setEntries(res.entries || []);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function remove(entry: AgentConfigEntry) {
    if (!(await confirm(agentConfigDeleteAsk(entry)))) return;
    setBusy(true);
    try {
      await postJSON("/api/configcenter/delete", { key: entry.key });
      await load();
      toast(`${entry.key} removed`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageSection
      title="Values for agents"
      aside={
        <Button onClick={() => setAdding(true)} disabled={busy}>
          Add a value
        </Button>
      }
    >
      <p className="-mt-field-gap max-w-prose text-sm text-ink-muted">
        What your agents can look up while they work, such as an address or a customer number.
      </p>
      {err ? (
        <ErrorState title="The values could not be read" message={err} onRetry={() => void load()} />
      ) : !entries ? (
        <LoadingState label="Values" />
      ) : entries.length === 0 ? (
        <p className="text-sm text-ink-muted">There are none yet.</p>
      ) : (
        <ul aria-label="Values for agents" className={LIST}>
          {entries.map((entry) => {
            const secret = entry.rating === "secret";
            const rating = agentConfigRating(entry.rating);
            return (
              <li key={entry.key} aria-label={entry.key} className="flex items-start gap-inline py-inline">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-field-gap">
                    <span className="break-all text-sm font-medium text-ink-primary">{entry.key}</span>
                    {(secret || entry.rating === "restricted") && (
                      <Badge tone="neutral" title={rating.meaning}>
                        {rating.label}
                      </Badge>
                    )}
                  </div>
                  {entry.description && <p className="max-w-prose text-sm text-ink-muted">{entry.description}</p>}
                  <p className="break-all text-sm text-ink-secondary">{secret ? "Stored, not shown" : entry.value || "Empty"}</p>
                  <p className="text-xs text-ink-muted">{secret ? rating.meaning : agentConfigReaders(entry)}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => void remove(entry)} disabled={busy} aria-label={`Remove ${entry.key}`}>
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {adding && <AgentRuntimeKeyDialog open onOpenChange={setAdding} onSaved={load} toast={toast} />}
    </PageSection>
  );
}
