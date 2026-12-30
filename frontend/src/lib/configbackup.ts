// Daemon-config backup (M738): the daemon default identity, prompt-template
// library, and per-task routing chains bundled into one portable file. Complements
// the appearance bundle (M735, which is per-device localStorage): this carries the
// daemon-level defaults without pretending to export every roster agent identity.
// Each section already has its own get/set command; this just bundles + restores them.

import { getJSON, postJSON } from "@/app/api";
import type { PromptsSetRequest } from "@/app/api/types.generated";

// Prompts is the daemon's own prompt item: an object the daemon reads a title
// and a text out of. The daemon's SET endpoint takes objects and ignores every
// field it does not know, so the bundle carries the same shape.
type PromptItem = NonNullable<PromptsSetRequest["prompts"]>[number];

export interface ConfigBundle {
  persona?: string;
  prompts?: PromptItem[];
  chains?: Record<string, string[]>;
}

// parseConfigBundle normalises an imported file into a partial bundle, keeping only
// recognised, well-typed sections (a foreign/garbage file can't partially apply
// junk). Accepts a bare object or a `{config:{…}}` wrapper. Throws on bad JSON or a
// file with no usable section.
export function parseConfigBundle(text: string): ConfigBundle {
  const data = JSON.parse(text);
  const src = data && typeof data.config === "object" && data.config ? data.config : data;
  if (!src || typeof src !== "object" || Array.isArray(src)) {
    throw new Error("expected a config object (or a {config:{…}} wrapper)");
  }
  const out: ConfigBundle = {};
  // persona: any string (including "" — a deliberate "no default identity", restored as-is).
  if (typeof src.persona === "string") out.persona = src.persona;
  // prompts: keep the entries that are objects (the daemon's prompt items);
  // the daemon trims, caps and drops the ones it cannot read.
  if (Array.isArray(src.prompts)) {
    const prompts = src.prompts.filter(
      (e: unknown): e is Record<string, any> => !!e && typeof e === "object" && !Array.isArray(e),
    );
    // An explicitly empty list clears templates. Invalid entries cannot request a clear.
    if (prompts.length || src.prompts.length === 0) out.prompts = prompts;
  }
  // chains: keep only {task: [model strings]} entries with a non-empty chain.
  if (src.chains && typeof src.chains === "object" && !Array.isArray(src.chains)) {
    const chains: Record<string, string[]> = {};
    for (const [task, v] of Object.entries(src.chains)) {
      if (!Array.isArray(v)) continue;
      const models = v.filter((m): m is string => typeof m === "string" && m.trim() !== "").map((m) => m.trim());
      if (task.trim() && models.length) chains[task.trim()] = models;
    }
    if (Object.keys(chains).length) out.chains = chains;
  }
  if (Object.keys(out).length === 0) {
    throw new Error("no valid config sections (persona / prompts / chains) found");
  }
  return out;
}

// fetchConfigBundle gathers the daemon default identity + prompt templates + routing
// into a versioned, wrapped bundle (the shape downloadText writes / parseConfigBundle reads).
export async function fetchConfigBundle(): Promise<{ version: number; config: Required<ConfigBundle> }> {
  const [p, pr, r] = await Promise.all([
    getJSON("/api/persona"),
    getJSON("/api/prompts"),
    getJSON("/api/routing"),
  ]);
  // The daemon's routing map allows a null chain list per task; the bundle
  // carries only the chains that have one.
  const chains: Record<string, string[]> = {};
  for (const [task, list] of Object.entries(r.chains || {})) {
    if (list) chains[task] = list;
  }
  return { version: 1, config: { persona: p.system || "", prompts: (pr.prompts || []).map((x) => ({ title: x.title, text: x.text })), chains } };
}

// applyConfigBundle restores each section a bundle carries via the existing /set
// endpoints, returning the section names it applied (for a confirmation message).
export async function applyConfigBundle(b: ConfigBundle): Promise<string[]> {
  const applied: string[] = [];
  if (b.persona != null) {
    await postJSON("/api/persona/set", { system: b.persona });
    applied.push("default identity");
  }
  if (b.prompts) {
    await postJSON("/api/prompts/set", { prompts: b.prompts });
    applied.push("prompt templates");
  }
  if (b.chains) {
    await postJSON("/api/routing/set", { chains: b.chains });
    applied.push("routing");
  }
  return applied;
}
