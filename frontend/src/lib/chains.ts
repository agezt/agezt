// Named reusable fallback chains (M963). A chain is a named, ordered list of
// model ids the governor tries in turn. Anywhere a model can be picked (agent
// model, per-task routing, chat) the value may instead be a chain REFERENCE —
// the token "@<name>" — which the governor expands to the chain's models at run
// time. Edit a chain in one place and every reference picks up the change.
//
// This module is pure (no fetch/DOM) so the reducer logic is unit-testable; the
// Chains view and ModelPicker fetch /api/chains and call these helpers.

import type {
  ChainsGetResponse,
  ChainsSetResponse,
  RoutingGetResponse,
} from "@/app/api/types.generated";
import { modelHealth, type ModelCatalog, type ModelHealth } from "@/lib/models";

const CHAIN_PREFIX = "@";

// ChainMap is the daemon's chain registry — chain name → ordered model ids.
// The daemon allows a null list for a chain that has none, so the browser
// carries that nullability instead of inventing a non-null promise.
export type ChainMap = RoutingGetResponse["chains"];

// ChainRegistry is the browser's VIEW of the chain map: the daemon's own
// registry is normalised to an object before it leaves the daemon (a nil map
// becomes an empty one), so the browser normalises the null arm away at the
// fetch boundary and works with the map itself.
export type ChainRegistry = NonNullable<ChainMap>;

export type ChainsState = Pick<ChainsGetResponse, "chains" | "default">;

// isChainRef reports whether a model value is actually a "@<name>" reference to
// a named chain rather than a real model id (model ids never start with "@").
export function isChainRef(value: string): boolean {
  return value.startsWith(CHAIN_PREFIX) && value.length > CHAIN_PREFIX.length;
}

// chainName extracts the bare name from a "@<name>" reference ("" if not one).
export function chainName(value: string): string {
  return isChainRef(value) ? value.slice(CHAIN_PREFIX.length) : "";
}

// chainRef builds the "@<name>" token stored as a model value.
export function chainRef(name: string): string {
  return CHAIN_PREFIX + name;
}

// chainLabel renders a model value for display: a chain reference shows as
// "⛓ name (N)" with its model count; a plain id passes through unchanged.
export function chainLabel(value: string, chains: ChainMap): string {
  if (!isChainRef(value)) return value;
  const name = chainName(value);
  const models = chains && Object.hasOwn(chains, name) ? chains[name] : undefined;
  return models && models.length ? `⛓ ${name} (${models.length})` : `⛓ ${name}`;
}

// validateChainName enforces the slug the "@name" token and backend round-trip
// (lower-case letters, digits, dashes; must start alphanumeric). Returns an
// error string or null when valid.
const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
export function validateChainName(name: string): string | null {
  const n = name.trim();
  if (!n) return "A chain needs a name";
  if (!NAME_RE.test(n)) return "Use lower-case letters, digits and dashes, for example fast-cheap";
  return null;
}

// moveItem returns a new array with the item at i swapped by dir (-1 up, 1 down);
// a no-op (same reference) at the edges.
export function moveItem<T>(arr: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (!Number.isInteger(i) || i < 0 || i >= arr.length || j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// removeAt returns a new array without the element at index i.
export function removeAt<T>(arr: T[], i: number): T[] {
  return arr.filter((_, j) => j !== i);
}

// renameChain returns a new chains map with key `from` renamed to `to`,
// preserving its models. No-op when from===to. The default name should be
// re-pointed by the caller if it referenced `from`.
export function renameChain(chains: ChainRegistry, from: string, to: string): ChainRegistry {
  if (from === to || !Object.hasOwn(chains, from) || Object.hasOwn(chains, to)) return chains;
  const next: ChainRegistry = {};
  for (const [k, v] of Object.entries(chains)) next[k === from ? to : k] = v;
  return next;
}

// deleteChain returns a new chains map without `name`.
export function deleteChain(chains: ChainRegistry, name: string): ChainRegistry {
  const next = { ...chains };
  delete next[name];
  return next;
}

// ── Routing page rules (V2-3g-2) ─────────────────────────────────────────────
//
// The Fallback Chains view (`features/workflows/components/Chains.tsx`) and the
// V2 Routing row (`components/v2/connect/chains.tsx`) are two shells over one
// editor. Everything that decides what the editor SHOWS, SENDS or SAYS lives
// here so both shells read one copy: the usage map normaliser and its readers,
// the ordering, the dirty test, the save validation and its toast sentences,
// the default toggle, the model-ladder add/duplicate rule, the health verdict
// and the copy.

/** The Routing page title. */
export const CHAINS_TITLE = "Fallback Chains";

/** The Routing page description. */
export const CHAINS_DESCRIPTION =
  "What your agents try next when a model does not answer.";

/** The empty-state title: no chain defined yet. */
export const CHAINS_EMPTY_TITLE = "No chain yet";

/** The empty-state explanation. */
export const CHAINS_EMPTY_HINT =
  "A chain is a list of models. Choose it where you would choose one model, and when the first does not answer, the next one takes over.";

/** The warning under a chain with no models — it cannot be saved that way. */
export const CHAINS_EMPTY_CHAIN_HINT = "This chain has no model yet. Add one before you save.";

// ChainUsage is what references one chain: the agents and task types that name
// it in their routing, and whether it is the default. The daemon's usage map is
// a free-form object that also carries, under "__dangling__", the sorted names
// referenced but not defined.
export interface ChainUsage {
  agents?: string[];
  tasks?: string[];
  default?: boolean;
}

// ChainUsageMap is the browser's VIEW of the daemon's usage map: the
// "__dangling__" list, or one ChainUsage per known chain.
export type ChainUsageMap = Record<string, ChainUsage | string[]>;

// chainsUsageMap normalises the daemon's nullable usage map at the fetch
// boundary (a null map becomes an empty one), so a reader never tests null.
export function chainsUsageMap(raw: ChainsGetResponse["usage"] | null | undefined): ChainUsageMap {
  return (raw ?? {}) as ChainUsageMap;
}

// chainUsageFor returns one chain's usage entry, or an empty one when the chain
// is unreferenced (or the entry is the "__dangling__" list, not a record).
export function chainUsageFor(usage: ChainUsageMap, name: string): ChainUsage {
  const u = Object.hasOwn(usage, name) ? usage[name] : undefined;
  return u && !Array.isArray(u) ? u : {};
}

// chainsDangling returns the names referenced by agents or task types but not
// defined — the daemon sorts them under "__dangling__".
export function chainsDangling(usage: ChainUsageMap): string[] {
  const d = usage.__dangling__;
  return Array.isArray(d) ? d : [];
}

// chainsDanglingSentence is the banner shown when references point at names
// with no chain — the one sentence that says what they fall through to.
export function chainsDanglingSentence(names: string[]): string {
  const one = names.length === 1;
  const list = names.map((n) => `“${n}”`).join(", ");
  return `${list} ${one ? "is" : "are"} still used somewhere, but ${one ? "there is no such chain" : "there are no such chains"}. That work goes to the default chain. Create ${one ? "it" : "them"} again, or choose another chain there.`;
}

// chainNames returns the chain names in display order (localeCompare).
export function chainNames(chains: ChainRegistry): string[] {
  return Object.keys(chains).sort((a, b) => a.localeCompare(b));
}

// chainsDirty reports whether the draft differs from the saved set — the Save
// button is enabled exactly when this is true.
export function chainsDirty(
  chains: ChainRegistry,
  savedChains: ChainRegistry,
  def: string,
  savedDef: string,
): boolean {
  const names = Object.keys(chains);
  return def !== savedDef || names.length !== Object.keys(savedChains).length ||
    names.some((name) => !Object.hasOwn(savedChains, name) || JSON.stringify(chains[name]) !== JSON.stringify(savedChains[name]));
}

// newChainName finds a free default name for a new chain: "new-chain", then
// "new-chain-2", "new-chain-3", …
export function newChainName(chains: ChainRegistry): string {
  let n = "new-chain";
  for (let i = 2; n in chains; i++) n = `new-chain-${i}`;
  return n;
}

// chainToggleDefault is the star's rule: tapping the default chain clears the
// default; tapping any other chain makes it the default.
export function chainToggleDefault(def: string, name: string): string {
  return def === name ? "" : name;
}

// chainsSaveProblem validates the whole draft before it is sent: every name
// must be a slug, and no chain may be empty. Returns the first problem as the
// toast sentence, or null when the draft may be saved.
export function chainsSaveProblem(chains: ChainRegistry): string | null {
  for (const name of Object.keys(chains)) {
    const bad = validateChainName(name);
    if (bad) return `“${name}”: ${bad}`;
  }
  const empties = Object.keys(chains).filter((n) => !(chains[n] || []).some((id) => id.trim()));
  if (empties.length) return `Add at least one model to: ${empties.join(", ")}`;
  return null;
}

// chainsSaveToast is the toast after `/api/chains/set` answers: an "info"
// notice listing any unknown models when the daemon flagged some, otherwise a
// "success" count of the chains saved.
export function chainsSaveToast(
  r: Pick<ChainsSetResponse, "chain_count" | "unknown_models">,
): { message: string; kind: "success" | "info" } {
  const unknown = r.unknown_models ?? [];
  if (unknown.length) {
    return {
      message: `Saved. ${unknown.length === 1 ? "One model is" : `${unknown.length} models are`} not in the list of models: ${unknown.join(", ")}`,
      kind: "info",
    };
  }
  const n = r.chain_count ?? 0;
  return {
    message: `Saved ${n} chain${n === 1 ? "" : "s"}`,
    kind: "success",
  };
}

// chainHasModel reports whether a model id is already in a chain's ladder.
export function chainHasModel(chains: ChainRegistry, name: string, id: string): boolean {
  return Object.hasOwn(chains, name) && !!chains[name]?.includes(id);
}

// chainWithModel returns a new map with the model id appended to the chain —
// a no-op when the id is empty or already in the ladder.
export function chainWithModel(chains: ChainRegistry, name: string, id: string): ChainRegistry {
  if (!id || chainHasModel(chains, name, id)) return chains;
  const existing = Object.hasOwn(chains, name) ? chains[name] : null;
  return { ...chains, [name]: [...(existing || []), id] };
}

// chainDuplicateModelToast is the info toast when the same model is added to a
// ladder twice.
export function chainDuplicateModelToast(name: string, id: string): string {
  return `${id} is in “${name}” already`;
}

// chainRenameError validates a rename target: the slug rule first, then the
// name collision. Returns the sentence to show, or null when the rename is
// allowed.
export function chainRenameError(chains: ChainRegistry, to: string): string | null {
  const bad = validateChainName(to);
  if (bad) return bad;
  if (Object.hasOwn(chains, to.trim())) return `A chain named “${to}” already exists`;
  return null;
}

// chainRenameTitle is the rename dialog's heading.
export function chainRenameTitle(from: string): string {
  return `Rename “${from}”`;
}

// chainDeleteTitle is the delete dialog's heading.
export function chainDeleteTitle(name: string): string {
  return `Delete “${name}”?`;
}

// chainDeleteMessage says what still references the chain before it is
// deleted, so the operator is not guessing what will break.
export function chainDeleteMessage(name: string, usage: ChainUsage): string {
  const refs: string[] = [];
  if (usage.agents?.length) {
    refs.push(`${chainUsageLabel(usage.agents.length, "agent")} (${usage.agents.join(", ")})`);
  }
  if (usage.tasks?.length) {
    refs.push(`${chainUsageLabel(usage.tasks.length, "task")} (${usage.tasks.join(", ")})`);
  }
  if (usage.default) refs.push("everything that names no chain");
  return refs.length
    ? `It is still used by ${refs.join(" and ")}. That work goes to ${usage.default ? "the default model" : "the default chain, or to the default model"}.`
    : `Nothing uses it. What asks for it later goes to the default chain, or to the default model.`;
}

// chainUsageLabel is the "N agent(s)" / "N task(s)" badge text.
export function chainUsageLabel(count: number, kind: "agent" | "task"): string {
  if (kind === "task") return `${count} kind${count === 1 ? "" : "s"} of work`;
  return `${count} ${kind}${count === 1 ? "" : "s"}`;
}

/** Who works with a chain, as one line. The two titles below name them. */
export function chainUsedBy(usage: ChainUsage): string {
  const agents = usage.agents?.length ?? 0;
  const tasks = usage.tasks?.length ?? 0;
  const by = [
    agents > 0 && `by ${chainUsageLabel(agents, "agent")}`,
    tasks > 0 && `for ${chainUsageLabel(tasks, "task")}`,
  ].filter(Boolean);
  return by.length ? `Used ${by.join(" and ")}` : "Not used yet";
}

export function chainAgentsTitle(agents: string[]): string {
  return `Agents: ${agents.join(", ")}`;
}

export function chainTasksTitle(tasks: string[]): string {
  return `Kinds of work: ${tasks.join(", ")}`;
}

// ChainHealth is the one verdict drawn for a ladder against the catalog:
// "ok" — the primary runs (or the catalog is unread); "primary" — the primary
// cannot run but a later model can; "all" — no model in the chain has a keyed
// provider.
export type ChainHealth = "ok" | "primary" | "all";

// chainHealth resolves a ladder against the catalog. Without a catalog the
// verdict is "ok": health is best-effort and a missing catalog hides the
// warnings rather than inventing them.
export function chainHealth(
  cat: ModelCatalog | null | undefined,
  models: string[],
): ChainHealth {
  if (!cat || models.length === 0) return "ok";
  if (models.every((m) => modelHealth(cat, m) !== "ok")) return "all";
  if (modelHealth(cat, models[0]) !== "ok") return "primary";
  return "ok";
}

// chainHealthWarning is the warning sentence for a verdict, or null when there
// is nothing to warn about.
export function chainHealthWarning(health: ChainHealth): string | null {
  if (health === "all") {
    return "None of these models can run now, so work with this chain goes to the default model.";
  }
  if (health === "primary") {
    return "The first model cannot run now, so the next one is used from the start.";
  }
  return null;
}

// chainModelHealthLabel is the short badge word for one model's health in the
// ladder — null when the model can run, so no badge is drawn.
export function chainModelHealthLabel(health: ModelHealth): string | null {
  if (health === "ok") return null;
  return health === "nokey" ? "No key" : "Not in the list";
}

// chainModelHealthTitle explains a model's health on hover.
export function chainModelHealthTitle(health: ModelHealth): string {
  if (health === "ok") return "This model can run";
  if (health === "nokey") return "Add a key for its service in Models & Keys";
  return "No service in the list has a model with this ID";
}
