// The rules of the Config Center: how the settings are grouped and searched, what a setting
// says about itself, the bodies that are sent, and the values agents can read. No reading
// and no drawing here, so each rule can be tested alone.
import type {
  ConfigSchemaResponseReloadBoundariesItem,
  ConfigSchemaResponseSectionsItem,
  ConfigSchemaResponseSectionsItemFieldsItem,
  ConfigValuesResponseFieldsItem,
  ConfigSetResponse,
  ConfigcenterAccessResponseEntry,
} from "@/app/api/types.generated";

// ── the daemon's rows, narrowed to what the console reads ──────────────────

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


// ── the groups ─────────────────────────────────────────────────────────────

export type Category = "General" | "Channels" | "Plugins and skills";
export const CATEGORY_ORDER: Category[] = ["General", "Channels", "Plugins and skills"];
/** The sections that belong to a channel. A new one that is missing here still shows, under
 *  General. */
const CHANNEL_IDS = new Set([
  "telegram", "email", "slack", "discord", "whatsapp", "matrix", "sms", "signal", "teams", "homeassistant",
  "webhook", "ntfy", "pushover", "gotify", "pushbullet", "googlechat", "mattermost", "rocketchat", "mastodon",
  "line", "zulip", "feishu", "dingtalk", "wecom", "synology", "nostr", "nextcloudtalk", "whatsappgw", "imessage",
  "irc", "twitch", "qq", "wechat", "zalo",
]);

export function isRegistered(sec: Section): boolean {
  return !!sec.source && sec.source !== "builtin";
}

export function categoryOf(sec: Section): Category {
  if (isRegistered(sec)) return "Plugins and skills";
  if (CHANNEL_IDS.has(sec.id)) return "Channels";
  return "General";
}

// ── when a change takes effect ─────────────────────────────────────────────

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

/** The two numbers as one sentence. */
export function reloadBoundariesSentence(boundaries: ReloadBoundary[]): string {
  const { live, restart } = summarizeReloadBoundaries(boundaries);
  if (restart === 0) return "A change to any setting takes effect at once.";
  if (live === 0) return "A change to any setting takes effect after AGEZT is started again.";
  return `A change to ${live} setting${live === 1 ? "" : "s"} takes effect at once. The other ${restart} need${restart === 1 ? "s" : ""} AGEZT to be started again.`;
}

// ── the searchable, grouped sections ───────────────────────────────────────

/** The settings that match a search, in their sections. A section whose name matches stays
 *  whole; otherwise a setting is found by its name, its environment name or its help. */
export function configFilterSections(sections: Section[], query: string): Section[] {
  const q = query.trim().toLowerCase();
  if (!q) return sections;
  const has = (text?: string) => !!text && text.toLowerCase().includes(q);
  return sections
    .map((sec) =>
      has(sec.name) ? sec : { ...sec, fields: sec.fields.filter((f) => has(f.env) || has(f.label) || has(f.help)) },
    )
    .filter((sec) => sec.fields.length > 0);
}

export function configNoMatch(query: string): string {
  return `No setting matches “${query.trim()}”.`;
}

/** At most `limit` settings, in their sections, and how many were left out. */
export function configWindow(sections: Section[], limit: number): { shown: Section[]; hidden: number } {
  const shown: Section[] = [];
  let room = limit;
  for (const sec of sections) {
    if (room <= 0) break;
    shown.push(sec.fields.length > room ? { ...sec, fields: sec.fields.slice(0, room) } : sec);
    room -= sec.fields.length;
  }
  const total = sections.reduce((n, sec) => n + sec.fields.length, 0);
  return { shown, hidden: Math.max(0, total - limit) };
}

export function configGroupSections(sections: Section[]): Record<string, Section[]> {
  const g: Record<string, Section[]> = {};
  for (const sec of sections) (g[categoryOf(sec)] ||= []).push(sec);
  return g;
}

// ── what people look for most ──────────────────────────────────────────────

export interface QuickConfigAction {
  id: string;
  title: string;
  about: string;
  fields: Field[];
}

export function buildQuickConfigActions(
  sections: Section[],
): QuickConfigAction[] {
  const byEnv = new Map<string, Field>();
  const bySection = new Map<string, Section>();
  for (const sec of sections) {
    bySection.set(sec.id, sec);
    for (const field of sec.fields) byEnv.set(field.env, field);
  }
  const fields = (...envs: string[]) => envs.map((env) => byEnv.get(env)).filter(Boolean) as Field[];
  const sectionFields = (...ids: string[]) => ids.flatMap((id) => bySection.get(id)?.fields || []);
  return [
    {
      id: "provider",
      title: "The model your agents think with",
      about: "The provider, the default model and what stands in for it",
      fields: fields("AGEZT_PROVIDER", "AGEZT_MODEL", "AGEZT_MODEL_CHAIN", "AGEZT_ROUTING_TASKS", "AGEZT_PROVIDER_OAUTH"),
    },
    {
      id: "console",
      title: "Who can open this console",
      about: "The password, the address it listens on and the hosts that may use it",
      fields: fields("AGEZT_WEB_ADDR", "AGEZT_WEB_ALLOWED_HOSTS", "AGEZT_WEB_PASSWORD", "AGEZT_WEB_PASSWORD_DEFAULT", "AGEZT_WEB_PASSWORD_STRICT", "AGEZT_WEB_OPEN"),
    },
    {
      id: "external",
      title: "Reaching AGEZT from outside",
      about: "A tunnel through Cloudflare, ngrok or Tailscale",
      fields: fields(
        "AGEZT_TUNNEL",
        "AGEZT_TUNNEL_TARGET",
        "AGEZT_TUNNEL_CMD",
        "AGEZT_TUNNEL_NOTES",
        "AGEZT_WEB_ALLOWED_HOSTS",
        "AGEZT_WEB_PASSWORD",
        "AGEZT_WEB_PASSWORD_STRICT",
      ),
    },
    {
      id: "telegram",
      title: "Telegram",
      about: "The token of the bot and the chats it listens to",
      fields: sectionFields("telegram"),
    },
    {
      id: "routing",
      title: "When a model does not answer",
      about: "How often it is tried again and what takes over",
      fields: fields("AGEZT_MODEL_CHAIN", "AGEZT_ROUTER", "AGEZT_RETRY_MAX", "AGEZT_REPAIR_MAX", "AGEZT_REPAIR_ENABLED"),
    },
    {
      id: "agents",
      title: "Limits and safety",
      about: "How much agents may do and use on their own",
      fields: sectionFields("limits", "security", "autonomy"),
    },
    {
      id: "plugins",
      title: "Plugins and skills",
      about: "Settings that were added by what you installed",
      fields: sections.filter(isRegistered).flatMap((sec) => sec.fields),
    },
  ].filter((action) => action.fields.length > 0);
}

// ── one setting ────────────────────────────────────────────────────────────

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
// (an empty value would remove it, and that has its own button).
export function configFieldDirty(field: Field, draft: string, entry?: ValueEntry): boolean {
  return field.secret ? draft.trim() !== "" : draft !== configFieldOriginal(field, entry);
}

/** What a setting is set to, as text. A stored secret is never shown. */
export function configFieldValue(field: Field, entry?: ValueEntry): string {
  if (field.secret) return entry?.set ? "Stored" : "Not set";
  return entry?.value || "Not set";
}

/** Why a setting cannot be changed here; null when it can. */
export function configFieldManagedReason(field: Field, entry?: ValueEntry): string | null {
  if (entry?.env_pinned) return "Set in the environment of AGEZT";
  return field.read_only ? "Set by AGEZT itself" : null;
}

export function configFieldEffect(field: Pick<Field, "apply">): string {
  return field.apply === "live" ? "Takes effect at once." : "Takes effect after AGEZT is started again.";
}

export function configSaveBody(env: string, value: string): { name: string; value: string } {
  return { name: env, value };
}

export interface ConfigToast {
  text: string;
  kind: "success" | "error" | "info";
}

export function configClearedToast(label: string): ConfigToast {
  return { text: `${label} removed`, kind: "success" };
}

export function configSaveToast(label: string, r: SetResult): ConfigToast {
  if (r.env_pinned) {
    return {
      text: `${label} is saved, but the environment of AGEZT sets another value, and that one counts`,
      kind: "info",
    };
  }
  if (r.reload_error) {
    return { text: `${label} is saved, but it could not take effect: ${r.reload_error}`, kind: "error" };
  }
  if (r.applied === "live") {
    return { text: `${label} is saved and in effect`, kind: "success" };
  }
  return { text: `${label} is saved. Start AGEZT again for it to take effect.`, kind: "success" };
}

// ── values agents can read ─────────────────────────────────────────────────

export function splitCSV(value: string): string[] {
  return value.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean);
}

/** The four kinds of value, and what each means for an agent that asks for one. This is how
 *  the daemon answers unless its own config file says otherwise. */
export const AGENT_CONFIG_RATINGS: { id: AgentConfigRating; label: string; meaning: string }[] = [
  { id: "public", label: "Public", meaning: "Agents read it whenever they need it." },
  { id: "internal", label: "Internal", meaning: "Agents read it whenever they need it, and each time is logged." },
  { id: "restricted", label: "Ask me", meaning: "You are asked each time an agent wants to read it." },
  { id: "secret", label: "Secret", meaning: "No agent gets it. It is only kept here." },
];

export function agentConfigRating(rating?: AgentConfigRating) {
  return AGENT_CONFIG_RATINGS.find((r) => r.id === (rating || "internal")) ?? AGENT_CONFIG_RATINGS[1];
}

/** Which agents may ask for a value. */
export function agentConfigReaders(entry: Pick<AgentConfigEntry, "allowed_agents" | "excluded_agents">): string {
  const only = entry.allowed_agents ?? [];
  const not = entry.excluded_agents ?? [];
  const but = not.length ? ` but not ${not.join(", ")}` : "";
  return only.length ? `Only ${only.join(", ")}${but}` : `All agents${but}`;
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

export function agentConfigDeleteAsk(entry: Pick<AgentConfigEntry, "key">): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Remove ${entry.key}?`,
    message: "Agents can no longer read it. It cannot be brought back from here, so keep a copy if you may need it again.",
    confirmLabel: "Remove",
    danger: true,
  };
}
