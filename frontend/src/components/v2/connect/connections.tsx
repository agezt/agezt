// V2 Connections — Connect › Integrations › Connections (V2-3g-4), the last
// surface of the Connect section.
//
// WHY THIS EXISTS
//
// Connections is the "what's actually wired up" cockpit: the Status tab prints
// four cards (AI providers, channels, MCP servers, peer nodes) with the live
// count, the capped item list and the action that opens the matching surface,
// and the Provider Keys tab attaches a catalog key to a provider, connects a
// keyless local runtime in one click, and registers a custom OpenAI- or
// Anthropic-compatible provider. The legacy page answered with glass cards, a
// hand-rolled `role="tablist"`, native `<select>`s and every rule inline — and
// swallowed each of the four Status reads with `.catch(() => ({}))`, so a dead
// daemon rendered four empty cards instead of an error.
//
// This is the same contract on the V2 layer:
//
//   - the two tabs are the shared Radix `ViewTabs` (real roving focus, real
//     paired panels);
//   - every section, item, count, label, toast, payload and validation verdict
//     comes from `lib/connections.ts` — the legacy page reads the same copy;
//   - the four Status reads are one `Promise.all` with NO swallowed error:
//     a failed read is the shared `ErrorState` with a retry;
//   - the keyed row picks its env var and default model with the shared
//     `Combobox` (a real listbox), and the default-brain choice is the shared
//     Radix `Checkbox`;
//   - the custom provider's compatibility pair is two `aria-pressed` buttons,
//     and its card reuses the same payload builders the legacy page posts.
import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  KeyRound,
  Network,
  Plug,
  Radio,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON, postJSON } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Checkbox, Label } from "@/components/ui/v2/controls";
import { Combobox } from "@/components/ui/v2/combobox";
import { Field } from "@/components/ui/v2/field";
import { ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { ViewTabPanel, ViewTabs } from "@/components/ui/v2/tabs";
import {
  CONNECTIONS_API_KEY_PLACEHOLDER,
  CONNECTIONS_CUSTOM_COMPAT_LABEL,
  CONNECTIONS_CUSTOM_CONNECT_ARIA,
  CONNECTIONS_CUSTOM_DEFAULT_BRAIN_ARIA,
  CONNECTIONS_CUSTOM_ENV_LABEL,
  CONNECTIONS_CUSTOM_FAMILY_ANTHROPIC,
  CONNECTIONS_CUSTOM_FAMILY_OPENAI,
  CONNECTIONS_CUSTOM_KEY_LABEL,
  CONNECTIONS_CUSTOM_MODEL_LABEL,
  CONNECTIONS_CUSTOM_NAME_LABEL,
  CONNECTIONS_CUSTOM_SUBTITLE,
  CONNECTIONS_CUSTOM_TITLE,
  CONNECTIONS_CUSTOM_URL_LABEL,
  CONNECTIONS_DEFAULT_BRAIN_LABEL,
  CONNECTIONS_DEFAULT_MODEL_LABEL,
  CONNECTIONS_DESCRIPTION,
  CONNECTIONS_ENV_LABEL,
  CONNECTIONS_FILTER_LABEL,
  CONNECTIONS_FILTER_PLACEHOLDER,
  CONNECTIONS_KEYED_BADGE,
  CONNECTIONS_KEYS_PREAMBLE,
  CONNECTIONS_KEY_LABEL,
  CONNECTIONS_KEYLESS_CONNECT,
  CONNECTIONS_MODEL_COUNT_SUFFIX,
  CONNECTIONS_MODEL_PLACEHOLDER,
  CONNECTIONS_REFRESH_LABEL,
  CONNECTIONS_SECTION_CUSTOM,
  CONNECTIONS_SECTION_KEYED,
  CONNECTIONS_SECTION_KEYLESS,
  CONNECTIONS_TABS_LABEL,
  CONNECTIONS_TAB_KEYS,
  CONNECTIONS_TAB_STATUS,
  CONNECTIONS_TITLE,
  connectionAttachPayload,
  connectionAttachProblem,
  connectionConnectedToast,
  connectionCustomConnectPayload,
  connectionCustomEnv,
  connectionCustomId,
  connectionCustomKeyPayload,
  connectionCustomProblem,
  connectionCustomSeed,
  connectionDefaultForm,
  connectionDefaultModelBody,
  connectionDefaultProviderBody,
  connectionEnvLabel,
  connectionErrorToast,
  connectionFilter,
  connectionHasMore,
  connectionKeyButtonLabel,
  connectionKeyButtonTitle,
  connectionKeyedProviders,
  connectionKeyedToast,
  connectionKeylessLabel,
  connectionKeylessPayload,
  connectionKeylessProviders,
  connectionMoreLabel,
  connectionRuntimeLine,
  connectionSections,
  connectionVisibleItems,
  type ConnectionChannel,
  type ConnectionCustomState,
  type ConnectionKeyFormState,
  type ConnectionMcp,
  type ConnectionNode,
  type ConnectionProvider,
  type ConnectionSection,
} from "@/lib/connections";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

type Tab = "status" | "keys";

const TAB_ITEMS = [
  { id: "status", label: CONNECTIONS_TAB_STATUS, icon: Network },
  { id: "keys", label: CONNECTIONS_TAB_KEYS, icon: KeyRound },
];

export function ConnectionsV2() {
  const [tab, setTab] = React.useState<Tab>("status");
  return (
    <Page
      icon={Network}
      title="Connections"
      description={CONNECTIONS_DESCRIPTION}
      width="wide"
    >
      <ViewTabs
        value={tab}
        items={TAB_ITEMS}
        onValueChange={(id) => setTab(id as Tab)}
        label={CONNECTIONS_TABS_LABEL}
      >
        <ViewTabPanel value="status">
          <StatusTab onSwitchToKeys={() => setTab("keys")} />
        </ViewTabPanel>
        <ViewTabPanel value="keys">
          <ProviderKeysTab />
        </ViewTabPanel>
      </ViewTabs>
    </Page>
  );
}

// ---------- Status tab ----------

const SECTION_ICON: Record<
  ConnectionSection["id"],
  React.ComponentType<{ className?: string }>
> = {
  providers: Plug,
  channels: Radio,
  mcp: Boxes,
  nodes: Network,
};

function StatusTab({ onSwitchToKeys }: { onSwitchToKeys: () => void }) {
  const [providers, setProviders] = React.useState<ConnectionProvider[] | null>(null);
  const [channels, setChannels] = React.useState<ConnectionChannel[] | null>(null);
  const [servers, setServers] = React.useState<ConnectionMcp[] | null>(null);
  const [nodes, setNodes] = React.useState<ConnectionNode[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [cat, ch, mcp, nodeRes] = await Promise.all([
        getJSON("/api/catalog"),
        getJSON("/api/channels"),
        getJSON("/api/mcp"),
        getJSON("/api/nodes"),
      ]);
      setProviders(cat.providers || []);
      setChannels(ch.channels || []);
      setServers(mcp.servers || []);
      setNodes(nodeRes.nodes || []);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const sections = React.useMemo(
    () => connectionSections({ providers, channels, servers, nodes }),
    [providers, channels, servers, nodes],
  );

  function openTarget(target: ConnectionSection["target"]) {
    if (target === "keys") {
      onSwitchToKeys();
    } else if (target === "channels") {
      location.hash = "channels";
    } else if (target === "mcp") {
      location.hash = "mcp";
    } else {
      location.hash = "config";
    }
  }

  return (
    <>
      {err ? (
        <ErrorState message={err} onRetry={() => void load()} />
      ) : providers === null ? (
        <LoadingState label={CONNECTIONS_TITLE} />
      ) : (
        <>
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
            >
              <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />{" "}
              {CONNECTIONS_REFRESH_LABEL}
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-block lg:grid-cols-2 xl:grid-cols-4">
            {sections.map((s) => (
              <StatusCard key={s.id} section={s} onAction={() => openTarget(s.target)} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function StatusCard({
  section: s,
  onAction,
}: {
  section: ConnectionSection;
  onAction: () => void;
}) {
  const Icon = SECTION_ICON[s.id];
  return (
    <section
      aria-label={s.title}
      className="flex flex-col gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-section"
    >
      <div className="flex items-center gap-field-gap">
        <Icon className="size-4 text-accent" />
        <span className="text-sm font-semibold text-ink-primary">{s.title}</span>
        <span className="ml-auto text-xs text-ink-muted">
          <span className="font-semibold text-ink-primary">{s.connected}</span>{" "}
          {s.connectedLabel}
          {s.total > 0 && <span className="text-ink-muted"> / {s.total}</span>}
        </span>
      </div>
      <div className="flex min-h-16 flex-col gap-1">
        {s.items.length === 0 ? (
          <p className="text-xs text-ink-muted">{s.emptyHint}</p>
        ) : (
          connectionVisibleItems(s.items).map((it) => (
            <div key={it.key + it.label} className="flex items-center gap-field-gap text-xs">
              {it.tone === "good" ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-status-good" />
              ) : (
                <AlertTriangle className="size-3.5 shrink-0 text-status-warn" />
              )}
              <span className="truncate text-ink-primary">{it.label}</span>
            </div>
          ))
        )}
        {connectionHasMore(s.items) && (
          <span className="text-xs text-ink-muted">{connectionMoreLabel(s.items)}</span>
        )}
      </div>
      <Button variant="ghost" size="sm" onClick={onAction} className="mt-auto justify-start">
        {s.actionLabel} <ArrowRight className="size-3.5" />
      </Button>
    </section>
  );
}

// ---------- Provider Keys tab ----------

function ProviderKeysTab() {
  const ui = useUI();
  const [providers, setProviders] = React.useState<ConnectionProvider[] | null>(null);
  const [err, setErr] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [filter, setFilter] = React.useState("");
  const [forms, setForms] = React.useState<Record<string, ConnectionKeyFormState>>({});

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const r = await getJSON("/api/catalog");
      setProviders(r.providers || []);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  function getForm(p: ConnectionProvider): ConnectionKeyFormState {
    return forms[p.id] || connectionDefaultForm(p);
  }

  function setForm(p: ConnectionProvider, patch: Partial<ConnectionKeyFormState>) {
    setForms((cur) => ({
      ...cur,
      [p.id]: { ...(cur[p.id] || connectionDefaultForm(p)), ...patch },
    }));
  }

  async function attachKey(p: ConnectionProvider) {
    const f = getForm(p);
    const problem = connectionAttachProblem(p, f);
    if (problem) {
      ui.toast(problem.message, problem.kind);
      return;
    }
    const name = p.name || p.id;
    setForm(p, { saving: true });
    try {
      await postJSON("/api/provider/keys/add", connectionAttachPayload(p, f.env, f.key));
      if (f.makeDefault && f.model) {
        await postJSON("/api/config/set", connectionDefaultProviderBody(p.id));
        await postJSON("/api/config/set", connectionDefaultModelBody(f.model));
        await postJSON("/api/provider/reload", {});
        ui.toast(connectionKeyedToast(name, true), "success");
      } else {
        ui.toast(connectionKeyedToast(name, false), "success");
      }
      setForm(p, { key: "" });
      await refresh();
    } catch (e) {
      ui.toast(connectionErrorToast(name, (e as Error).message), "error");
    } finally {
      setForm(p, { saving: false });
    }
  }

  async function connectKeyless(p: ConnectionProvider) {
    const name = p.name || p.id;
    setForm(p, { saving: true });
    try {
      await postJSON("/api/provider/connect", connectionKeylessPayload(p));
      ui.toast(connectionConnectedToast(name, false), "success");
      await refresh();
    } catch (e) {
      ui.toast(connectionErrorToast(name, (e as Error).message), "error");
    } finally {
      setForm(p, { saving: false });
    }
  }

  const visible = React.useMemo(() => connectionFilter(providers, filter), [providers, filter]);
  const keyless = connectionKeylessProviders(visible);
  const keyed = connectionKeyedProviders(visible);

  return (
    <>
      <p className="text-xs text-ink-muted">{CONNECTIONS_KEYS_PREAMBLE}</p>
      <div className="flex items-center gap-field-gap">
        <input
          aria-label={CONNECTIONS_FILTER_LABEL}
          placeholder={CONNECTIONS_FILTER_PLACEHOLDER}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className={cn(INPUT_CLASS, "h-8 max-w-xs text-xs")}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void refresh()}
          disabled={loading}
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />{" "}
          {CONNECTIONS_REFRESH_LABEL}
        </Button>
      </div>
      {err ? (
        <ErrorState message={err} onRetry={() => void refresh()} />
      ) : loading && !providers ? (
        <LoadingState label={CONNECTIONS_TAB_KEYS} />
      ) : (
        <div className="flex flex-col gap-block">
          {keyless.length > 0 && (
            <KeySection title={CONNECTIONS_SECTION_KEYLESS}>
              {keyless.map((p) => (
                <KeylessRow
                  key={p.id}
                  provider={p}
                  busy={getForm(p).saving}
                  onConnect={() => void connectKeyless(p)}
                />
              ))}
            </KeySection>
          )}
          {keyed.length > 0 && (
            <KeySection title={CONNECTIONS_SECTION_KEYED}>
              {keyed.map((p) => (
                <KeyedRow
                  key={p.id}
                  provider={p}
                  form={getForm(p)}
                  onChange={(patch) => setForm(p, patch)}
                  onSave={() => void attachKey(p)}
                />
              ))}
            </KeySection>
          )}
          <KeySection title={CONNECTIONS_SECTION_CUSTOM}>
            <CustomProviderCard onConnected={() => void refresh()} />
          </KeySection>
        </div>
      )}
    </>
  );
}

function KeySection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-row-gap">
      <h2 className="text-xs font-semibold uppercase tracking-normal text-ink-muted">{title}</h2>
      <div className="grid grid-cols-1 gap-row-gap">{children}</div>
    </section>
  );
}

function KeylessRow({
  provider,
  busy,
  onConnect,
}: {
  provider: ConnectionProvider;
  busy: boolean;
  onConnect: () => void;
}) {
  const name = provider.name || provider.id;
  return (
    <div className="flex items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-field-gap">
          <span className="text-sm font-semibold text-ink-primary">{name}</span>
          <span className="font-mono text-[11px] text-ink-muted">{provider.id}</span>
        </div>
        <div className="truncate text-xs text-ink-muted">
          {provider.api ? (
            <span className="font-mono">{connectionRuntimeLine(provider)}</span>
          ) : (
            connectionRuntimeLine(provider)
          )}
        </div>
      </div>
      <Button
        variant={provider.credentialed ? "ghost" : "primary"}
        size="sm"
        disabled={busy}
        onClick={onConnect}
      >
        {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}
        {connectionKeylessLabel(provider.credentialed)}
      </Button>
    </div>
  );
}

function KeyedRow({
  provider,
  form,
  onChange,
  onSave,
}: {
  provider: ConnectionProvider;
  form: ConnectionKeyFormState;
  onChange: (patch: Partial<ConnectionKeyFormState>) => void;
  onSave: () => void;
}) {
  const [envOpen, setEnvOpen] = React.useState(false);
  const [modelOpen, setModelOpen] = React.useState(false);
  const name = provider.name || provider.id;
  const isKeyed = provider.credentialed;
  const envs = provider.env || [];
  const models = provider.models || [];

  return (
    <div className="flex flex-col gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
      <div className="flex flex-wrap items-center gap-field-gap">
        <span className="text-sm font-semibold text-ink-primary">{name}</span>
        <span className="font-mono text-[11px] text-ink-muted">{provider.id}</span>
        {isKeyed && (
          <Badge tone="good">
            <Check className="size-3" /> {CONNECTIONS_KEYED_BADGE}
          </Badge>
        )}
        <Badge>{provider.family || "openai-compatible"}</Badge>
        {provider.model_count !== undefined && (
          <span className="text-[11px] text-ink-muted">
            {provider.model_count}
            {CONNECTIONS_MODEL_COUNT_SUFFIX}
          </span>
        )}
      </div>

      <div className="grid gap-row-gap">
        {envs.length > 1 && (
          <Field id={`env-${provider.id}`} label={CONNECTIONS_ENV_LABEL}>
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${name} env`}
              onClick={() => setEnvOpen(true)}
            >
              <span className="font-mono text-[11px]">{connectionEnvLabel(form.env)}</span>
            </Button>
          </Field>
        )}
        {envs.length > 1 && (
          <Combobox
            open={envOpen}
            onOpenChange={setEnvOpen}
            title={`${name} env`}
            options={envs.map((e) => ({ id: e, label: e }))}
            value={form.env}
            onChange={(id) => onChange({ env: id })}
          />
        )}
        <div className="flex items-end gap-field-gap">
          {envs.length <= 1 && (
            <span className="pb-2 font-mono text-[11px] text-ink-muted">
              {connectionEnvLabel(form.env)}
            </span>
          )}
          <Field id={`key-${provider.id}`} label={CONNECTIONS_KEY_LABEL} className="flex-1">
            <input
              type="password"
              value={form.key}
              onChange={(e) => onChange({ key: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onSave();
                }
              }}
              placeholder={CONNECTIONS_API_KEY_PLACEHOLDER}
              aria-label={`${name} key`}
              autoComplete="off"
              className={INPUT_CLASS}
            />
          </Field>
        </div>
      </div>

      <div className="grid gap-row-gap sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
        <Field id={`model-${provider.id}`} label={CONNECTIONS_DEFAULT_MODEL_LABEL}>
          {models.length > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${name} default model`}
              onClick={() => setModelOpen(true)}
            >
              <span className="font-mono text-[11px]">{form.model}</span>
            </Button>
          ) : (
            <input
              value={form.model}
              onChange={(e) => onChange({ model: e.target.value })}
              placeholder={CONNECTIONS_MODEL_PLACEHOLDER}
              aria-label={`${name} default model`}
              className={cn(INPUT_CLASS, "font-mono text-xs")}
            />
          )}
        </Field>
        {models.length > 0 && (
          <Combobox
            open={modelOpen}
            onOpenChange={setModelOpen}
            title={`${name} default model`}
            options={models.map((m) => ({ id: m.id, label: m.id }))}
            value={form.model}
            onChange={(id) =>
              onChange({ model: id, makeDefault: id ? form.makeDefault : false })
            }
          />
        )}
        <span className="flex items-center gap-field-gap pb-1">
          <Checkbox
            id={`default-${provider.id}`}
            checked={form.makeDefault}
            disabled={!form.model}
            aria-label={`Set ${name} as default brain`}
            onCheckedChange={(checked) => onChange({ makeDefault: checked === true })}
          />
          <Label htmlFor={`default-${provider.id}`}>{CONNECTIONS_DEFAULT_BRAIN_LABEL}</Label>
        </span>
        <Button
          size="sm"
          disabled={form.saving}
          onClick={onSave}
          title={connectionKeyButtonTitle(name, isKeyed)}
        >
          {form.saving ? (
            <RefreshCw className="size-3.5 animate-spin" />
          ) : (
            <KeyRound className="size-3.5" />
          )}
          {connectionKeyButtonLabel(isKeyed)}
        </Button>
      </div>
    </div>
  );
}

function CustomProviderCard({ onConnected }: { onConnected: () => void }) {
  const ui = useUI();
  const [state, setState] = React.useState<ConnectionCustomState>(connectionCustomSeed);
  const [busy, setBusy] = React.useState(false);
  const set = (patch: Partial<ConnectionCustomState>) =>
    setState((cur) => ({ ...cur, ...patch }));
  const id = connectionCustomId(state.name);
  const effectiveEnv = connectionCustomEnv(id, state.env);

  async function connect() {
    const problem = connectionCustomProblem(state);
    if (problem) {
      ui.toast(problem, "error");
      return;
    }
    const name = state.name;
    setBusy(true);
    try {
      await postJSON("/api/provider/connect", connectionCustomConnectPayload(state));
      await postJSON("/api/provider/keys/add", connectionCustomKeyPayload(state));
      if (state.makeDefault) {
        await postJSON("/api/config/set", connectionDefaultProviderBody(id));
        await postJSON("/api/config/set", connectionDefaultModelBody(state.model.trim()));
        await postJSON("/api/provider/reload", {});
      }
      ui.toast(connectionConnectedToast(name, state.makeDefault), "success");
      setState(connectionCustomSeed());
      onConnected();
    } catch (e) {
      ui.toast(connectionErrorToast(name, (e as Error).message), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
      <div className="flex flex-wrap items-center gap-field-gap">
        <span className="text-sm font-semibold text-ink-primary">{CONNECTIONS_CUSTOM_TITLE}</span>
        <span className="text-[11px] text-ink-muted">{CONNECTIONS_CUSTOM_SUBTITLE}</span>
        <span className="ml-auto font-mono text-[11px] text-ink-muted">{id}</span>
      </div>
      <div className="grid gap-row-gap sm:grid-cols-2">
        <Field id="custom-name" label={CONNECTIONS_CUSTOM_NAME_LABEL}>
          <input
            value={state.name}
            onChange={(e) => set({ name: e.target.value })}
            placeholder="Name"
            aria-label={CONNECTIONS_CUSTOM_NAME_LABEL}
            className={cn(INPUT_CLASS, "text-xs")}
          />
        </Field>
        <Field id="custom-url" label={CONNECTIONS_CUSTOM_URL_LABEL}>
          <input
            value={state.api}
            onChange={(e) => set({ api: e.target.value })}
            placeholder="https://…"
            aria-label={CONNECTIONS_CUSTOM_URL_LABEL}
            className={cn(INPUT_CLASS, "font-mono text-xs")}
          />
        </Field>
        <Field id="custom-env" label={CONNECTIONS_CUSTOM_ENV_LABEL}>
          <input
            value={state.env}
            onChange={(e) => set({ env: e.target.value })}
            placeholder={effectiveEnv}
            aria-label={CONNECTIONS_CUSTOM_ENV_LABEL}
            className={cn(INPUT_CLASS, "font-mono text-xs")}
          />
        </Field>
        <Field id="custom-model" label={CONNECTIONS_CUSTOM_MODEL_LABEL}>
          <input
            value={state.model}
            onChange={(e) => set({ model: e.target.value })}
            placeholder={CONNECTIONS_MODEL_PLACEHOLDER}
            aria-label={CONNECTIONS_CUSTOM_MODEL_LABEL}
            className={cn(INPUT_CLASS, "font-mono text-xs")}
          />
        </Field>
        <Field id="custom-key" label={CONNECTIONS_CUSTOM_KEY_LABEL} className="sm:col-span-2">
          <input
            type="password"
            value={state.key}
            onChange={(e) => set({ key: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void connect();
              }
            }}
            placeholder={CONNECTIONS_API_KEY_PLACEHOLDER}
            aria-label={CONNECTIONS_CUSTOM_KEY_LABEL}
            autoComplete="off"
            className={cn(INPUT_CLASS, "font-mono text-xs")}
          />
        </Field>
        <div className="flex items-center gap-row-gap sm:col-span-2">
          <div
            role="group"
            aria-label={CONNECTIONS_CUSTOM_COMPAT_LABEL}
            className="inline-flex items-center gap-field-gap rounded-control border border-line-default bg-surface-sunken p-0.5"
          >
            {(["openai-compatible", "anthropic"] as const).map((f) => (
              <Button
                key={f}
                size="sm"
                variant={state.family === f ? "primary" : "ghost"}
                aria-pressed={state.family === f}
                onClick={() => set({ family: f })}
              >
                {f === "anthropic"
                  ? CONNECTIONS_CUSTOM_FAMILY_ANTHROPIC
                  : CONNECTIONS_CUSTOM_FAMILY_OPENAI}
              </Button>
            ))}
          </div>
          <span className="ml-auto flex items-center gap-field-gap">
            <Checkbox
              id="custom-default"
              checked={state.makeDefault}
              disabled={!state.model.trim()}
              aria-label={CONNECTIONS_CUSTOM_DEFAULT_BRAIN_ARIA}
              onCheckedChange={(checked) => set({ makeDefault: checked === true })}
            />
            <Label htmlFor="custom-default">{CONNECTIONS_DEFAULT_BRAIN_LABEL}</Label>
          </span>
        </div>
      </div>
      <div className="flex justify-end">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void connect()}
          aria-label={CONNECTIONS_CUSTOM_CONNECT_ARIA}
        >
          {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}
          {CONNECTIONS_KEYLESS_CONNECT}
        </Button>
      </div>
    </div>
  );
}
