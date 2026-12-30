// The rules of the setup wizard: its steps and their words, the checks on what is typed
// and the bodies it posts. Pure: no fetch and no DOM.
//
// The view types narrow the daemon's catalog rows to the fields the wizard reads; the
// viewtypes ratchet pins them to the generated catalog.
import type {
  CatalogListResponse,
  CatalogListResponseProvidersItem,
  CatalogListResponseProvidersItemModelsItem,
  ChainsGetResponse,
  RoutingGetResponse,
} from "@/app/api/types.generated";

// ── the daemon's rows, narrowed to what the wizard reads ───────────────────

export type SetupModel = Pick<CatalogListResponseProvidersItemModelsItem, "id" | "name">;

export type SetupProvider = Pick<
  CatalogListResponseProvidersItem,
  "id" | "name" | "env" | "doc" | "credentialed" | "model_count" | "models"
>;

export type SetupCatalog = Pick<CatalogListResponse, "providers" | "provider_count">;

export interface SetupFallbackCandidate extends SetupModel {
  provider_id: string;
  provider_name?: string;
  credentialed?: boolean;
}

// ── the wizard's shapes ────────────────────────────────────────────────────

export type SetupStep = "catalog" | "access" | "provider" | "model" | "routing" | "telegram" | "done";
export type SetupRoutingMode = "simple" | "default" | "tasks";

export type SetupRoutingResp = Pick<RoutingGetResponse, "task_types" | "chains">;
export type SetupChainsResp = Pick<ChainsGetResponse, "chains" | "default">;

export interface SetupRoutingPlan {
  chainName: string;
  chainsBody: { chains: Record<string, string[] | null>; default: string };
  routingBody: { chains: Record<string, string[]> } | null;
}

// ── the six steps, in order ────────────────────────────────────────────────

export const SETUP_TITLE = "Setup";
export const SETUP_WELCOME_TITLE = "Welcome to AGEZT";
export const SETUP_WELCOME_TEXT =
  "Your agents work for you here, also while you are away. A few questions and they can start.";
export const SETUP_WELCOME_NEED =
  "Have one thing at hand: an API key from an AI service, or your ChatGPT plan.";
export const SETUP_STEP_COUNT = 6;

export const SETUP_STEPS: {
  id: Exclude<SetupStep, "done">;
  /** The heading of the step: what the person does here. */
  label: string;
  /** Why it is asked, in one or two sentences. */
  detail: string;
}[] = [
  {
    id: "catalog",
    label: "Get the list of AI models",
    detail: "AGEZT downloads which AI services and models there are. It needs no key and happens once.",
  },
  {
    id: "access",
    label: "Protect this console",
    detail: "Whoever opens this page can give your agents orders, so it asks for a password.",
  },
  {
    id: "provider",
    label: "Connect an AI service",
    detail: "Your agents think with a model from a service such as Anthropic or OpenAI.",
  },
  {
    id: "model",
    label: "Choose a model",
    detail: "Every agent uses it, until you give one of them another.",
  },
  {
    id: "routing",
    label: "Choose a stand-in",
    detail: "When your model is busy or down, the next one on the list takes over.",
  },
  {
    id: "telegram",
    label: "Talk to them on Telegram",
    detail: "Your agents can write to you there, and you can answer. You can also do this later.",
  },
];

export const SETUP_STEP_ORDER: SetupStep[] = [
  "catalog",
  "access",
  "provider",
  "model",
  "routing",
  "telegram",
  "done",
];

export const DEFAULT_WEB_PASSWORD = "agezt";

// The one-line "what just happened" the Provider step reports on the last card.
export const SETUP_READY_TEXT = "Your AI service is connected";
export const SETUP_CHATGPT_READY_TEXT = "ChatGPT is connected";
export const SETUP_STORED_READY_TEXT = "Your saved key is in use";
export const SETUP_KEY_SAVED_READY_TEXT = "Your key is saved";
export const SETUP_KEYLESS_READY_TEXT = "Your local service needs no key";

// ── the rules ────────────

const SETUP_CORE_TASKS = ["chat", "plan", "code", "delegate", "verify"];

// providerKeyEnv picks a provider's API-key env var (the keyring target),
// preferring a *_API_KEY / *_KEY / *_TOKEN name. null = keyless (local).
export function providerKeyEnv(p: Pick<SetupProvider, "env">): string | null {
  const envs = p.env || [];
  if (!envs.length) return null;
  return envs.find((e) => /(_API_KEY|_KEY|_TOKEN)$/i.test(e)) || envs[0];
}

// anyCredentialed mirrors the backend's readiness bit. API-key providers set it
// when a key exists; keyless/local providers set it when they are runnable.
export function anyCredentialed(cat: Pick<SetupCatalog, "providers"> | null | undefined): boolean {
  return !!cat?.providers?.some((p) => p.credentialed);
}

// rankProviders surfaces likely choices first: credentialed, then key-backed,
// then keyless/local; a query filters by id/name.
export function rankProviders(providers: SetupProvider[], query: string): SetupProvider[] {
  const q = query.trim().toLowerCase();
  const matched = q
    ? providers.filter((p) => p.id.toLowerCase().includes(q) || (p.name || "").toLowerCase().includes(q))
    : providers;
  return [...matched].sort((a, b) => {
    const score = (p: SetupProvider) => (p.credentialed ? 0 : (p.env?.length ? 1 : 2));
    const d = score(a) - score(b);
    return d !== 0 ? d : a.id.localeCompare(b.id);
  });
}

/** The services most people have a key for. They lead the list, in this order. */
const SETUP_WELL_KNOWN = ["anthropic", "openai", "google", "deepseek", "openrouter", "mistral"];

/**
 * What the wizard offers: the matches of a search, or before one the services that are
 * ready and the well-known ones. The full list is hundreds of names, and a person at
 * their first screen should not start at the letter A of it.
 */
export function setupProviderChoices(
  providers: SetupProvider[],
  query: string,
  limit = 8,
): { shown: SetupProvider[]; total: number } {
  const ranked = rankProviders(providers, query);
  if (query.trim()) return { shown: ranked.slice(0, 40), total: ranked.length };
  const place = (p: SetupProvider) => {
    const at = SETUP_WELL_KNOWN.indexOf(p.id);
    return p.credentialed ? -1 : at < 0 ? SETUP_WELL_KNOWN.length : at;
  };
  // ChatGPT has its own row with a sign-in, so it is offered here only once it is ready.
  const shown = ranked
    .filter((p) => p.id !== "chatgpt" || p.credentialed)
    .sort((a, b) => place(a) - place(b));
  const known = shown.filter((p) => place(p) < SETUP_WELL_KNOWN.length);
  return { shown: (known.length >= 3 ? known : shown).slice(0, limit), total: ranked.length };
}

// setupProviderBadge says which pill a provider row carries: "keyed" when a
// stored credential is active, "local" when it needs no key at all, null for a
// key-backed provider that is not credentialed yet.
export function setupProviderBadge(p: Pick<SetupProvider, "credentialed" | "env">): "keyed" | "local" | null {
  if (p.credentialed) return "keyed";
  if (!providerKeyEnv(p)) return "local";
  return null;
}

export function setupModelChain(primary: string, fallbacks: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [primary, ...fallbacks]) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function setupFallbackCandidates(
  cat: SetupCatalog | null | undefined,
  pickedProviderID: string,
  primaryModelID: string,
  limit = 10,
): SetupFallbackCandidate[] {
  const rows: Array<SetupFallbackCandidate & { rank: number; ordinal: number }> = [];
  let ordinal = 0;
  const seen = new Set<string>();
  for (const p of cat?.providers || []) {
    const local = !providerKeyEnv(p);
    const usable = p.id === pickedProviderID || !!p.credentialed || local;
    if (!usable) continue;
    const rank = p.id === pickedProviderID ? 0 : p.credentialed ? 1 : 2;
    for (const m of p.models || []) {
      const id = (m.id || "").trim();
      if (!id || id === primaryModelID.trim()) continue;
      rows.push({
        id,
        name: m.name,
        provider_id: p.id,
        provider_name: p.name,
        credentialed: p.credentialed,
        rank,
        ordinal: ordinal++,
      });
    }
  }
  return rows
    .sort((a, b) => {
      const rank = a.rank - b.rank;
      return rank !== 0 ? rank : a.ordinal - b.ordinal;
    })
    .filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, limit)
    .map(({ rank: _rank, ordinal: _ordinal, ...c }) => c);
}

export function defaultSetupFallbacks(candidates: SetupFallbackCandidate[], max = 2): string[] {
  return candidates.slice(0, max).map((c) => c.id);
}

export function uniqueSetupChainName(
  existing: Record<string, string[] | null> | null | undefined,
  base = "main",
): string {
  const chains = existing || {};
  if (!(base in chains)) return base;
  for (let i = 2; i < 1000; i++) {
    const name = `${base}-${i}`;
    if (!(name in chains)) return name;
  }
  return `${base}-${Date.now()}`;
}

export function setupTaskSelection(taskTypes: string[] | null | undefined): string[] {
  const available = new Set(taskTypes && taskTypes.length ? taskTypes : SETUP_CORE_TASKS);
  const core = SETUP_CORE_TASKS.filter((t) => available.has(t));
  return core.length ? core : [...available].slice(0, 5);
}

export function mergeSetupTaskRouting(
  existing: Record<string, string[] | null> | null | undefined,
  tasks: string[],
  chainRef: string,
): Record<string, string[]> {
  // The daemon's routing map allows a null chain list per task; the wizard only
  // ever writes chains it owns, so a null entry is dropped rather than carried.
  const next: Record<string, string[]> = {};
  for (const [key, chain] of Object.entries(existing || {})) {
    if (chain) next[key] = chain;
  }
  for (const task of tasks) {
    const key = task.trim();
    if (key) next[key] = [chainRef];
  }
  return next;
}

// ── the step arithmetic the header reads ───────────────────────────────────

// setupStepIndex is the step's zero-based position; "done" sits one past the
// last step (so the progress bar fills completely on the closing card).
export function setupStepIndex(step: SetupStep): number {
  return step === "done" ? SETUP_STEPS.length : Math.max(0, SETUP_STEPS.findIndex((s) => s.id === step));
}

// setupStepNumber is the 1-based number read out as "Step N of 6". The closing
// card never shows a seventh step: it is the last step's number.
export function setupStepNumber(step: SetupStep): number {
  return Math.min(setupStepIndex(step) + 1, SETUP_STEPS.length);
}

// setupStepTitle is the heading: the step's label, or the closing card's title.
export function setupStepTitle(step: SetupStep): string {
  if (step === "done") return "You're ready";
  return SETUP_STEPS[Math.min(setupStepIndex(step), SETUP_STEPS.length - 1)].label;
}

// setupStepDetail is the sentence under the heading.
export function setupStepDetail(step: SetupStep): string {
  if (step === "done") return "Your agents can start.";
  return SETUP_STEPS[Math.min(setupStepIndex(step), SETUP_STEPS.length - 1)].detail;
}

// setupStepProgress is the progress bar's width, in percent of the six steps.
export function setupStepProgress(step: SetupStep): number {
  return Math.min(100, (setupStepIndex(step) / SETUP_STEPS.length) * 100);
}

// setupPreviousStep is the Back button's destination; null on the first step.
export function setupPreviousStep(step: SetupStep): SetupStep | null {
  const at = SETUP_STEP_ORDER.indexOf(step);
  return at <= 0 ? null : SETUP_STEP_ORDER[at - 1];
}

// ── the checks the wizard shows before posting ─────────────────────────────

// setupKeyProblem is the one check on the provider key field: a key-backed
// provider needs a pasted key before Use is honest.
export function setupKeyProblem(raw: string): string | null {
  return raw.trim() ? null : "Paste the key first";
}

// setupPasswordProblem checks the two password fields: both empty is not this
// path (the Keep default button is), a missing first field is an error, and
// the pair must match.
export function setupPasswordProblem(password: string, repeat: string): string | null {
  const pw = password.trim();
  if (!pw) return "Type a password first";
  if (pw !== repeat.trim()) return "The two passwords are not the same";
  return null;
}

// setupTelegramProblem checks the optional Telegram pair: both blank means
// Skip, both filled means Save, and exactly one is the error.
export function setupTelegramProblem(token: string, chat: string): string | null {
  const t = token.trim();
  const c = chat.trim();
  if (!t && !c) return null;
  if (!t || !c) return "Telegram needs both the bot token and your chat ID";
  return null;
}

// setupRoutingProblem is the one check on the Save routing button: a model is
// always picked here (the step only renders with one), and the task mode needs
// at least one task type.
export function setupRoutingProblem(mode: SetupRoutingMode, tasks: string[]): string | null {
  if (mode === "tasks" && tasks.length === 0) return "Choose at least one kind of work, or use only this model";
  return null;
}

// ── the payloads the wizard posts ──────────────────────────────────────────

export function setupProviderConfigBody(providerID: string): { name: string; value: string } {
  return { name: "AGEZT_PROVIDER", value: providerID };
}

export function setupModelConfigBody(modelID: string): { name: string; value: string } {
  return { name: "AGEZT_MODEL", value: modelID };
}

export function setupPasswordConfigBody(password: string): { name: string; value: string } {
  return { name: "AGEZT_WEB_PASSWORD", value: password };
}

export function setupKeyAddBody(
  provider: string,
  env: string,
  value: string,
): { provider: string; env: string; label: string; value: string; active: boolean } {
  return { provider, env, label: "default", value, active: true };
}

export function setupTelegramAccountBodies(
  token: string,
  chat: string,
): Array<{ kind: string; label: string; name: string; value: string }> {
  return [
    { kind: "telegram", label: "", name: "AGEZT_TELEGRAM_TOKEN", value: token },
    { kind: "telegram", label: "", name: "AGEZT_TELEGRAM_CHAT_ID", value: chat },
  ];
}

// setupRoutingPlan builds the two writes the Routing step makes: the named
// chain (and the default pointer when the mode is "default") and — in the
// task mode — the routing map through that chain. A null routingBody means the
// step writes no routing at all.
export function setupRoutingPlan(
  chainsInfo: SetupChainsResp | null,
  routingInfo: SetupRoutingResp | null,
  mode: Exclude<SetupRoutingMode, "simple">,
  modelChain: string[],
  tasks: string[],
): SetupRoutingPlan {
  const chainName = uniqueSetupChainName(chainsInfo?.chains, "main");
  const chains: Record<string, string[] | null> = { ...(chainsInfo?.chains || {}), [chainName]: modelChain };
  const def = mode === "default" ? chainName : chainsInfo?.default || "";
  return {
    chainName,
    chainsBody: { chains, default: def },
    routingBody:
      mode === "tasks"
        ? { chains: mergeSetupTaskRouting(routingInfo?.chains, tasks, `@${chainName}`) }
        : null,
  };
}
