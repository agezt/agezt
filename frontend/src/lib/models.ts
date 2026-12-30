// The model catalog powers the Chat model picker: /api/catalog returns the full
// provider→model inventory (with capabilities + pricing + whether the provider is
// credentialed). These pure helpers flatten and filter it for the picker UI.
//
// The catalog's shape is the daemon's own row type — the browser narrows it to
// the fields the picker reads, it does not restate the contract.
import type {
  CatalogListResponse,
  CatalogListResponseProvidersItem,
  CatalogListResponseProvidersItemModelsItem,
  ProviderKeyAddRequest,
} from "@/app/api/types.generated";
import { fmtAgo } from "@/app/utils";

// The catalog's shape is the daemon's own row type — the browser narrows it to
// the fields the picker reads, it does not restate the contract.
export type ModelCatalog = Pick<CatalogListResponse, "providers" | "provider_count">;

// A flattened, picker-ready option: one model under its provider, carrying the
// capability + pricing facts the picker shows as badges.
export interface ModelOption {
  providerId: string;
  providerName: string;
  credentialed: boolean;
  id: string; // model id — what gets sent as the run's model override
  name: string;
  family?: string;
  toolCall: boolean;
  reasoning: boolean;
  context: number;
  costInput: number; // USD per Mtok
  costOutput: number;
}

// One provider group with its (already-filtered) options, for the grouped list.
export interface ModelGroup {
  providerId: string;
  providerName: string;
  credentialed: boolean;
  options: ModelOption[];
}

export function flattenModels(cat: ModelCatalog | null | undefined): ModelOption[] {
  const out: ModelOption[] = [];
  for (const p of cat?.providers || []) {
    for (const m of p.models || []) {
      out.push({
        providerId: p.id,
        providerName: p.name || p.id,
        credentialed: !!p.credentialed,
        id: m.id,
        name: m.name || m.id,
        family: m.family,
        toolCall: !!m.tool_call,
        reasoning: !!m.reasoning,
        context: Number(m.context || 0),
        costInput: Number(m.cost_input_usd_per_mtok || 0),
        costOutput: Number(m.cost_output_usd_per_mtok || 0),
      });
    }
  }
  return out;
}

// filterModels narrows by a free-text query over model id/name, provider, and
// family — case-insensitive, all terms must match (AND).
export function filterModels(opts: ModelOption[], query: string): ModelOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return opts;
  const terms = q.split(/\s+/);
  return opts.filter((o) => {
    const hay = `${o.id} ${o.name} ${o.providerId} ${o.providerName} ${o.family || ""}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

// groupByProvider buckets options under their provider, preserving first-seen
// provider order; credentialed providers sort before un-credentialed ones so the
// models you can actually run float to the top.
export function groupByProvider(opts: ModelOption[]): ModelGroup[] {
  const order: string[] = [];
  const byId = new Map<string, ModelGroup>();
  for (const o of opts) {
    let g = byId.get(o.providerId);
    if (!g) {
      g = { providerId: o.providerId, providerName: o.providerName, credentialed: o.credentialed, options: [] };
      byId.set(o.providerId, g);
      order.push(o.providerId);
    }
    g.options.push(o);
  }
  const groups = order.map((id) => byId.get(id)!);
  return groups.sort((a, b) => Number(b.credentialed) - Number(a.credentialed));
}

// pinnedOptions resolves an ordered model-id list (e.g. the chat task's routing
// chain) into picker options, preserving the given order: first match per id,
// preferring a credentialed provider when several serve the same model. Ids not
// in opts (filtered out by search, or unknown to the catalog) are skipped — the
// pinned group simply shrinks. Powers the picker's "routing chain first" group
// (M931) so the models the chat will actually fall back through lead the list.
export function pinnedOptions(opts: ModelOption[], ids: string[]): ModelOption[] {
  const out: ModelOption[] = [];
  for (const id of ids) {
    if (!id || out.some((o) => o.id === id)) continue;
    const matches = opts.filter((o) => o.id === id);
    if (!matches.length) continue;
    out.push(matches.find((o) => o.credentialed) ?? matches[0]);
  }
  return out;
}

// findModelContext looks up a model's context window (tokens) in the catalog by
// model id — what the chat's context bar divides by. 0 when the model isn't in
// the catalog (the bar then shows absolute usage without a percentage).
export function findModelContext(cat: ModelCatalog | null | undefined, modelId: string): number {
  if (!modelId) return 0;
  let fallback: number | undefined;
  for (const p of cat?.providers || []) {
    for (const m of p.models || []) {
      if (m.id !== modelId) continue;
      const size = Number(m.context || 0);
      if (p.credentialed) return size;
      fallback ??= size;
    }
  }
  return fallback ?? 0;
}

// ModelHealth reflects whether a model id can actually run right now:
//  - "ok": at least one CREDENTIALED provider serves this model id
//  - "nokey": the model exists in the catalog but no credentialed provider has
//    it (add an API key to run it)
//  - "unknown": no provider in the catalog lists this id (typo / removed model)
export type ModelHealth = "ok" | "nokey" | "unknown";

// modelHealth resolves a model id against the catalog. Used to flag chain models
// that won't run (M965) so a fallback ladder can't silently contain dead links.
export function modelHealth(cat: ModelCatalog | null | undefined, modelId: string): ModelHealth {
  if (!modelId) return "unknown";
  let found = false;
  for (const p of cat?.providers || []) {
    for (const m of p.models || []) {
      if (m.id === modelId) {
        if (p.credentialed) return "ok";
        found = true;
      }
    }
  }
  return found ? "nokey" : "unknown";
}

// fmtContext renders a context window compactly: 128000 → "128K", 1000000 → "1M".
export function fmtContext(n: number): string {
  if (!n) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

// ── Models & Keys: the rules and words of the page ─────────────────────────

/** The Models & Keys page title. */
export const MODELS_TITLE = "Models & Keys";

export const MODELS_DESCRIPTION = "The AI services your agents think with, and the keys for them.";

/** The services most people have a key for; they lead the ones without a key. */
export const MODELS_WELL_KNOWN = ["anthropic", "openai", "google", "deepseek", "openrouter", "mistral", "xai", "groq"];

/** One catalog model row as the Models & Keys page reads it — the daemon's
 *  row narrowed to the fields the page draws. */
type CatalogModel = {
  id: CatalogListResponseProvidersItemModelsItem["id"];
  name?: CatalogListResponseProvidersItemModelsItem["name"];
  family?: CatalogListResponseProvidersItemModelsItem["family"];
  tool_call?: CatalogListResponseProvidersItemModelsItem["tool_call"];
  reasoning?: CatalogListResponseProvidersItemModelsItem["reasoning"];
  context?: CatalogListResponseProvidersItemModelsItem["context"];
  output?: CatalogListResponseProvidersItemModelsItem["output"];
  cost_input_usd_per_mtok?: CatalogListResponseProvidersItemModelsItem["cost_input_usd_per_mtok"];
  cost_output_usd_per_mtok?: CatalogListResponseProvidersItemModelsItem["cost_output_usd_per_mtok"];
};

/** One catalog provider as the Models & Keys page reads it. */
export type Provider = {
  id: CatalogListResponseProvidersItem["id"];
  name?: CatalogListResponseProvidersItem["name"];
  family?: CatalogListResponseProvidersItem["family"];
  api?: CatalogListResponseProvidersItem["api"];
  doc?: CatalogListResponseProvidersItem["doc"];
  env?: CatalogListResponseProvidersItem["env"];
  credentialed?: CatalogListResponseProvidersItem["credentialed"];
  model_count?: CatalogListResponseProvidersItem["model_count"];
  models?: CatalogModel[] | null;
};

/** The `/api/catalog` envelope the Models & Keys page reads. */
export type ModelsCatalog = Pick<
  CatalogListResponse,
  "providers" | "provider_count" | "api_synced_at" | "api_source_url"
>;

/** The add-key form's payload: the fields the daemon accepts, trimmed and
 *  never blank. */
export type ModelsAddKeyPayload = {
  label: NonNullable<ProviderKeyAddRequest["label"]>;
  value: NonNullable<ProviderKeyAddRequest["value"]>;
  active: NonNullable<ProviderKeyAddRequest["active"]>;
};

/** modelsProviderKeyEnv picks the provider's API-key env var (the keyring
 *  target) from its env list — preferring a *_API_KEY / *_KEY / *_TOKEN name,
 *  else the first. Returns null for providers with no credential env (e.g.
 *  local Ollama). */
export function modelsProviderKeyEnv(p: Pick<Provider, "env">): string | null {
  const envs = p.env || [];
  if (!envs.length) return null;
  return envs.find((e) => /(_API_KEY|_KEY|_TOKEN)$/i.test(e)) || envs[0];
}

/** RFC3339 → millis, treating the Go zero time (year <= 1) as "never". */
export function modelsSyncedMs(s?: string | null): number | null {
  if (!s) return null;
  const t = new Date(s).getTime();
  if (!Number.isFinite(t) || new Date(s).getUTCFullYear() <= 1) return null;
  return t;
}

/** The page's context-window label: 64000 → "64k", 1000000 → "1M", absent/0 → "—". */
export function modelsContextLabel(n?: number | null): string {
  if (!n) return "—";
  if (n >= 1_000_000) return `${Math.round(n / 100_000) / 10}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/** The page's price label: absent/0 → "—", else "$0.27". */
export function modelsCostLabel(n?: number | null): string {
  if (n == null || n === 0) return "—";
  return `$${n.toFixed(2)}`;
}

/** Keyed providers first: the providers you can actually USE shouldn't be
 *  buried alphabetically among the unkeyed catalog entries. */
export function modelsSortProviders(providers: Provider[]): Provider[] {
  return [...providers].sort((a, b) => {
    if (!!a.credentialed !== !!b.credentialed) return a.credentialed ? -1 : 1;
    return (a.name || a.id).localeCompare(b.name || b.id);
  });
}

/** The count a provider row prints: its loaded models when there are any,
 *  else the catalog's own model_count. */
export function modelsProviderCount(p: Provider): number {
  return (p.models || []).length || p.model_count || 0;
}

/** "1 model" / "2 models". */
export function modelsProviderCountLabel(p: Provider): string {
  const n = modelsProviderCount(p);
  return `${n} model${n === 1 ? "" : "s"}`;
}

/** The catalog's total model count across the providers. */
export function modelsTotalCount(providers: Provider[]): number {
  return providers.reduce((n, p) => n + (p.model_count ?? p.models?.length ?? 0), 0);
}

/** How long the list is and how old: the reason to update it, or not to. */
export function modelsCensus(providerCount: number, modelCount: number, syncedAt: number | null): string {
  const size = `The list has ${providerCount} services with ${modelCount.toLocaleString("en")} models`;
  return syncedAt ? `${size}. It was updated from models.dev ${fmtAgo(syncedAt)}.` : `${size}. It was never updated from models.dev.`;
}

/** The services without a key as the page offers them: the well-known ones first, so the
 *  usual choice does not wait behind three hundred others. ChatGPT has its own sign-in. */
export function modelsOfferOrder(providers: Provider[]): Provider[] {
  const place = (p: Provider) => {
    const at = MODELS_WELL_KNOWN.indexOf(p.id);
    return at < 0 ? MODELS_WELL_KNOWN.length : at;
  };
  return modelsSortProviders(providers.filter((p) => !p.credentialed && p.id !== "chatgpt")).sort(
    (a, b) => place(a) - place(b),
  );
}

/** How many of the offered services stand there before anybody searches: the well-known
 *  ones, or a few of whatever there is when hardly any of those is left. */
export function modelsOfferCount(offers: Provider[]): number {
  const known = offers.filter((p) => MODELS_WELL_KNOWN.includes(p.id)).length;
  return known >= 3 ? known : 8;
}

/** Narrow the provider list by a free-text query: a provider that matches by
 *  id or name stays whole; otherwise only its matching models are kept. */
export function modelsFilterProviders(providers: Provider[], query: string): Provider[] {
  const q = query.trim().toLowerCase();
  if (!q) return providers;
  return providers
    .map((p) => {
      const provMatch =
        p.id.toLowerCase().includes(q) || (p.name || "").toLowerCase().includes(q);
      if (provMatch) return p;
      const models = (p.models || []).filter(
        (m) => m.id.toLowerCase().includes(q) || (m.name || "").toLowerCase().includes(q),
      );
      return models.length ? { ...p, models } : null;
    })
    .filter((p): p is Provider => p !== null);
}

/** The toast after a successful catalog sync. */
export function modelsSyncedToast(
  providerCount?: number | null,
  modelCount?: number | null,
): string {
  return `The list is up to date: ${providerCount ?? 0} services, ${modelCount ?? 0} models`;
}

/** The toast when the catalog sync fails. */
export function modelsSyncFailedToast(message: string): string {
  return `The list could not be updated: ${message}`;
}

/** The empty state's copy: "no match" while searching, "nothing synced" otherwise. */
export function modelsEmptyCopy(query: string): { title: string; description: string } {
  return query
    ? { title: "Nothing found", description: `No service and no model matches “${query}”.` }
    : {
        title: "The list is empty",
        description: "Get it from models.dev to see which AI services and models there are.",
      };
}

/** The add-key dialog's title. */
export function modelsAddKeyTitle(provider: string): string {
  return `Add a key for ${provider}`;
}

/** The add-key form's submitted payload, or null while label or value is
 *  blank (whitespace never reaches the daemon). */
export function modelsAddKeyPayload(
  label: string,
  value: string,
  active: boolean,
): ModelsAddKeyPayload | null {
  const l = label.trim();
  const v = value.trim();
  if (!l || !v) return null;
  return { label: l, value: v, active };
}
