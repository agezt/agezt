// page.tsx — connections page + helpers + sub-components (extracted from Connections.tsx). Day 23 god file split.
//
// V2-3g-4 moved the page's rules, view types and payload builders UP to
// `lib/connections.ts` (R2: the V2 layer may not import a feature). Both shells
// read that one copy; this file is the legacy shell's markup.

import { useEffect, useMemo, useState } from "react";
import { Network, Plug, Radio, Boxes, ArrowRight, RefreshCw, CheckCircle2, AlertTriangle, KeyRound, Check, type LucideIcon } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Page } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SkeletonList } from "@/components/ui/skeleton";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { useUI } from "@/components/ui/feedback";
import { ApiKeyField } from "@/components/apikeys/index";
import {
  CONNECTIONS_API_KEY_PLACEHOLDER,
  CONNECTIONS_CUSTOM_COMPAT_LABEL,
  CONNECTIONS_CUSTOM_CONNECT_ARIA,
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
  CONNECTIONS_KEYS_PREAMBLE,
  CONNECTIONS_KEYLESS_CONNECT,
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
  connectionStripCounts,
  connectionVisibleItems,
  type ConnectionChannel,
  type ConnectionCustomState,
  type ConnectionKeyFormState,
  type ConnectionMcp,
  type ConnectionNode,
  type ConnectionProvider,
  type ConnectionSection,
} from "@/lib/connections";

// Connections — one cockpit for "what's actually wired up". Read-only on the
// Status tab (AI providers, channels, MCP servers, peer nodes), and the
// "Provider Keys" tab for the catalog-driven "attach a key to a provider" flow
// that used to be the standalone Quick Connect gallery. Quick Connect carried
// its own env-var names per preset, which drifted from models.dev and broke
// the keyring → catalog lookup; the new flow sources env names from the
// catalog itself so the wiring is canonical. (See providerPresets removal.)

type Tab = "status" | "keys";

function go(id: string) {
  return () => {
    location.hash = id;
  };
}

export function Connections() {
  const [tab, setTab] = useState<Tab>("status");
  return (
    <Page
      icon={Network}
      title={CONNECTIONS_TITLE}
      description={CONNECTIONS_DESCRIPTION}
      width="wide"
      mode="scroll"
      actions={<TabStrip value={tab} onChange={setTab} />}
    >
      {tab === "status" ? <StatusTab onSwitchToKeys={() => setTab("keys")} /> : <ProviderKeysTab />}
    </Page>
  );
}

function TabStrip({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const tabs: { id: Tab; label: string; icon: LucideIcon }[] = [
    { id: "status", label: CONNECTIONS_TAB_STATUS, icon: Network },
    { id: "keys", label: CONNECTIONS_TAB_KEYS, icon: KeyRound },
  ];
  return (
    <div className="flex items-center gap-1 rounded-md border border-border bg-card/50 p-0.5" role="tablist" aria-label={CONNECTIONS_TABS_LABEL}>
      {tabs.map((t) => {
        const active = value === t.id;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors",
              active ? "bg-accent/15 text-accent" : "text-muted hover:text-foreground",
            )}
          >
            <t.icon className="size-3.5" />
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Status tab (the original grid) ----------

function StatusTab({ onSwitchToKeys }: { onSwitchToKeys: () => void }) {
  const [providers, setProviders] = useState<ConnectionProvider[] | null>(null);
  const [channels, setChannels] = useState<ConnectionChannel[] | null>(null);
  const [servers, setServers] = useState<ConnectionMcp[] | null>(null);
  const [nodes, setNodes] = useState<ConnectionNode[] | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const [cat, ch, mcp, nodeRes] = await Promise.all([
        getJSON("/api/catalog").catch(() => ({ providers: [] })),
        getJSON("/api/channels").catch(() => ({ channels: [] })),
        getJSON("/api/mcp").catch(() => ({ servers: [] })),
        getJSON("/api/nodes").catch(() => ({ nodes: [] })),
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
  }
  useEffect(() => {
    load();
  }, []);

  const sections = useMemo(
    () => connectionSections({ providers, channels, servers, nodes }),
    [providers, channels, servers, nodes],
  );

  function onAction(s: ConnectionSection) {
    if (s.target === "keys") onSwitchToKeys();
    else if (s.target === "channels") go("channels")();
    else if (s.target === "mcp") go("mcp")();
    else go("config")();
  }

  return (
    <>
      {err && <p className="text-sm text-bad">{err}</p>}
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> {CONNECTIONS_REFRESH_LABEL}
        </Button>
      </div>
      {loading && !providers ? (
        <SkeletonList count={3} />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
          {sections.map((s) => (
            <SectionCard
              key={s.id}
              icon={s.id === "providers" ? Plug : s.id === "channels" ? Radio : s.id === "mcp" ? Boxes : Network}
              section={s}
              onAction={() => onAction(s)}
            />
          ))}
        </div>
      )}
    </>
  );
}

// ---------- Provider Keys tab (the replacement for Quick Connect) ----------

function ProviderKeysTab() {
  const ui = useUI();
  const [providers, setProviders] = useState<ConnectionProvider[] | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");
  const [forms, setForms] = useState<Record<string, ConnectionKeyFormState>>({});

  async function refresh() {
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
  }
  useEffect(() => {
    refresh();
  }, []);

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
    // Keyless local runtime already in catalog — just make sure it's
    // registered. Catalog-aware connect is a no-op for an id that
    // already exists, so the call is safe either way.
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

  const visible = useMemo(() => connectionFilter(providers, filter), [providers, filter]);

  // Split: keyless first (one-click), then keyed. We rely on `env[]` length —
  // an empty list means "no credentials required" per the catalog convention
  // (see kernel/modules/providers/catalog/types.go HasCredentials).
  const keyless = connectionKeylessProviders(visible);
  const keyed = connectionKeyedProviders(visible);

  return (
    <>
      <p className="text-xs text-muted">
        {CONNECTIONS_KEYS_PREAMBLE}
      </p>
      <div className="flex items-center gap-2">
        <Input
          aria-label={CONNECTIONS_FILTER_LABEL}
          placeholder={CONNECTIONS_FILTER_PLACEHOLDER}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-8 max-w-xs text-xs"
        />
        <Button variant="ghost" size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> {CONNECTIONS_REFRESH_LABEL}
        </Button>
      </div>
      {err && <p className="text-sm text-bad">{err}</p>}
      {loading && !providers ? (
        <SkeletonList count={3} />
      ) : (
        <div className="space-y-4">
          {keyless.length > 0 && (
            <Section title={CONNECTIONS_SECTION_KEYLESS}>
              {keyless.map((p) => (
                <KeylessRow key={p.id} provider={p} busy={getForm(p).saving} onConnect={() => connectKeyless(p)} />
              ))}
            </Section>
          )}
          {keyed.length > 0 && (
            <Section title={CONNECTIONS_SECTION_KEYED}>
              {keyed.map((p) => {
                const f = getForm(p);
                return (
                  <KeyedRow
                    key={p.id}
                    provider={p}
                    form={f}
                    onChange={(patch) => setForm(p, patch)}
                    onSave={() => attachKey(p)}
                  />
                );
              })}
            </Section>
          )}
          <Section title={CONNECTIONS_SECTION_CUSTOM}>
            <CustomProviderCard onConnected={refresh} />
          </Section>
        </div>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="grid grid-cols-1 gap-2">{children}</div>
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
  const isKeyed = provider.credentialed;
  const name = provider.name || provider.id;
  return (
    <Card glass className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{name}</span>
        <span className="font-mono text-[10px] text-muted">{provider.id}</span>
        {isKeyed && (
          <span className="inline-flex items-center gap-1 rounded bg-good/15 px-1.5 py-0.5 text-[9px] font-medium uppercase text-good">
            <Check className="size-3" /> keyed
          </span>
        )}
        <Badge className="text-[9px]">{provider.family || "openai-compatible"}</Badge>
        {provider.model_count !== undefined && (
          <span className="text-[10px] text-muted">{provider.model_count} models</span>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-1">
        {provider.env && provider.env.length > 1 && (
          <label className="flex flex-col gap-1 text-[10px] text-muted">
            <span>{CONNECTIONS_ENV_LABEL}</span>
            <select
              aria-label={`${name} env`}
              value={form.env}
              onChange={(e) => onChange({ env: e.target.value })}
              className="h-8 rounded-md border border-border bg-card px-2 font-mono text-[11px]"
            >
              {provider.env.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </label>
        )}
        <ApiKeyField
          env={connectionEnvLabel(form.env)}
          value={form.key}
          onChange={(v) => onChange({ key: v })}
          onSubmit={onSave}
          isSet={isKeyed}
          busy={form.saving}
          hint={CONNECTIONS_API_KEY_PLACEHOLDER}
          ariaLabel={`${name} key`}
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
        <label className="flex flex-col gap-1 text-[10px] text-muted">
          <span>{CONNECTIONS_DEFAULT_MODEL_LABEL}</span>
          {provider.models && provider.models.length > 0 ? (
            <select
              aria-label={`${name} default model`}
              value={form.model}
              onChange={(e) => onChange({ model: e.target.value, makeDefault: e.target.value ? form.makeDefault : false })}
              className="h-8 rounded-md border border-border bg-card px-2 font-mono text-[11px]"
            >
              {provider.models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
            </select>
          ) : (
            <Input
              value={form.model}
              onChange={(e) => onChange({ model: e.target.value })}
              placeholder={CONNECTIONS_MODEL_PLACEHOLDER}
              aria-label={`${name} default model`}
              className="h-8 font-mono text-[11px]"
            />
          )}
        </label>
        <label className="flex items-center gap-1.5 pb-1 text-[10px] text-muted">
          <input
            type="checkbox"
            checked={form.makeDefault}
            onChange={(e) => onChange({ makeDefault: e.target.checked })}
            disabled={!form.model}
            className="size-3.5 accent-accent"
            aria-label={`Set ${name} as default brain`}
          />
          {CONNECTIONS_DEFAULT_BRAIN_LABEL}
        </label>
        <Button size="sm" disabled={form.saving} onClick={onSave} className="h-8" title={connectionKeyButtonTitle(name, isKeyed)}>
          {form.saving ? <RefreshCw className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
          {connectionKeyButtonLabel(isKeyed)}
        </Button>
      </div>
    </Card>
  );
}

function KeylessRow({ provider, busy, onConnect }: { provider: ConnectionProvider; busy: boolean; onConnect: () => void }) {
  const name = provider.name || provider.id;
  return (
    <Card glass className="flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">{name}</span>
          <span className="font-mono text-[10px] text-muted">{provider.id}</span>
        </div>
        <div className="text-[10px] text-muted">
          {provider.api ? <span className="font-mono">{connectionRuntimeLine(provider)}</span> : connectionRuntimeLine(provider)}
        </div>
      </div>
      <Button size="sm" disabled={busy} onClick={onConnect} variant={provider.credentialed ? "ghost" : "default"} className="h-8">
        {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}
        {connectionKeylessLabel(provider.credentialed)}
      </Button>
    </Card>
  );
}

function CustomProviderCard({ onConnected }: { onConnected: () => void }) {
  const ui = useUI();
  const [state, setState] = useState<ConnectionCustomState>(connectionCustomSeed);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<ConnectionCustomState>) => setState((cur) => ({ ...cur, ...patch }));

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
      // /api/provider/connect is catalog-aware: existing ids are
      // preserved (no custom.json write); new ids get a minimal
      // partial entry. Either way, the key attaches on the separate
      // keys/add path.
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
    <Card glass className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{CONNECTIONS_CUSTOM_TITLE}</span>
        <span className="text-[10px] text-muted">{CONNECTIONS_CUSTOM_SUBTITLE}</span>
        <span className="ml-auto font-mono text-[10px] text-muted">{id}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input aria-label={CONNECTIONS_CUSTOM_NAME_LABEL} placeholder="Name" value={state.name} onChange={(e) => set({ name: e.target.value })} className="h-8 text-xs" />
        <Input aria-label={CONNECTIONS_CUSTOM_URL_LABEL} placeholder="https://…" value={state.api} onChange={(e) => set({ api: e.target.value })} className="h-8 font-mono text-[11px]" />
        <Input aria-label={CONNECTIONS_CUSTOM_ENV_LABEL} placeholder={effectiveEnv} value={state.env} onChange={(e) => set({ env: e.target.value })} className="h-8 font-mono text-[11px]" />
        <Input aria-label={CONNECTIONS_CUSTOM_MODEL_LABEL} placeholder={CONNECTIONS_MODEL_PLACEHOLDER} value={state.model} onChange={(e) => set({ model: e.target.value })} className="h-8 font-mono text-[11px]" />
        <ApiKeyField
          env={effectiveEnv}
          value={state.key}
          onChange={(v) => set({ key: v })}
          onSubmit={connect}
          busy={busy}
          hint={CONNECTIONS_CUSTOM_KEY_LABEL}
          ariaLabel={CONNECTIONS_CUSTOM_KEY_LABEL}
          className="sm:col-span-2"
        />
        <div className="flex items-center gap-2 sm:col-span-2">
          <div className="inline-flex rounded-md border border-border bg-card p-0.5" role="group" aria-label={CONNECTIONS_CUSTOM_COMPAT_LABEL}>
            {(["openai-compatible", "anthropic"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={state.family === f}
                onClick={() => set({ family: f })}
                className={cn(
                  "h-7 rounded px-2 text-[10px] font-medium transition-colors",
                  state.family === f ? "bg-accent/15 text-accent" : "text-muted hover:text-foreground",
                )}
              >
                {f === "anthropic" ? CONNECTIONS_CUSTOM_FAMILY_ANTHROPIC : CONNECTIONS_CUSTOM_FAMILY_OPENAI}
              </button>
            ))}
          </div>
          <label className="ml-auto inline-flex items-center gap-1.5 text-[10px] text-muted">
            <input type="checkbox" checked={state.makeDefault} onChange={(e) => set({ makeDefault: e.target.checked })} disabled={!state.model.trim()} className="size-3.5 accent-accent" />
            {CONNECTIONS_DEFAULT_BRAIN_LABEL}
          </label>
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="sm" disabled={busy} onClick={connect} aria-label={CONNECTIONS_CUSTOM_CONNECT_ARIA}>
          {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}
          {CONNECTIONS_KEYLESS_CONNECT}
        </Button>
      </div>
    </Card>
  );
}

// ---------- The legacy cockpit strip (unchanged behaviour) ----------

export function ConnectivityStrip() {
  const [s, setS] = useState<{ providers: number; channels: number; mcp: number; nodes: number } | null>(null);
  useEffect(() => {
    Promise.all([
      getJSON("/api/catalog").catch(() => ({ providers: [] })),
      getJSON("/api/channels").catch(() => ({ channels: [] })),
      getJSON("/api/mcp").catch(() => ({ servers: [] })),
      getJSON("/api/nodes").catch(() => ({ nodes: [] })),
    ]).then(([cat, ch, mcp, nodeRes]) =>
      setS(connectionStripCounts(cat, ch, mcp, nodeRes)),
    );
  }, []);
  if (!s) return null;
  return (
    <button
      onClick={go("connections")}
      className="flex w-full items-center gap-3 rounded-lg border border-border bg-panel/45 p-2.5 text-left text-xs transition-colors hover:border-accent/40"
      title="Open the Connections cockpit"
    >
      <Network className="size-3.5 text-accent" />
      <span className="font-semibold uppercase tracking-normal text-accent">Connections</span>
      <span className="text-muted">
        <AnimatedNumber value={s.providers} className="font-semibold text-fg" /> provider{s.providers === 1 ? "" : "s"} keyed ·{" "}
        <AnimatedNumber value={s.channels} className="font-semibold text-fg" /> channel{s.channels === 1 ? "" : "s"} live ·{" "}
        <AnimatedNumber value={s.mcp} className="font-semibold text-fg" /> MCP attached ·{" "}
        <AnimatedNumber value={s.nodes} className="font-semibold text-fg" /> node{s.nodes === 1 ? "" : "s"} reachable
      </span>
      <ArrowRight className="ml-auto size-3.5 text-muted" />
    </button>
  );
}

function SectionCard({
  icon: Icon,
  section,
  onAction,
}: {
  icon: typeof Plug;
  section: ConnectionSection;
  onAction: () => void;
}) {
  return (
    <Card glass className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <Icon className="size-4 text-accent" />
        <span className="text-sm font-semibold">{section.title}</span>
        <span className="ml-auto text-[11px] text-muted">
          <AnimatedNumber value={section.connected} className="font-semibold text-fg" /> {section.connectedLabel}
          {section.total > 0 && <span className="text-muted"> / {section.total}</span>}
        </span>
      </div>
      <div className="flex min-h-16 flex-col gap-1">
        {section.items.length === 0 ? (
          <p className="text-[11px] text-muted">{section.emptyHint}</p>
        ) : (
          connectionVisibleItems(section.items).map((it) => (
            <div key={it.key + it.label} className="flex items-center gap-2 text-xs">
              {it.tone === "good" && <Badge variant="good"><CheckCircle2 className="size-3" /></Badge>}
              {it.tone === "warn" && <Badge variant="warn"><AlertTriangle className="size-3" /></Badge>}
              <span className="truncate">{it.label}</span>
            </div>
          ))
        )}
        {connectionHasMore(section.items) && <span className="text-xs text-muted">{connectionMoreLabel(section.items)}</span>}
      </div>
      <Button variant="ghost" size="sm" onClick={onAction} className="mt-auto justify-start">
        {section.actionLabel} <ArrowRight className="size-3.5" />
      </Button>
    </Card>
  );
}
