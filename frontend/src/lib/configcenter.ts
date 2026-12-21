// Config Center — the Admin › Config Center rules (V2-3h).
//
// WHY THIS FILE EXISTS
//
// Config Center lived in `components/configcenter/` as one 1,007-line page:
// the view types, the reload-boundary folds, the category/label/icon mapping,
// the search filter, the quick-action builder, the field status derivation, the
// save toasts, the agent-runtime-config rules and every copy sentence sat in
// the page. The V2 surface cannot import a feature (R2) and two shells must not
// drift apart, so the rules move UP here: the V2 surface
// (`components/v2/admin/configcenter.tsx`), the shared field/dialog layer
// (`components/v2/admin/configcenter-field.tsx` / `-dialogs.tsx`) and the
// legacy page (`components/configcenter/page.tsx`) all read this one copy.
//
// The field/section/entry shapes are the daemon's own rows narrowed to the
// fields the console reads — NOT a second contract. `Section` and
// `QuickConfigAction` carry the payloadtypes ratchet's pins.
//
// This module is pure (no fetch, no DOM): every sentence, payload and fold
// below is unit-testable.
import {
  Bot,
  Cpu,
  Gauge,
  Globe2,
  KeyRound,
  Mail,
  MessageSquare,
  Network,
  Puzzle,
  Route,
  Send,
  Shield,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import type {
  ConfigSchemaResponseReloadBoundariesItem,
  ConfigSchemaResponseSectionsItem,
  ConfigSchemaResponseSectionsItemFieldsItem,
  ConfigValuesResponseFieldsItem,
  ConfigSetResponse,
  ConfigcenterAccessResponseEntry,
} from "@/app/api/types.generated";

// ── the view types (moved from components/configcenter/types.ts) ───────────

export type FieldType = "text" | "password" | "number" | "bool" | "csv" | "select";
export type ApplyMode = "live" | "restart";

export type Field = {
  env: ConfigSchemaResponseSectionsItemFieldsItem["env"];
  label: ConfigSchemaResponseSectionsItemFieldsItem["label"];
  type: ConfigSchemaResponseSectionsItemFieldsItem["type"];
  secret: ConfigSchemaResponseSectionsItemFieldsItem["secret"];
  required: ConfigSchemaResponseSectionsItemFieldsItem["required"];
  help?: ConfigSchemaResponseSectionsItemFieldsItem["help"];
  apply: ConfigSchemaResponseSectionsItemFieldsItem["apply"];
  options?: ConfigSchemaResponseSectionsItemFieldsItem["options"];
  read_only?: ConfigSchemaResponseSectionsItemFieldsItem["read_only"];
  locked?: ConfigSchemaResponseSectionsItemFieldsItem["locked"];
};

export type ValueEntry = {
  env: ConfigValuesResponseFieldsItem["env"];
  secret: ConfigValuesResponseFieldsItem["secret"];
  env_pinned: ConfigValuesResponseFieldsItem["env_pinned"];
  set: ConfigValuesResponseFieldsItem["set"];
  value?: ConfigValuesResponseFieldsItem["value"];
};

export type Section = {
  id: ConfigSchemaResponseSectionsItem["id"];
  name: ConfigSchemaResponseSectionsItem["name"];
  help?: ConfigSchemaResponseSectionsItem["help"];
  source?: ConfigSchemaResponseSectionsItem["source"];
  // The daemon may send a null field list; the surface normalizes it to []
  // where it reads the schema, so the section shape the console works with is
  // total.
  fields: Field[];
};

export type ReloadBoundary = {
  apply: ConfigSchemaResponseReloadBoundariesItem["apply"];
  envs: NonNullable<ConfigSchemaResponseReloadBoundariesItem["envs"]>;
};

export type SetResult = {
  env: ConfigSetResponse["env"];
  saved: ConfigSetResponse["saved"];
  applied: ConfigSetResponse["applied"];
  env_pinned?: ConfigSetResponse["env_pinned"];
  reload_error?: ConfigSetResponse["reload_error"];
};

export type AgentConfigEntry = {
  key: ConfigcenterAccessResponseEntry["key"];
  value?: ConfigcenterAccessResponseEntry["value"];
  rating?: ConfigcenterAccessResponseEntry["rating"];
  description?: ConfigcenterAccessResponseEntry["description"];
  allowed_agents?: ConfigcenterAccessResponseEntry["allowed_agents"];
  excluded_agents?: ConfigcenterAccessResponseEntry["excluded_agents"];
  updated_at?: ConfigcenterAccessResponseEntry["updated_at"];
};

export type AgentConfigRating = NonNullable<AgentConfigEntry["rating"]>;

export const AGENT_CONFIG_RATINGS: AgentConfigRating[] = ["public", "internal", "restricted", "secret"];

// ── the copy both shells read ──────────────────────────────────────────────

export const CONFIG_TITLE = "Config Center";
export const CONFIG_SEARCH_LABEL = "Search settings";
export const CONFIG_SEARCH_PLACEHOLDER = "Search settings…";
export const CONFIG_REFRESH_LABEL = "Refresh";
export const CONFIG_EMPTY_TITLE = "No settings match";
export function configEmptyHint(query: string): string {
  return `Nothing matches “${query}”. Clear the search to see all sections.`;
}
export const CONFIG_BOUNDARIES_TITLE = "Reload boundaries";
export const CONFIG_EFFECTIVE_SUMMARY = "Effective configuration — every AGEZT_* value the daemon sees";
export const CONFIG_AGENT_PANEL_TITLE = "Agent Runtime Config";
export const CONFIG_AGENT_NONE_SUMMARY = "no runtime keys yet";
export const CONFIG_AGENT_LOADING_SUMMARY = "loading…";
export const CONFIG_AGENT_LOADING = "Loading agent config…";
export const CONFIG_AGENT_EMPTY = "No agent runtime config entries yet.";
export const CONFIG_AGENT_ADD_LABEL = "Add runtime key";
export const CONFIG_AGENT_DIALOG_TITLE = "Agent runtime key";
export const CONFIG_AGENT_ALL_ELIGIBLE = "all eligible agents";
export const CONFIG_AGENT_MASKED = "********";
export const CONFIG_AGENT_SAVED_TOAST = "Agent config saved";
export const CONFIG_AGENT_DELETED_TOAST = "Agent config deleted";
export function configAgentLoadFailed(message: string): string {
  return `Agent config load failed: ${message}`;
}

// ── categories, provenance and icons ───────────────────────────────────────

export type Category = "Core" | "Channels" | "Skills & Plugins";
export const CATEGORY_ORDER: Category[] = ["Core", "Channels", "Skills & Plugins"];
const CHANNEL_IDS = new Set(["telegram", "email", "slack", "discord"]);

export function isRegistered(sec: Section): boolean {
  return !!sec.source && sec.source !== "builtin";
}

export function categoryOf(sec: Section): Category {
  if (isRegistered(sec)) return "Skills & Plugins";
  if (CHANNEL_IDS.has(sec.id)) return "Channels";
  return "Core";
}

export const SECTION_ICONS: Record<string, LucideIcon> = {
  provider: Cpu,
  telegram: Send,
  email: Mail,
  slack: MessageSquare,
  discord: MessageSquare,
  interfaces: Network,
  tunnel: Globe2,
  limits: Gauge,
  security: Shield,
};

export function iconFor(sec: Section): LucideIcon {
  if (isRegistered(sec)) return Puzzle;
  return SECTION_ICONS[sec.id] ?? SlidersHorizontal;
}

export function sectionDomID(id: string): string {
  return `cfg-section-${id}`;
}

// ── reload boundaries ──────────────────────────────────────────────────────

export function reloadBoundariesFromSections(
  sections: Array<{ fields: Array<{ env: string; apply?: string }> }>,
): ReloadBoundary[] {
  const grouped: Record<ApplyMode, Set<string>> = { live: new Set(), restart: new Set() };
  for (const sec of sections) {
    for (const field of sec.fields) {
      const apply: ApplyMode = field.apply === "live" ? "live" : "restart";
      grouped[apply].add(field.env);
    }
  }
  return (["live", "restart"] as ApplyMode[])
    .map((apply) => ({ apply, envs: Array.from(grouped[apply]).sort() }))
    .filter((boundary) => boundary.envs.length > 0);
}

export function summarizeReloadBoundaries(boundaries: ReloadBoundary[]): Record<ApplyMode, number> {
  return boundaries.reduce<Record<ApplyMode, number>>(
    (acc, boundary) => {
      // The daemon's schema says the apply mode is a string; the browser's
      // own vocabulary is live/restart, so the mapping happens here.
      const key: ApplyMode = boundary.apply === "live" ? "live" : "restart";
      acc[key] += boundary.envs.length;
      return acc;
    },
    { live: 0, restart: 0 },
  );
}

export function envPreview(envs: string[]): string {
  if (envs.length === 0) return "No settings";
  const visible = envs.slice(0, 8).join(", ");
  return envs.length > 8 ? `${visible}, +${envs.length - 8} more` : visible;
}

// ── the searchable, grouped sections ───────────────────────────────────────

// configFilterSections narrows by a substring over env or label (lowercase) and
// drops sections whose every field was filtered out.
export function configFilterSections(sections: Section[], query: string): Section[] {
  const q = query.trim().toLowerCase();
  if (!q) return sections;
  return sections
    .map((sec) => ({
      ...sec,
      fields: sec.fields.filter(
        (f) => f.env.toLowerCase().includes(q) || f.label.toLowerCase().includes(q),
      ),
    }))
    .filter((sec) => sec.fields.length > 0);
}

export function configGroupSections(sections: Section[]): Record<string, Section[]> {
  const g: Record<string, Section[]> = {};
  for (const sec of sections) (g[categoryOf(sec)] ||= []).push(sec);
  return g;
}

export function configSetCount(values: Record<string, ValueEntry>): number {
  return Object.values(values).filter((v) => v.set).length;
}

export function configSectionSetCount(section: Section, values: Record<string, ValueEntry>): number {
  return section.fields.filter((f) => values[f.env]?.set).length;
}

// ── the quick-action cards (the browser's own shape, marked @own) ──────────

export interface QuickConfigAction {
  id: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  fields: Field[];
  configured: number;
  total: number;
  tone: "accent" | "good" | "warn" | "bad" | "muted";
}

export function buildQuickConfigActions(
  sections: Section[],
  values: Record<string, ValueEntry>,
): QuickConfigAction[] {
  const byEnv = new Map<string, Field>();
  const bySection = new Map<string, Section>();
  for (const sec of sections) {
    bySection.set(sec.id, sec);
    for (const field of sec.fields) byEnv.set(field.env, field);
  }
  const fields = (...envs: string[]) => envs.map((env) => byEnv.get(env)).filter(Boolean) as Field[];
  const sectionFields = (...ids: string[]) => ids.flatMap((id) => bySection.get(id)?.fields || []);
  const count = (items: Field[]) => items.filter((field) => values[field.env]?.set).length;
  const make = (action: Omit<QuickConfigAction, "configured" | "total" | "tone">): QuickConfigAction => {
    const configured = count(action.fields);
    const total = action.fields.length;
    return {
      ...action,
      configured,
      total,
      tone: total === 0 ? "muted" : configured === total ? "good" : configured > 0 ? "accent" : "warn",
    };
  };
  return [
    make({
      id: "provider",
      title: "Brain route",
      detail: "Provider, default model, fallback chain",
      icon: Cpu,
      fields: fields("AGEZT_PROVIDER", "AGEZT_MODEL", "AGEZT_MODEL_CHAIN", "AGEZT_ROUTING_TASKS", "AGEZT_PROVIDER_OAUTH"),
    }),
    make({
      id: "console",
      title: "Console access",
      detail: "Password, bind address, allowed hosts",
      icon: KeyRound,
      fields: fields("AGEZT_WEB_ADDR", "AGEZT_WEB_ALLOWED_HOSTS", "AGEZT_WEB_PASSWORD", "AGEZT_WEB_PASSWORD_DEFAULT", "AGEZT_WEB_PASSWORD_STRICT", "AGEZT_WEB_OPEN"),
    }),
    make({
      id: "external",
      title: "External access",
      detail: "Cloudflare, ngrok, Tailscale tunnel",
      icon: Globe2,
      fields: fields(
        "AGEZT_TUNNEL",
        "AGEZT_TUNNEL_TARGET",
        "AGEZT_TUNNEL_CMD",
        "AGEZT_TUNNEL_NOTES",
        "AGEZT_WEB_ALLOWED_HOSTS",
        "AGEZT_WEB_PASSWORD",
        "AGEZT_WEB_PASSWORD_STRICT",
      ),
    }),
    make({
      id: "telegram",
      title: "Telegram ops",
      detail: "Bot token and allowed operator chat",
      icon: Send,
      fields: sectionFields("telegram"),
    }),
    make({
      id: "routing",
      title: "Fallbacks",
      detail: "Routing, retry, and live reload boundaries",
      icon: Route,
      fields: fields("AGEZT_MODEL_CHAIN", "AGEZT_ROUTER", "AGEZT_RETRY_MAX", "AGEZT_REPAIR_MAX", "AGEZT_REPAIR_ENABLED"),
    }),
    make({
      id: "agents",
      title: "Agent safety",
      detail: "Autonomy, guardrails, spend and tool policy",
      icon: Bot,
      fields: sectionFields("limits", "security", "autonomy"),
    }),
    make({
      id: "plugins",
      title: "Extensions",
      detail: "Plugin and skill-provided settings",
      icon: Puzzle,
      fields: sections.filter(isRegistered).flatMap((sec) => sec.fields),
    }),
  ].filter((action) => action.total > 0);
}

// ── the field row's derivations and the save rules ─────────────────────────

export function configFieldManaged(field: Field, entry?: ValueEntry): boolean {
  return !!entry?.env_pinned || !!field.read_only;
}

export function configFieldLocked(field: Field): boolean {
  return !!field.locked;
}

export function configFieldOriginal(field: Field, entry?: ValueEntry): string {
  return field.secret ? "" : entry?.value ?? "";
}

// Non-secret: dirty when changed. Secret: dirty only when something was typed
// (a blank secret save would CLEAR it — that path is the explicit Clear button).
export function configFieldDirty(field: Field, draft: string, entry?: ValueEntry): boolean {
  return field.secret ? draft.trim() !== "" : draft !== configFieldOriginal(field, entry);
}

export function configFieldShortEnv(env: string): string {
  return env.replace(/^AGEZT_/, "");
}

export function configFieldStatusText(field: Field, entry?: ValueEntry): string {
  const pinned = !!entry?.env_pinned;
  const managed = configFieldManaged(field, entry);
  const isSet = !!entry?.set;
  if (managed) return pinned ? "external" : "read-only";
  if (field.secret) return isSet ? "set" : "not set";
  return entry?.value || "not set";
}

export function configSaveBody(env: string, value: string): { name: string; value: string } {
  return { name: env, value };
}

export interface ConfigToast {
  text: string;
  kind: "success" | "error" | "info";
}

export function configClearedToast(label: string): ConfigToast {
  return { text: `${label} cleared`, kind: "success" };
}

export function configSaveToast(label: string, r: SetResult): ConfigToast {
  if (r.env_pinned) {
    return {
      text: `${label} saved, but an external startup value overrides it — restart without that override to apply`,
      kind: "info",
    };
  }
  if (r.reload_error) {
    return { text: `${label} saved; live reload failed: ${r.reload_error}`, kind: "error" };
  }
  if (r.applied === "live") {
    return { text: `${label} applied live`, kind: "success" };
  }
  return { text: `${label} saved — restart to apply`, kind: "success" };
}

// ── the agent runtime config store ─────────────────────────────────────────

export function splitCSV(value: string): string[] {
  return value.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean);
}

export function agentConfigScopeLabel(
  entry: Pick<AgentConfigEntry, "key" | "allowed_agents" | "excluded_agents">,
): string {
  const bound = (entry.allowed_agents || []).length > 0;
  const excluded = (entry.excluded_agents || []).length > 0;
  if (bound) return "identity-bound";
  if (excluded) return "shared with denylist";
  if (String(entry.key || "").startsWith("agent/")) return "agent namespace";
  return "shared";
}

export function summarizeAgentConfigEntries(entries: AgentConfigEntry[]): {
  total: number;
  identityBound: number;
  shared: number;
  restricted: number;
  secret: number;
} {
  let identityBound = 0;
  let shared = 0;
  let restricted = 0;
  let secret = 0;
  for (const entry of entries) {
    const scope = agentConfigScopeLabel(entry);
    if (scope === "identity-bound") identityBound++;
    else shared++;
    if (entry.rating === "restricted") restricted++;
    if (entry.rating === "secret") secret++;
  }
  return { total: entries.length, identityBound, shared, restricted, secret };
}

// agentConfigRuntimeSummary is the calm one-line summary the panel prints in
// its trigger row.
export function agentConfigRuntimeSummary(
  loaded: boolean,
  summary: ReturnType<typeof summarizeAgentConfigEntries>,
): string {
  if (!loaded) return CONFIG_AGENT_LOADING_SUMMARY;
  if (summary.total === 0) return CONFIG_AGENT_NONE_SUMMARY;
  const keys = `${summary.total} runtime key${summary.total === 1 ? "" : "s"}`;
  return summary.secret > 0 ? `${keys} · ${summary.secret} secret` : keys;
}

export function agentConfigSaveReady(key: string, value: string): boolean {
  return Boolean(key.trim() && value.trim());
}

export function agentConfigFormBody(
  key: string,
  value: string,
  rating: AgentConfigRating,
  description: string,
  allow: string,
  deny: string,
): {
  key: string;
  value: string;
  rating: AgentConfigRating;
  description: string;
  allowed_agents: string[];
  excluded_agents: string[];
} {
  return {
    key: key.trim(),
    value,
    rating,
    description: description.trim(),
    allowed_agents: splitCSV(allow),
    excluded_agents: splitCSV(deny),
  };
}

// agentConfigDeleteAsk is the confirmation both shells open before deleting a
// runtime key: it names the stored value's rating and scope, and says the
// secret cannot be recovered from this UI.
export function agentConfigDeleteAsk(entry: AgentConfigEntry): {
  title: string;
  message: string;
  target: string;
  impact: string;
  recovery: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Delete runtime key ${entry.key}?`,
    message: "Remove this value from the agent runtime configuration store.",
    target: entry.key,
    impact: `Deletes the stored ${entry.rating || "internal"} value and its ${agentConfigScopeLabel(entry)} access metadata.`,
    recovery:
      "There is no automatic undo. Recreate the key and its access rules manually; secret values cannot be recovered from this UI.",
    confirmLabel: "Delete runtime key",
    danger: true,
  };
}

export function agentConfigRatingTone(rating?: AgentConfigRating): "bad" | "warn" | "good" | "accent" {
  if (rating === "secret") return "bad";
  if (rating === "restricted") return "warn";
  if (rating === "public") return "good";
  return "accent";
}

export function agentConfigAccessLines(entry: AgentConfigEntry): {
  allow: string | null;
  deny: string | null;
  allEligible: boolean;
} {
  const allow = entry.allowed_agents?.length ? `allow: ${entry.allowed_agents.join(", ")}` : null;
  const deny = entry.excluded_agents?.length ? `deny: ${entry.excluded_agents.join(", ")}` : null;
  return { allow, deny, allEligible: !allow && !deny };
}
