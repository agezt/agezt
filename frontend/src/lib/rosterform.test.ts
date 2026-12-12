// The roster form's rules — the wire shape, the draft, and the three
// derivations the form draws with.
//
// WHY THIS FILE EXISTS
//
// V2-3e-6b moves `profileFields` out of
// `features/agents/components/roster/form.tsx` into `lib/rosterform.ts`, and
// the six pure witnesses that pinned it moved with it. They were the only
// thing standing between a thirty-field payload and a silent drift: the form
// itself is a wall of text inputs, and a test that renders it proves the
// inputs exist, not that the payload means what the daemon expects.
//
// THE INVARIANT THIS FILE ADDS
//
// The legacy form computed the lifecycle answer, the tasklist and the section
// counts TWICE — once for the preview the operator reads before agreeing, and
// once again inside `profileFields` for the payload. A preview that disagrees
// with the payload is the worst kind of bug this form can have: the operator
// is shown one contract and the daemon is sent another. So the new witnesses
// below do not test the three derivations on their own — they assert each one
// is EQUAL to what `profileFields` writes for the same draft. One rule, two
// readers, one answer.
import { describe, expect, it } from "vitest";
import {
  agentFormDraft,
  profileFields,
  rosterDraftLifecycle,
  rosterDraftTasklist,
  rosterFormCounts,
  rosterFormInput,
} from "@/lib/rosterform";
import type { AgentProfile } from "@/lib/agentshared";

/** A draft with every field the operator can leave alone left alone. */
function draft(overrides: Record<string, string> = {}): Record<string, string> {
  return { ...overrides };
}

/** The payload for a draft, asserting it is one — the error arm is not silent. */
function payload(d: Record<string, string>): Record<string, unknown> {
  const out = profileFields(rosterFormInput(d));
  if (typeof out === "string") throw new Error(`profileFields refused the draft: ${out}`);
  return out;
}

// ───────────────────────── the six that moved ──────────────────────────────
//
// These are the witnesses `features/agents/components/Roster.test.tsx` carried
// under `describe("NewAgentForm")`, moved here with the rule they pin. Their
// bodies are unchanged: a moved test that was also rewritten would prove
// nothing about the move.

describe("profileFields", () => {
  it("profileFields maps model + fallbacks, and treats a @chain model as self-contained", () => {
    const base = {
      name: "",
      soul: "",
      instructions: "",
      taskType: "",
      maxCost: "",
      maxDaily: "",
      memoryScope: "",
      workdir: "",
      ownerAgent: "",
      parentAgent: "",
      directCallable: "true",
      retryAttempts: "",
      retryBackoff: "",
      retryBaseDelay: "",
      retryMaxDelay: "",
      healthDoctor: "",
      healthFailureThreshold: "",
      selfRepairEnabled: "",
      selfRepairAttempts: "",
      selfRepairEscalate: "",
      trustCeiling: "L4",
      toolAllow: "",
      toolDeny: "",
      configOverrides: "",
      lifecycleMode: "",
      lifecycleMaxCycles: "",
      cycleTasks: "",
      totalTasks: "",
      description: "",
    };
    // Plain model: fallbacks flow through as a trimmed list.
    const plain = profileFields({ ...base, model: "m-1", fallbacks: "m2, m3" });
    expect(plain).toMatchObject({ model: "m-1", fallbacks: ["m2", "m3"] });
    // Chain reference: model is the @ref and fallbacks are dropped (the chain
    // carries its own ladder).
    const chain = profileFields({ ...base, model: "@fast", fallbacks: "m2, m3" }) as Record<string, unknown>;
    expect(chain.model).toBe("@fast");
    expect(chain.fallbacks).toBeUndefined();
  });

  it("profileFields carries agent hierarchy and direct-call policy", () => {
    const out = profileFields({
      name: "",
      soul: "",
      instructions: "",
      model: "",
      fallbacks: "",
      taskType: "",
      maxCost: "",
      maxDaily: "",
      memoryScope: "",
      workdir: "",
      ownerAgent: "lead",
      parentAgent: "lead",
      directCallable: "false",
      retryAttempts: "",
      retryBackoff: "",
      retryBaseDelay: "",
      retryMaxDelay: "",
      healthDoctor: "",
      healthFailureThreshold: "",
      selfRepairEnabled: "",
      selfRepairAttempts: "",
      selfRepairEscalate: "",
      trustCeiling: "L4",
      toolAllow: "",
      toolDeny: "",
      configOverrides: "",
      lifecycleMode: "",
      lifecycleMaxCycles: "",
      cycleTasks: "",
      totalTasks: "",
      description: "",
    }) as Record<string, unknown>;
    expect(out).toMatchObject({ owner_agent: "lead", parent_agent: "lead", direct_callable: false });
  });

  it("profileFields rejects unmanaged managed subagents", () => {
    const out = profileFields({
      name: "",
      soul: "",
      instructions: "",
      model: "",
      fallbacks: "",
      taskType: "",
      maxCost: "",
      maxDaily: "",
      memoryScope: "",
      workdir: "",
      ownerAgent: "",
      parentAgent: "",
      directCallable: "false",
      retryAttempts: "",
      retryBackoff: "",
      retryBaseDelay: "",
      retryMaxDelay: "",
      healthDoctor: "",
      healthFailureThreshold: "",
      selfRepairEnabled: "",
      selfRepairAttempts: "",
      selfRepairEscalate: "",
      trustCeiling: "L4",
      toolAllow: "",
      toolDeny: "",
      configOverrides: "",
      lifecycleMode: "",
      lifecycleMaxCycles: "",
      cycleTasks: "",
      totalTasks: "",
      description: "",
    });
    expect(out).toBe("managed sub-agent needs an owner or parent agent");
  });

  it("profileFields carries retry, health, and self-repair policies", () => {
    const out = profileFields({
      name: "",
      soul: "",
      instructions: "",
      model: "",
      fallbacks: "",
      taskType: "",
      maxCost: "",
      maxDaily: "",
      memoryScope: "",
      workdir: "",
      ownerAgent: "",
      parentAgent: "",
      directCallable: "true",
      retryAttempts: "3",
      retryBackoff: "exponential",
      retryBaseDelay: "30",
      retryMaxDelay: "300",
      retryOn: "error, timeout",
      healthDoctor: "guardian-doctor",
      healthFailureThreshold: "5",
      selfRepairEnabled: "true",
      selfRepairAttempts: "2",
      selfRepairEscalate: "lead",
      trustCeiling: "L4",
      toolAllow: "",
      toolDeny: "",
      configOverrides: "",
      lifecycleMode: "",
      lifecycleMaxCycles: "",
      cycleTasks: "",
      totalTasks: "",
      description: "",
    }) as Record<string, unknown>;
    expect(out).toMatchObject({
      retry_policy: { max_attempts: 3, backoff: "exponential", base_delay_sec: 30, max_delay_sec: 300, retry_on: ["error", "timeout"] },
      health_policy: { doctor_agent: "guardian-doctor", failure_threshold: 5 },
      self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
    });
  });

  it("profileFields carries instructions, lifecycle, and task lists", () => {
    const out = profileFields({
      name: "",
      soul: "",
      instructions: "Stay quiet\nReport changes only",
      model: "",
      fallbacks: "",
      taskType: "",
      maxCost: "",
      maxDaily: "",
      memoryScope: "",
      workdir: "",
      ownerAgent: "",
      parentAgent: "",
      directCallable: "true",
      retryAttempts: "",
      retryBackoff: "",
      retryBaseDelay: "",
      retryMaxDelay: "",
      healthDoctor: "",
      healthFailureThreshold: "",
      selfRepairEnabled: "",
      selfRepairAttempts: "",
      selfRepairEscalate: "",
      trustCeiling: "L4",
      toolAllow: "",
      toolDeny: "",
      configOverrides: "",
      lifecycleMode: "cycle",
      lifecycleMaxCycles: "12",
      cycleTasks: "check inbox",
      totalTasks: "finish migration",
      description: "",
    }) as Record<string, unknown>;
    expect(out).toMatchObject({
      instructions: ["Stay quiet", "Report changes only"],
      lifecycle: { mode: "cycle", retire_on_complete: false, max_cycles: 12 },
      tasklist: [
        { title: "check inbox", scope: "cycle", status: "todo" },
        { title: "finish migration", scope: "total", status: "todo" },
      ],
    });
  });

  it("profileFields carries tool permissions and trust ceiling", () => {
    const out = profileFields({
      name: "",
      soul: "",
      instructions: "",
      model: "",
      fallbacks: "",
      taskType: "",
      maxCost: "",
      maxDaily: "",
      memoryScope: "",
      workdir: "",
      ownerAgent: "",
      parentAgent: "",
      directCallable: "true",
      retryAttempts: "",
      retryBackoff: "",
      retryBaseDelay: "",
      retryMaxDelay: "",
      healthDoctor: "",
      healthFailureThreshold: "",
      selfRepairEnabled: "",
      selfRepairAttempts: "",
      selfRepairEscalate: "",
      trustCeiling: "L2",
      toolAllow: "shell, memory, SHELL",
      toolDeny: "notify, NOTIFY",
      configOverrides: "AGEZT_X_MODE=agent-only",
      lifecycleMode: "",
      lifecycleMaxCycles: "",
      cycleTasks: "",
      totalTasks: "",
      description: "",
    }) as Record<string, unknown>;
    expect(out).toMatchObject({
      trust_ceiling: "L2",
      tool_allow: ["shell", "memory"],
      tool_deny: ["notify"],
      config_overrides: { AGEZT_X_MODE: "agent-only" },
    });
  });
});

// ───────────────────── the refusals the form draws ─────────────────────────
//
// Each sentence is the form's own error text. A payload builder that accepted
// a value the daemon will reject would turn a readable sentence into a 400 the
// operator cannot act on.

describe("profileFields refuses what the daemon would reject", () => {
  it("names the field that is not a dollar amount", () => {
    expect(profileFields(rosterFormInput(draft({ maxCost: "lots" })))).toBe(
      "max cost must be a dollar amount like 0.50",
    );
    expect(profileFields(rosterFormInput(draft({ maxDaily: "-1" })))).toBe(
      "max daily must be a dollar amount like 5.00",
    );
    // A blank cap is NO cap, not an error — and zero microcents, not null.
    expect(payload(draft()).max_cost_mc).toBe(0);
    expect(payload(draft({ maxCost: "$0.50" })).max_cost_mc).toBe(500_000_000);
  });

  it("names the field that is not a whole non-negative number", () => {
    for (const [key, label] of [
      ["retryAttempts", "retry attempts"],
      ["retryBaseDelay", "retry base delay"],
      ["retryMaxDelay", "retry max delay"],
      ["healthFailureThreshold", "health failure threshold"],
      ["selfRepairAttempts", "self-repair attempts"],
      ["lifecycleMaxCycles", "max cycles"],
    ] as const) {
      expect(profileFields(rosterFormInput(draft({ [key]: "1.5" })))).toBe(`${label} must be a non-negative integer`);
      expect(profileFields(rosterFormInput(draft({ [key]: "-1" })))).toBe(`${label} must be a non-negative integer`);
      expect(profileFields(rosterFormInput(draft({ [key]: "  " })))).not.toBe(`${label} must be a non-negative integer`);
    }
    // A blank is zero, and zero is a value the daemon accepts.
    expect(payload(draft()).retry_policy).toBeUndefined();
  });

  it("writes no policy the operator never touched", () => {
    const out = payload(draft());
    expect(out.lifecycle).toBeUndefined();
    expect(out.retry_policy).toBeUndefined();
    expect(out.health_policy).toBeUndefined();
    expect(out.self_repair).toBeUndefined();
    expect(out.tasklist).toBeUndefined();
    expect(out.fallbacks).toBeUndefined();
  });

  it("writes a half-filled policy, because a half-filled policy is the one meant", () => {
    // Only the doctor is named — the threshold is still blank, and the policy
    // is written anyway with a zero threshold.
    expect(payload(draft({ healthDoctor: "guardian-doctor" })).health_policy).toEqual({
      doctor_agent: "guardian-doctor",
      failure_threshold: 0,
    });
    // Only the escalate target is named — self-repair is written, disabled.
    expect(payload(draft({ selfRepairEscalate: "lead" })).self_repair).toEqual({
      enabled: false,
      max_attempts: 0,
      escalate_to: "lead",
    });
    // A retry-on list alone is a retry policy, with the daemon's own backoff.
    expect(payload(draft({ retryOn: "timeout" })).retry_policy).toEqual({
      max_attempts: 0,
      backoff: "exponential",
      base_delay_sec: 0,
      max_delay_sec: 0,
      retry_on: ["timeout"],
    });
  });

  it("reads a bare override line as a key with no value", () => {
    expect(payload(draft({ configOverrides: "BARE\n  \nA=1\n B = two " })).config_overrides).toEqual({
      BARE: "",
      A: "1",
      B: "two",
    });
  });
});

// ─────────────────────── the draft, profile → text ─────────────────────────

describe("agentFormDraft", () => {
  /** One identity carrying something in every field the form can seed. */
  const PROFILE: AgentProfile = {
    slug: "researcher",
    name: "Researcher",
    soul: "You dig deep.",
    instructions: ["Stay quiet", "Report changes only"],
    model: "gpt-5",
    fallbacks: ["m2", "m3"],
    task_type: "research",
    max_cost_mc: 500_000_000,
    max_daily_mc: 5_000_000_000,
    memory_scope: "project",
    workdir: "research",
    owner_agent: "lead",
    parent_agent: "boss",
    direct_callable: false,
    retry_policy: { max_attempts: 3, backoff: "fixed", base_delay_sec: 30, max_delay_sec: 300, retry_on: ["error"] },
    health_policy: { doctor_agent: "guardian-doctor", failure_threshold: 5 },
    self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
    trust_ceiling: "L2",
    tool_allow: ["shell", "memory"],
    tool_deny: ["notify"],
    config_overrides: { AGEZT_X_B: "2", AGEZT_X_A: "1" },
    lifecycle: { mode: "cycle", max_cycles: 12 },
    tasklist: [
      { title: "check inbox", scope: "cycle", status: "todo" },
      { title: "finish migration", scope: "total", status: "doing" },
      { title: "old work", scope: "total", status: "retired" },
    ],
    description: "reads things",
  };

  it("gives every field the form draws a string, so no input goes uncontrolled", () => {
    const d = agentFormDraft(PROFILE);
    for (const [key, value] of Object.entries(d)) {
      expect(typeof value, `${key} must be a string`).toBe("string");
    }
    // A field the daemon did not send is "" rather than undefined: an input
    // whose value is `undefined` is an input React calls uncontrolled, and a
    // controlled one that goes uncontrolled stops answering the keyboard.
    const bare = agentFormDraft({ slug: "bare" });
    for (const [key, value] of Object.entries(bare)) {
      expect(typeof value, `${key} must be a string for a profile that carries nothing`).toBe("string");
    }
    expect(Object.keys(bare).sort()).toEqual(Object.keys(d).sort());
    // Every TEXT field is blank — and the five CONTROLS are not, because a
    // segmented control with no value would draw nothing selected.
    const controls = new Set(["directCallable", "selfRepairEnabled", "retryBackoff", "trustCeiling", "lifecycleMode"]);
    for (const [key, value] of Object.entries(bare)) {
      if (controls.has(key)) continue;
      expect(value, `${key} must be "" for a profile that carries nothing`).toBe("");
    }
    expect(bare.directCallable).toBe("true");
    expect(bare.selfRepairEnabled).toBe("false");
    expect(bare.retryBackoff).toBe("exponential");
    expect(bare.trustCeiling).toBe("L4");
    expect(bare.lifecycleMode).toBe("persistent");
  });

  it("turns the daemon's arrays into the text the operator edits", () => {
    const d = agentFormDraft(PROFILE);
    expect(d.instructions).toBe("Stay quiet\nReport changes only");
    expect(d.fallbacks).toBe("m2, m3");
    expect(d.retryOn).toBe("error");
    expect(d.toolAllow).toBe("shell, memory");
    expect(d.toolDeny).toBe("notify");
    // Sorted, so a save is a diff of MEANING and not of key order.
    expect(d.configOverrides).toBe("AGEZT_X_A=1\nAGEZT_X_B=2");
  });

  it("turns the daemon's microcents back into the dollars that were typed", () => {
    const d = agentFormDraft(PROFILE);
    expect(d.maxCost).toBe("0.5");
    expect(d.maxDaily).toBe("5");
    // A zero cap is NO cap, and the field must be blank rather than "0" — "0"
    // would read as a cap of nothing.
    expect(agentFormDraft({ slug: "bare", max_cost_mc: 0 }).maxCost).toBe("");
  });

  it("splits the tasklist by scope, and leaves a retired task out of it", () => {
    const d = agentFormDraft(PROFILE);
    expect(d.cycleTasks).toBe("check inbox");
    // `old work` is retired: history, not an editable line.
    expect(d.totalTasks).toBe("finish migration");
    // A task with no scope is a TOTAL task — the daemon's own default.
    expect(agentFormDraft({ slug: "bare", tasklist: [{ title: "unscoped" }] }).totalTasks).toBe("unscoped");
  });

  it("reads the lifecycle the daemon actually stored", () => {
    expect(agentFormDraft(PROFILE).lifecycleMode).toBe("cycle");
    expect(agentFormDraft(PROFILE).lifecycleMaxCycles).toBe("12");
    // A daemon that sent only `retire_on_complete` is a one-shot agent.
    expect(agentFormDraft({ slug: "bare", lifecycle: { retire_on_complete: true } }).lifecycleMode).toBe(
      "retire_on_complete",
    );
    expect(agentFormDraft({ slug: "bare" }).lifecycleMode).toBe("persistent");
    expect(agentFormDraft({ slug: "bare" }).lifecycleMaxCycles).toBe("");
  });

  it("reads the two booleans as the words the controls hold", () => {
    expect(agentFormDraft(PROFILE).directCallable).toBe("false");
    expect(agentFormDraft(PROFILE).selfRepairEnabled).toBe("true");
    // Only an explicit `false` is "managed only"; an absent field is direct.
    expect(agentFormDraft({ slug: "bare" }).directCallable).toBe("true");
    expect(agentFormDraft({ slug: "bare" }).selfRepairEnabled).toBe("false");
    // A retry policy the daemon never sent still shows the control's own default.
    expect(agentFormDraft({ slug: "bare" }).retryBackoff).toBe("exponential");
    expect(agentFormDraft({ slug: "bare" }).trustCeiling).toBe("L4");
  });
});

// ────────────────── the preview IS the payload (the invariant) ─────────────

describe("the preview the form draws is the payload it sends", () => {
  /** Drafts chosen for the RULE: each one turns a different branch. */
  const DRAFTS: Record<string, string>[] = [
    {},
    { lifecycleMode: "persistent" },
    { lifecycleMode: "persistent", lifecycleMaxCycles: "3" },
    { lifecycleMode: "cycle", lifecycleMaxCycles: "12" },
    { lifecycleMode: "retire_on_complete" },
    { lifecycleMode: "retire_on_complete", lifecycleMaxCycles: "4" },
    { cycleTasks: "check inbox", totalTasks: "ship it\nwrite report" },
    { instructions: "one\n\ntwo", toolAllow: "shell, memory", toolDeny: "notify", configOverrides: "A=1\nB=2" },
  ];

  /** What the daemon stores when the payload names no lifecycle at all. */
  const DAEMON_DEFAULT_LIFECYCLE = { mode: "persistent", retire_on_complete: false, max_cycles: 0 };

  it("offers the same lifecycle the payload writes", () => {
    for (const d of DRAFTS) {
      const preview = rosterDraftLifecycle(d);
      const sent = payload(d).lifecycle;
      // The preview may never claim a contract the payload does not send: a
      // draft that names no lifecycle sends none, and the preview must draw
      // what the daemon's own default will be rather than a mode it invented.
      expect(preview, `the lifecycle preview drifted for ${JSON.stringify(d)}`).toEqual(
        sent ?? DAEMON_DEFAULT_LIFECYCLE,
      );
    }
  });

  it("previews a cap the operator is still typing as no cap, and refuses it on save", () => {
    // The strict reader and the forgiving one, on the same text: the preview
    // must not stop drawing while the operator types, and the payload must not
    // send a number the daemon would reject.
    const d = { lifecycleMode: "persistent", lifecycleMaxCycles: "not yet" };
    expect(profileFields(rosterFormInput(d))).toBe("max cycles must be a non-negative integer");
    expect(rosterDraftLifecycle(d)).toEqual(DAEMON_DEFAULT_LIFECYCLE);
    expect(rosterDraftLifecycle({ lifecycleMode: "persistent", lifecycleMaxCycles: "-4" }).max_cycles).toBe(0);
  });

  it("reads a persistent agent with a cap as a cycling one, in both places", () => {
    // The operator's whole sentence is the cap; the mode they left alone is
    // the default they never touched.
    const d = { lifecycleMode: "persistent", lifecycleMaxCycles: "3" };
    expect(rosterDraftLifecycle(d)).toEqual({ mode: "cycle", retire_on_complete: false, max_cycles: 3 });
    expect(payload(d).lifecycle).toEqual({ mode: "cycle", retire_on_complete: false, max_cycles: 3 });
    // Without the cap it is what the operator chose.
    expect(rosterDraftLifecycle({ lifecycleMode: "persistent" }).mode).toBe("persistent");
    expect(rosterDraftLifecycle({ lifecycleMode: "persistent", lifecycleMaxCycles: "0" }).mode).toBe("persistent");
    // An explicit one-shot is never rewritten into a cycle.
    expect(rosterDraftLifecycle({ lifecycleMode: "retire_on_complete", lifecycleMaxCycles: "3" })).toEqual({
      mode: "retire_on_complete",
      retire_on_complete: true,
      max_cycles: 3,
    });
  });

  it("offers the same tasklist the payload writes", () => {
    for (const d of DRAFTS) {
      const sent = payload(d).tasklist;
      const preview = rosterDraftTasklist(d);
      if (sent === undefined) {
        expect(preview, `a draft with no tasks previews none for ${JSON.stringify(d)}`).toEqual([]);
      } else {
        expect(preview, `the tasklist preview drifted for ${JSON.stringify(d)}`).toEqual(sent);
      }
    }
    // Every-cycle tasks lead, and each line is its own todo task.
    expect(rosterDraftTasklist({ cycleTasks: "a", totalTasks: "b" })).toEqual([
      { title: "a", scope: "cycle", status: "todo" },
      { title: "b", scope: "total", status: "todo" },
    ]);
    // Blank lines are not tasks.
    expect(rosterDraftTasklist({ cycleTasks: "  \n a \n\n" })).toEqual([{ title: "a", scope: "cycle", status: "todo" }]);
  });

  it("counts with the parsers' own answers, not a second rule", () => {
    for (const d of DRAFTS) {
      const counts = rosterFormCounts(d);
      const sent = payload(d);
      expect(counts.instructions, "the instruction count").toBe((sent.instructions as string[]).length);
      expect(counts.allow, "the allow count").toBe((sent.tool_allow as string[]).length);
      expect(counts.deny, "the deny count").toBe((sent.tool_deny as string[]).length);
      expect(counts.overrides, "the override count").toBe(
        Object.keys(sent.config_overrides as Record<string, string>).length,
      );
      expect(counts.cycleTasks, "the every-cycle task count").toBe(
        (sent.tasklist as { scope: string }[] | undefined)?.filter((t) => t.scope === "cycle").length ?? 0,
      );
      expect(counts.totalTasks, "the total task count").toBe(
        (sent.tasklist as { scope: string }[] | undefined)?.filter((t) => t.scope === "total").length ?? 0,
      );
    }
    // The one place the counts are deliberately NOT the payload's lengths:
    // the tool lists are read by `splitCsv`, which de-duplicates case
    // insensitively, so the count is the de-duplicated count.
    expect(rosterFormCounts({ toolAllow: "shell, SHELL, memory" }).allow).toBe(2);
    expect(rosterFormCounts({ configOverrides: "BARE" }).overrides).toBe(1);
  });
});

// ───────────────────── the one draft → argument mapping ────────────────────

describe("rosterFormInput", () => {
  it("leaves an untouched lifecycle and self-repair BLANK, so the daemon keeps its own default", () => {
    // This is the behaviour the legacy form had and a default here would
    // silently change: writing `lifecycle` onto every new agent is a payload
    // the daemon never asked for.
    const input = rosterFormInput({});
    expect(input.lifecycleMode).toBe("");
    expect(input.selfRepairEnabled).toBe("");
    expect(payload({}).lifecycle).toBeUndefined();
    expect(payload({}).self_repair).toBeUndefined();
  });

  it("defaults the two fields the payload always carries", () => {
    const input = rosterFormInput({});
    expect(input.directCallable).toBe("true");
    expect(input.trustCeiling).toBe("L4");
    expect(payload({}).direct_callable).toBe(true);
    expect(payload({}).trust_ceiling).toBe("L4");
    // An explicit choice is never overwritten by the default.
    expect(rosterFormInput({ directCallable: "false" }).directCallable).toBe("false");
    expect(rosterFormInput({ trustCeiling: "L1" }).trustCeiling).toBe("L1");
  });

  it("reads every field the draft holds, and never one it does not", () => {
    const d = agentFormDraft({
      slug: "researcher",
      name: "Researcher",
      soul: "You dig deep.",
      instructions: ["one"],
      model: "gpt-5",
      fallbacks: ["m2"],
      task_type: "research",
      max_cost_mc: 500_000_000,
      max_daily_mc: 5_000_000_000,
      memory_scope: "project",
      workdir: "research",
      owner_agent: "lead",
      parent_agent: "boss",
      direct_callable: false,
      retry_policy: { max_attempts: 3, backoff: "fixed", base_delay_sec: 30, max_delay_sec: 300, retry_on: ["error"] },
      health_policy: { doctor_agent: "guardian-doctor", failure_threshold: 5 },
      self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
      trust_ceiling: "L2",
      tool_allow: ["shell"],
      tool_deny: ["notify"],
      config_overrides: { A: "1" },
      lifecycle: { mode: "cycle", max_cycles: 12 },
      tasklist: [{ title: "check inbox", scope: "cycle", status: "todo" }],
      description: "reads things",
    });
    const input = rosterFormInput(d);
    for (const [key, value] of Object.entries(input)) {
      expect(value, `${key} must come from the draft`).toBe(d[key]);
    }
  });
});
