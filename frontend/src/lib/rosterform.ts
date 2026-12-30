// The roster form's rules — the wire shape, the draft, and the three derivations
// the form draws with.
//
// WHY THIS EXISTS
//
// V2-3e-6b gives the Fleet section its Roster FORM: one Radix dialog both
// shells open, the way `roster-dialogs.tsx` is one pair of dialogs both shells
// open. `src/boundaries.test.ts` holds R2 — `components/` and `lib/` may not
// import a feature — so the form's rules cannot stay in
// `features/agents/components/roster/form.tsx` where they were written.
//
// WHAT MOVED HERE
//
// `profileFields` is the whole rule: the thirty-odd form fields in, the
// daemon's `profile` payload out, or the sentence that says which field is
// wrong. It is pure, it is unit-tested, and both shells must send the SAME
// payload — a form that builds the wire shape twice is a form that can drift
// from the daemon's contract in one of them.
//
// `agentFormDraft` is the other half: the profile in, the form's own text
// fields out. The legacy form seeded a `useState` from the profile inline, so
// the mapping from the daemon's arrays to the operator's textareas lived
// nowhere — and a V2 form that seeded itself differently would show an
// operator a different agent than the legacy one does.
//
// `rosterFormInput` closes the loop: the draft in, `profileFields`'s argument
// out. The legacy file wrote that thirty-field argument TWICE, once in
// `NewAgentForm` and once in `EditAgentForm`, and the two copies had already
// drifted in what they defaulted — which is how a third copy would have
// started. The defaults below are the legacy ones, exactly: a field the
// operator never touched stays the daemon's default rather than becoming a
// value the form invented.
//
// THREE DERIVATIONS WERE WRITTEN TWICE
//
// The lifecycle answer, the tasklist and the section counts were computed in
// two places in the legacy file: once for the PREVIEW the form draws as the
// operator types, and once again inside `profileFields` for the payload. Two
// copies of "a persistent agent with a cycle cap is a cycling agent" is two
// places to be wrong, and the preview is what the operator reads before
// agreeing. Each is one function here.
//
// WHY NO NAMED TYPE
//
// The thirty-field argument is written INLINE, as the legacy signature was,
// and the tasklist and count answers with it. The lifecycle answer is the
// exception, and the reason is the rule itself: it IS the daemon's own
// `AgentLifecycle`, so it is named as one rather than re-spelled.
// `src/app/api/viewrows.ratchet.test.ts`
// and `src/app/api/payloadtypes.ratchet.test.ts` read every hand-written
// `type X {` / `interface X {` declaration and hold one that names three or
// more of a daemon row's fields to the daemon's own vocabulary. A named
// `AgentFormInput` would carry seven of `AgentListResponseProfilesItem`'s
// field names (`name`, `soul`, `instructions`, `model`, `fallbacks`,
// `workdir`, `description`) under the browser's own `string` types, and the
// ratchet would be right to call it a second contract: the form's TEXT fields
// are not the daemon's row, and a declaration that says they are is one the
// daemon can rename out from under it. Inline keeps the signature readable
// and the two vocabularies apart — and `profileFields(rosterFormInput(draft))`
// is the compile-time check that every field is still mapped.
//
// WHAT IS NOT HERE
//
// Nothing here reads, writes or renders. The catalog read, the two writes
// (`/api/agents/add`, `/api/agents/edit`) and the dialog itself are
// `components/v2/fleet/roster-form.tsx`; the slug rule, the dollar
// conversion and the CSV split are `lib/agentshared.ts`; the task-contract
// sentence is `lib/rosterpassports.ts`.
import { isChainRef } from "@/lib/chains";
import {
  splitCsv,
  usdToMc,
  type AgentLifecycle,
  type AgentProfile,
  type AgentTask,
} from "@/lib/agentshared";

/** A whole number the operator typed, or the sentence that says it is not one. */
function nonNegativeInt(s: string, label: string): number | string {
  const t = s.trim();
  if (t === "") return 0;
  const n = Number(t);
  if (!Number.isSafeInteger(n) || n < 0) return `${label} must be a non-negative integer`;
  return n;
}

/** One entry per non-blank line — the shape three textareas are read in. */
function lines(s: string): string[] {
  return s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** `KEY=value` per line into the map the daemon stores; a bare line is a key with "". */
function configMap(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of s.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const eq = line.indexOf("=");
    if (eq < 0) {
      out[line] = "";
      continue;
    }
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

/** The map back into the text the operator edits — sorted, so a save is a diff of meaning. */
function configText(m?: Record<string, string>): string {
  if (!m) return "";
  return Object.entries(m)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

/** One task per line, tagged with the scope the textarea stands for. */
function taskLines(s: string, scope: "cycle" | "total"): AgentTask[] {
  return lines(s).map((title) => ({ title, scope, status: "todo" }));
}

/** The scope's tasks back into text; a retired task is history, not an editable line. */
function tasksText(tasks: AgentTask[] | undefined, scope: "cycle" | "total"): string {
  return (tasks || [])
    .filter((t) => (t.scope || "total") === scope && t.status !== "retired")
    .map((t) => t.title)
    .join("\n");
}

/**
 * The lifecycle the daemon will actually run.
 *
 * A persistent agent with a cycle cap IS a cycling agent — the cap is the
 * operator's whole sentence, and the mode they left on "persistent" is the
 * default they never touched. This is the one place that reads it, and both
 * the payload and the preview ask it.
 */
function effectiveLifecycleMode(mode: string, maxCycles: number): string {
  const m = mode.trim() || "persistent";
  return m === "persistent" && maxCycles > 0 ? "cycle" : m;
}

/** The lifecycle object the daemon stores, from a mode the operator chose and a cap. */
function lifecycleShape(mode: string, maxCycles: number): AgentLifecycle {
  const effective = effectiveLifecycleMode(mode, maxCycles);
  return {
    mode: effective,
    retire_on_complete: effective === "retire_on_complete",
    max_cycles: maxCycles,
  };
}

/**
 * The cycle cap a draft's TEXT means, for a preview that must not refuse to
 * draw while the operator is still typing. `profileFields` is the strict
 * reader — it answers with a sentence when the text is not a whole number —
 * and this is the forgiving one the live preview reads.
 */
function draftCycles(text: string): number {
  const n = nonNegativeInt(text || "", "max cycles");
  return typeof n === "number" ? n : 0;
}

/**
 * The lifecycle a draft is offering, in the daemon's own shape — what the task
 * contract preview is built from, and the same object `profileFields` writes
 * when the operator saves.
 *
 * The return type is the daemon's OWN `AgentLifecycle`, not a second shape
 * written here: the answer IS a lifecycle the daemon can store, and naming it
 * as one means a field the daemon drops breaks this file at compile time
 * instead of leaving a preview that promises it.
 */
export function rosterDraftLifecycle(draft: Record<string, string>): AgentLifecycle {
  return lifecycleShape(draft.lifecycleMode || "persistent", draftCycles(draft.lifecycleMaxCycles));
}

/**
 * The tasklist a draft is offering: every-cycle tasks first, then the total
 * list, each line its own task.
 */
export function rosterDraftTasklist(draft: Record<string, string>): AgentTask[] {
  return [...taskLines(draft.cycleTasks || "", "cycle"), ...taskLines(draft.totalTasks || "", "total")];
}

/**
 * How many of each thing the draft holds — the numbers the form's section
 * summaries print ("3 allow · 1 deny", "2 cycle · 5 total").
 *
 * The counts are the parsers' own answers rather than a second rule trying to
 * agree with them: a summary that counted differently from the payload would
 * tell the operator a number the save does not honour.
 */
export function rosterFormCounts(draft: Record<string, string>): {
  instructions: number;
  allow: number;
  deny: number;
  overrides: number;
  cycleTasks: number;
  totalTasks: number;
} {
  return {
    instructions: lines(draft.instructions || "").length,
    allow: splitCsv(draft.toolAllow || "").length,
    deny: splitCsv(draft.toolDeny || "").length,
    overrides: Object.keys(configMap(draft.configOverrides || "")).length,
    cycleTasks: lines(draft.cycleTasks || "").length,
    totalTasks: lines(draft.totalTasks || "").length,
  };
}

/**
 * A profile in, the form's own text fields out.
 *
 * Every array becomes text the operator can edit, every number becomes the
 * text they typed, and a field the daemon did not send becomes "" rather than
 * `undefined` — an input whose value is `undefined` is an input React calls
 * uncontrolled, and a controlled one that goes uncontrolled stops answering
 * the keyboard.
 */
export function agentFormDraft(profile: AgentProfile): Record<string, string> {
  return {
    name: profile.name || "",
    soul: profile.soul || "",
    instructions: (profile.instructions || []).join("\n"),
    model: profile.model || "",
    fallbacks: (profile.fallbacks || []).join(", "),
    taskType: profile.task_type || "",
    maxCost: profile.max_cost_mc ? String(profile.max_cost_mc / 1e9) : "",
    maxDaily: profile.max_daily_mc ? String(profile.max_daily_mc / 1e9) : "",
    memoryScope: profile.memory_scope || "",
    workdir: profile.workdir || "",
    ownerAgent: profile.owner_agent || "",
    parentAgent: profile.parent_agent || "",
    directCallable: profile.direct_callable === false ? "false" : "true",
    retryAttempts: profile.retry_policy?.max_attempts ? String(profile.retry_policy.max_attempts) : "",
    retryBackoff: profile.retry_policy?.backoff || "exponential",
    retryBaseDelay: profile.retry_policy?.base_delay_sec ? String(profile.retry_policy.base_delay_sec) : "",
    retryMaxDelay: profile.retry_policy?.max_delay_sec ? String(profile.retry_policy.max_delay_sec) : "",
    retryOn: (profile.retry_policy?.retry_on || []).join(", "),
    healthDoctor: profile.health_policy?.doctor_agent || "",
    healthFailureThreshold: profile.health_policy?.failure_threshold ? String(profile.health_policy.failure_threshold) : "",
    selfRepairEnabled: profile.self_repair?.enabled ? "true" : "false",
    selfRepairAttempts: profile.self_repair?.max_attempts ? String(profile.self_repair.max_attempts) : "",
    selfRepairEscalate: profile.self_repair?.escalate_to || "",
    trustCeiling: profile.trust_ceiling || "L4",
    toolAllow: (profile.tool_allow || []).join(", "),
    toolDeny: (profile.tool_deny || []).join(", "),
    configOverrides: configText(profile.config_overrides),
    lifecycleMode: profile.lifecycle?.mode || (profile.lifecycle?.retire_on_complete ? "retire_on_complete" : "persistent"),
    lifecycleMaxCycles: profile.lifecycle?.max_cycles ? String(profile.lifecycle.max_cycles) : "",
    cycleTasks: tasksText(profile.tasklist, "cycle"),
    totalTasks: tasksText(profile.tasklist, "total"),
    description: profile.description || "",
  };
}

/**
 * The draft in, `profileFields`'s argument out — the one mapping both shells
 * save through.
 *
 * The four defaults are the legacy form's, and each one is a decision:
 *
 *   - `lifecycleMode` and `selfRepairEnabled` stay BLANK when the operator
 *     never chose. `profileFields` writes `lifecycle` only when the mode or
 *     the cap is set, so a new agent that was never given a lifecycle sends
 *     none and the daemon applies its own default. Defaulting them here to
 *     `"persistent"` / `"false"` would write a lifecycle onto EVERY new agent
 *     — a behaviour change, and one nobody would notice until a daemon default
 *     moved.
 *   - `directCallable` and `trustCeiling` are defaulted, because the daemon's
 *     payload always carries them: a blank would be a value the form invented.
 *
 * The return type is deliberately INFERRED rather than declared — see the
 * header. `profileFields(rosterFormInput(draft))` is the compile-time check
 * that all thirty fields are still mapped: drop one here and the call stops
 * compiling, which a declared type would only have caught if it were written
 * twice.
 */
export function rosterFormInput(draft: Record<string, string>) {
  return {
    name: draft.name || "",
    soul: draft.soul || "",
    instructions: draft.instructions || "",
    model: draft.model || "",
    fallbacks: draft.fallbacks || "",
    taskType: draft.taskType || "",
    maxCost: draft.maxCost || "",
    maxDaily: draft.maxDaily || "",
    memoryScope: draft.memoryScope || "",
    workdir: draft.workdir || "",
    ownerAgent: draft.ownerAgent || "",
    parentAgent: draft.parentAgent || "",
    directCallable: draft.directCallable || "true",
    retryAttempts: draft.retryAttempts || "",
    retryBackoff: draft.retryBackoff || "",
    retryBaseDelay: draft.retryBaseDelay || "",
    retryMaxDelay: draft.retryMaxDelay || "",
    retryOn: draft.retryOn || "",
    healthDoctor: draft.healthDoctor || "",
    healthFailureThreshold: draft.healthFailureThreshold || "",
    selfRepairEnabled: draft.selfRepairEnabled || "",
    selfRepairAttempts: draft.selfRepairAttempts || "",
    selfRepairEscalate: draft.selfRepairEscalate || "",
    trustCeiling: draft.trustCeiling || "L4",
    toolAllow: draft.toolAllow || "",
    toolDeny: draft.toolDeny || "",
    configOverrides: draft.configOverrides || "",
    lifecycleMode: draft.lifecycleMode || "",
    lifecycleMaxCycles: draft.lifecycleMaxCycles || "",
    cycleTasks: draft.cycleTasks || "",
    totalTasks: draft.totalTasks || "",
    description: draft.description || "",
  };
}

/**
 * The form's fields in, the daemon's `profile` payload out — or the sentence
 * that says which field is wrong.
 *
 * A field the operator left blank is the daemon's default, so it is not sent:
 * `max cost` blank is "no cap", `memory scope` blank is "the slug", and a
 * policy the operator never touched is not written at all. The three policies
 * are the exception — they are written whenever ANY of their fields is set, so
 * a half-filled retry policy is the one the operator meant.
 */
export function profileFields(f: {
  name: string;
  soul: string;
  instructions: string;
  model: string;
  fallbacks: string;
  taskType: string;
  maxCost: string;
  maxDaily: string;
  memoryScope: string;
  workdir: string;
  ownerAgent: string;
  parentAgent: string;
  directCallable: string;
  retryAttempts: string;
  retryBackoff: string;
  retryBaseDelay: string;
  retryMaxDelay: string;
  retryOn?: string;
  healthDoctor: string;
  healthFailureThreshold: string;
  selfRepairEnabled: string;
  selfRepairAttempts: string;
  selfRepairEscalate: string;
  trustCeiling: string;
  toolAllow: string;
  toolDeny: string;
  configOverrides: string;
  lifecycleMode: string;
  lifecycleMaxCycles: string;
  cycleTasks: string;
  totalTasks: string;
  description: string;
}): Record<string, unknown> | string {
  const mc = usdToMc(f.maxCost);
  if (mc === null) return "max cost must be a dollar amount like 0.50";
  const dailyMc = usdToMc(f.maxDaily);
  if (dailyMc === null) return "max daily must be a dollar amount like 5.00";
  const retryAttempts = nonNegativeInt(f.retryAttempts, "retry attempts");
  if (typeof retryAttempts === "string") return retryAttempts;
  const retryBaseDelay = nonNegativeInt(f.retryBaseDelay, "retry base delay");
  if (typeof retryBaseDelay === "string") return retryBaseDelay;
  const retryMaxDelay = nonNegativeInt(f.retryMaxDelay, "retry max delay");
  if (typeof retryMaxDelay === "string") return retryMaxDelay;
  const healthFailureThreshold = nonNegativeInt(f.healthFailureThreshold, "health failure threshold");
  if (typeof healthFailureThreshold === "string") return healthFailureThreshold;
  const selfRepairAttempts = nonNegativeInt(f.selfRepairAttempts, "self-repair attempts");
  if (typeof selfRepairAttempts === "string") return selfRepairAttempts;
  const lifecycleMaxCycles = nonNegativeInt(f.lifecycleMaxCycles, "max cycles");
  if (typeof lifecycleMaxCycles === "string") return lifecycleMaxCycles;
  if (f.directCallable === "false" && !f.ownerAgent.trim() && !f.parentAgent.trim()) {
    return "managed sub-agent needs an owner or parent agent";
  }
  const p: Record<string, unknown> = {
    name: f.name.trim(),
    soul: f.soul.trim(),
    instructions: lines(f.instructions),
    model: f.model.trim(),
    task_type: f.taskType.trim(),
    max_cost_mc: mc,
    max_daily_mc: dailyMc,
    memory_scope: f.memoryScope.trim(),
    workdir: f.workdir.trim(),
    owner_agent: f.ownerAgent.trim(),
    parent_agent: f.parentAgent.trim(),
    direct_callable: f.directCallable !== "false",
    description: f.description.trim(),
    trust_ceiling: f.trustCeiling.trim(),
    tool_allow: splitCsv(f.toolAllow),
    tool_deny: splitCsv(f.toolDeny),
    config_overrides: configMap(f.configOverrides),
  };
  const tasklist = [
    ...taskLines(f.cycleTasks, "cycle"),
    ...taskLines(f.totalTasks, "total"),
  ];
  if (tasklist.length > 0) p.tasklist = tasklist;
  if (f.lifecycleMode.trim() || lifecycleMaxCycles) {
    p.lifecycle = lifecycleShape(f.lifecycleMode, lifecycleMaxCycles);
  }
  const retryOn = splitCsv(f.retryOn || "");
  if (retryAttempts || retryBaseDelay || retryMaxDelay || f.retryBackoff.trim() || retryOn.length > 0) {
    p.retry_policy = {
      max_attempts: retryAttempts,
      backoff: f.retryBackoff.trim() || "exponential",
      base_delay_sec: retryBaseDelay,
      max_delay_sec: retryMaxDelay,
      retry_on: retryOn,
    };
  }
  if (f.healthDoctor.trim() || healthFailureThreshold) {
    p.health_policy = {
      doctor_agent: f.healthDoctor.trim(),
      failure_threshold: healthFailureThreshold,
    };
  }
  if (f.selfRepairEnabled === "true" || selfRepairAttempts || f.selfRepairEscalate.trim()) {
    p.self_repair = {
      enabled: f.selfRepairEnabled === "true",
      max_attempts: selfRepairAttempts,
      escalate_to: f.selfRepairEscalate.trim(),
    };
  }
  // A "@chain" model is self-contained — its fallback ladder lives in the chain,
  // so per-agent fallbacks are ignored (and the form hides the field).
  if (!isChainRef(p.model as string)) {
    const fb = f.fallbacks
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    if (fb.length > 0) p.fallbacks = fb;
  }
  return p;
}
