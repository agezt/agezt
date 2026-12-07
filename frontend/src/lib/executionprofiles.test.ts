// The execution profiles' rules, pinned.
//
// WHAT THIS FILE IS
//
// V2-3e-2b moves the rules and the types up to `lib/executionprofiles.ts`, so a
// V2 row can read them without importing a feature (src/boundaries.test.ts, R2).
// Every rule that moved up has a test here that fails when it is broken; the
// mutation harness is what asks whether those tests bite.
//
// The first test is the one that keeps the move honest: the backend form's 37
// fields are described ONCE, and the parser, the payload, the zero value and
// the form are all derived from that one list. A list that no longer covers the
// model exactly once is a form that has silently lost a field.
import { describe, expect, it } from "vitest";
import {
  EXECUTION_BACKEND_SECTIONS,
  backendFieldCount,
  checksByProfileID,
  checkStatusTone,
  executionProfileBackendBadges,
  executionProfileBackendFromConfigValues,
  executionProfileBackendMerge,
  executionProfileBackendWrites,
  executionProfileCheckSplit,
  executionProfileEmptyBackend,
  executionProfileHealthBadge,
  executionProfileHost,
  executionProfileIsolationChanged,
  executionProfilePolicyFromConfigValues,
  executionProfilePolicyLocked,
  executionProfilePolicyMerge,
  executionProfilePolicyWrites,
  executionProfileRollup,
  executionProfileSelectableSentence,
  profileStatusTone,
  type ExecutionProfileBackendValues,
} from "@/lib/executionprofiles";

/** The model's own fields, written out — the test's independent copy. */
const MODEL_FIELDS = [
  "sshEnabled",
  "sshTarget",
  "sshWorkDir",
  "sshIdentity",
  "sshPort",
  "sshStrictHostKey",
  "k8sEnabled",
  "k8sContext",
  "k8sNamespace",
  "k8sPod",
  "k8sContainer",
  "k8sWorkDir",
  "modalEnabled",
  "modalRef",
  "modalImage",
  "modalEnvironment",
  "modalAddPython",
  "modalWorkDir",
  "daytonaEnabled",
  "daytonaSandbox",
  "daytonaWorkDir",
  "dockerEnabled",
  "dockerRuntime",
  "dockerImage",
  "dockerNetwork",
  "envLocal",
  "envWarden",
  "envDocker",
  "secretEnvLocal",
  "secretEnvWarden",
  "secretEnvDocker",
  "secretFilesLocal",
  "secretFilesWarden",
  "secretFilesDocker",
  "remoteSecretPolicy",
  "remoteEventMirror",
  "remoteArtifactBytes",
] as const;

const fields = EXECUTION_BACKEND_SECTIONS.flatMap((s) => s.fields);

/** Every field set to something the daemon does not already hold. */
function filledBackend(): ExecutionProfileBackendValues {
  const out = executionProfileEmptyBackend() as unknown as Record<string, unknown>;
  for (const f of fields) {
    if (f.control === "toggle") out[f.field] = true;
    else if (f.control === "select") out[f.field] = f.choices?.[1] ?? "x";
    else out[f.field] = "changed";
  }
  return out as unknown as ExecutionProfileBackendValues;
}

describe("the backend form is described once", () => {
  it("describes every backend field exactly once", () => {
    const described = fields.map((f) => f.field);
    expect([...described].sort()).toEqual([...MODEL_FIELDS].sort());
    expect(new Set(described).size).toBe(described.length);
  });

  it("names a distinct env for every backend field, and there are thirty-seven", () => {
    const envs = fields.map((f) => f.env);
    expect(envs).toHaveLength(37);
    expect(new Set(envs).size).toBe(37);
    expect(backendFieldCount()).toBe(37);
  });

  it("gives every select a blank choice that says what the daemon's default means", () => {
    for (const f of fields.filter((x) => x.control === "select")) {
      expect(f.choices?.[0]).toBe("");
      expect(f.blankLabel).toBeTruthy();
    }
  });

  it("gives every fold and every control an accessible name that resolves to ONE thing", () => {
    // A fold is a labelled region (Radix Accordion wires the trigger's id to
    // the content's aria-labelledby), so a fold title that repeats a control's
    // label is a name that answers to two elements — for an operator and for a
    // screen reader alike. The legacy page could get away with it because its
    // panel title was a plain div; the shared dialog cannot.
    const titles = EXECUTION_BACKEND_SECTIONS.map((s) => s.title);
    expect(new Set(titles).size).toBe(titles.length);
    const labels = fields.map((f) => f.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const title of titles) expect(labels).not.toContain(title);
  });
});

describe("what a status is called", () => {
  it("reads a supported profile as good, and a degraded one as warn", () => {
    expect(profileStatusTone("supported")).toBe("good");
    expect(profileStatusTone("supported", true)).toBe("warn");
    expect(profileStatusTone("degraded")).toBe("warn");
    expect(profileStatusTone("partial")).toBe("warn");
  });

  it("reads a planned or unknown profile as MUTED — a real tone, never one the console lacks", () => {
    expect(profileStatusTone("planned")).toBe("muted");
    expect(profileStatusTone("something-new")).toBe("muted");
    expect(profileStatusTone(undefined)).toBe("muted");
  });

  it("reads a check's status, and an unclassified one as muted", () => {
    expect(checkStatusTone("ok")).toBe("good");
    expect(checkStatusTone("warning")).toBe("warn");
    expect(checkStatusTone("fail")).toBe("bad");
    expect(checkStatusTone("mystery")).toBe("muted");
  });
});

describe("what the page counts", () => {
  const inventory = {
    host_os: "linux",
    host_arch: "amd64",
    count: 2,
    routed_count: 1,
    supported_count: 1,
    degraded_count: 1,
    profiles: [
      { id: "local", status: "supported", routed: true },
      { id: "docker", status: "planned", degraded: true },
    ],
  };
  const report = {
    warning_count: 1,
    fail_count: 0,
    routable_run_profiles: ["local"],
    checks: [
      { id: "a", profile_id: "local", status: "ok" },
      { id: "b", profile_id: "docker", status: "warning" },
    ],
  };

  it("prefers the daemon's own counts", () => {
    // The counts here DISAGREE with what counting the rows would give, so this
    // test can tell the two apart. A fixture where the daemon's count and the
    // row count coincide passes whichever the rule reads.
    const rollup = executionProfileRollup(
      { ...inventory, count: 5, routed_count: 3, supported_count: 2, degraded_count: 4 },
      { ...report, warning_count: 3, fail_count: 2 },
    );
    expect(rollup).toEqual({
      total: 5,
      routed: 3,
      supported: 2,
      degraded: 4,
      selectable: 1,
      warnings: 3,
      failures: 2,
    });
  });

  it("counts the rows when the daemon sent no count, so a tile never reads zero for a missing field", () => {
    const rollup = executionProfileRollup(
      { profiles: inventory.profiles },
      { checks: report.checks, routable_run_profiles: ["local"] },
    );
    expect(rollup).toEqual({
      total: 2,
      routed: 1,
      supported: 1,
      degraded: 1,
      selectable: 1,
      warnings: 1,
      failures: 0,
    });
  });

  it("groups checks by profile, and skips a check with no profile id", () => {
    const grouped = checksByProfileID([
      ...report.checks,
      { id: "c", profile_id: "  ", status: "ok" },
    ]);
    expect(grouped.local).toHaveLength(1);
    expect(grouped.docker).toHaveLength(1);
    expect(Object.keys(grouped)).toEqual(["local", "docker"]);
  });

  it("says which host it is, and nothing when the daemon did not say", () => {
    expect(executionProfileHost(inventory)).toBe("linux/amd64");
    expect(executionProfileHost({ host_os: "linux" })).toBeUndefined();
    expect(executionProfileHost(null)).toBeUndefined();
  });

  it("leads the health panel with the worst thing it knows", () => {
    expect(executionProfileHealthBadge({ warnings: 0, failures: 0 })).toEqual({
      label: "ok",
      tone: "good",
    });
    expect(executionProfileHealthBadge({ warnings: 2, failures: 0 })).toEqual({
      label: "2 warn",
      tone: "warn",
    });
    expect(executionProfileHealthBadge({ warnings: 2, failures: 1 })).toEqual({
      label: "1 fail",
      tone: "bad",
    });
  });

  it("says what a policy may name, and says plainly when nothing is selectable", () => {
    expect(executionProfileSelectableSentence(["local", "warden"])).toBe(
      "Selectable now: local, warden",
    );
    expect(executionProfileSelectableSentence([])).toBe(
      "No execution profile is selectable right now.",
    );
  });
});

describe("what the checks panel shows", () => {
  it("puts the problems first and folds everything that passed", () => {
    const { problems, passing } = executionProfileCheckSplit([
      { id: "a", status: "ok" },
      { id: "b", status: "warning" },
      { id: "c", status: "fail" },
      { id: "d", status: "ok" },
    ]);
    expect(problems.map((c) => c.id)).toEqual(["b", "c"]);
    expect(passing.map((c) => c.id)).toEqual(["a", "d"]);
  });

  it("treats an unclassified check as a problem, not as a pass", () => {
    const { problems, passing } = executionProfileCheckSplit([{ id: "a", status: "mystery" }]);
    expect(problems).toHaveLength(1);
    expect(passing).toHaveLength(0);
  });

  it("calls an isolation change only when both sides were reported and differ", () => {
    expect(
      executionProfileIsolationChanged({
        requested_isolation: "container",
        effective_isolation: "not_routed",
      }),
    ).toBe(true);
    expect(
      executionProfileIsolationChanged({
        requested_isolation: "none",
        effective_isolation: "none",
      }),
    ).toBe(false);
    expect(executionProfileIsolationChanged({ requested_isolation: "", effective_isolation: "" })).toBe(
      false,
    );
    expect(
      executionProfileIsolationChanged({ requested_isolation: "container", effective_isolation: "" }),
    ).toBe(false);
  });
});

describe("what the config values mean", () => {
  const config = [
    { env: "AGEZT_EXEC_PROFILE_ALLOW", value: "local,warden", env_pinned: true },
    { env: "AGEZT_EXEC_PROFILE_DENY", value: "", env_pinned: false },
    { env: "AGEZT_EXEC_SSH", value: "YES", env_pinned: false },
    { env: "AGEZT_EXEC_SSH_TARGET", value: "deploy@example.com", env_pinned: false },
    { env: "AGEZT_EXEC_K8S", value: "0", env_pinned: false },
    { env: "AGEZT_WARDEN_DOCKER", value: " on ", env_pinned: true },
    { env: "AGEZT_EXEC_REMOTE_SECRET_POLICY", value: "metadata", env_pinned: false },
    { env: "AGEZT_SOMETHING_ELSE", value: "x", env_pinned: true },
  ];

  it("reads the run policy, with each side's own pin", () => {
    expect(executionProfilePolicyFromConfigValues(config)).toEqual({
      allow: "local,warden",
      deny: "",
      allowPinned: true,
      denyPinned: false,
    });
  });

  it("reads the backend, and accepts every spelling of yes", () => {
    const backend = executionProfileBackendFromConfigValues(config);
    expect(backend.sshEnabled).toBe(true);
    expect(backend.sshTarget).toBe("deploy@example.com");
    expect(backend.k8sEnabled).toBe(false);
    expect(backend.dockerEnabled).toBe(true);
    expect(backend.remoteSecretPolicy).toBe("metadata");
  });

  it("records a pin for EVERY env the daemon reported, not only the ones this form writes", () => {
    const backend = executionProfileBackendFromConfigValues(config);
    expect(backend.pinned["AGEZT_EXEC_PROFILE_ALLOW"]).toBe(true);
    expect(backend.pinned["AGEZT_SOMETHING_ELSE"]).toBe(true);
    expect(backend.pinned["AGEZT_EXEC_SSH"]).toBe(false);
  });

  it("reads an empty config as the zero value, with no pin at all", () => {
    expect(executionProfileBackendFromConfigValues([])).toEqual(executionProfileEmptyBackend());
    expect(executionProfileEmptyBackend().pinned).toEqual({});
  });
});

describe("what a Save writes", () => {
  it("writes nothing when both policy sides are pinned by the environment", () => {
    const policy = { allow: "local", deny: "", allowPinned: true, denyPinned: true };
    expect(executionProfilePolicyLocked(policy)).toBe(true);
    // ONE pinned side is not "locked": the other side is still the console's to
    // write, and a form that refused both would be refusing half its own job.
    expect(executionProfilePolicyLocked({ ...policy, denyPinned: false })).toBe(false);
    expect(executionProfilePolicyWrites(policy, { allow: "docker", deny: "ssh" })).toEqual([]);
  });

  it("writes only the policy side that changed, trimmed", () => {
    const policy = { allow: "local", deny: "", allowPinned: false, denyPinned: false };
    expect(executionProfilePolicyWrites(policy, { allow: "local", deny: "  docker  " })).toEqual([
      ["AGEZT_EXEC_PROFILE_DENY", "docker"],
    ]);
    expect(executionProfilePolicyWrites(policy, { allow: "local", deny: "" })).toEqual([]);
  });

  it("never writes a policy side the environment pinned", () => {
    const policy = { allow: "local", deny: "", allowPinned: true, denyPinned: false };
    expect(executionProfilePolicyWrites(policy, { allow: "docker", deny: "ssh" })).toEqual([
      ["AGEZT_EXEC_PROFILE_DENY", "ssh"],
    ]);
    // The same rule with the sides swapped: a fixture where only one side is
    // ever pinned cannot tell which guard is missing.
    const flipped = { allow: "local", deny: "", allowPinned: false, denyPinned: true };
    expect(executionProfilePolicyWrites(flipped, { allow: "docker", deny: "ssh" })).toEqual([
      ["AGEZT_EXEC_PROFILE_ALLOW", "docker"],
    ]);
  });

  it("writes all thirty-seven envs when every field differs from the daemon's", () => {
    const writes = executionProfileBackendWrites(executionProfileEmptyBackend(), filledBackend());
    expect(writes).toHaveLength(37);
    expect(writes.find(([env]) => env === "AGEZT_EXEC_SSH")?.[1]).toBe("on");
    expect(writes.find(([env]) => env === "AGEZT_EXEC_SSH_TARGET")?.[1]).toBe("changed");
  });

  it("writes nothing when the draft would post exactly what the daemon already holds", () => {
    const server = filledBackend();
    expect(executionProfileBackendWrites(server, { ...server })).toEqual([]);
  });

  it("compares the PAYLOAD, so trailing whitespace is not a change", () => {
    const server = executionProfileEmptyBackend();
    server.sshTarget = "deploy@example.com";
    const draft = { ...server, sshTarget: "  deploy@example.com  " };
    expect(executionProfileBackendWrites(server, draft)).toEqual([]);
  });

  it("never writes an env the environment pinned", () => {
    const server = executionProfileEmptyBackend();
    server.pinned = { AGEZT_EXEC_SSH_TARGET: true };
    const draft = { ...server, sshTarget: "other@example.com" };
    expect(executionProfileBackendWrites(server, draft)).toEqual([]);
  });

  it("writes a disabled toggle as the empty string — there is no unset in this model", () => {
    const server = executionProfileEmptyBackend();
    server.sshEnabled = true;
    const draft = { ...server, sshEnabled: false };
    expect(executionProfileBackendWrites(server, draft)).toEqual([["AGEZT_EXEC_SSH", ""]]);
  });
});

describe("what a fresh read does to a draft", () => {
  it("lets an untouched policy side follow the daemon and keeps a touched one", () => {
    const prev = { allow: "local", deny: "", allowPinned: false, denyPinned: false };
    // BOTH sides move on the daemon's side, so a merge that only refreshes one
    // of them cannot pass by accident.
    const next = { allow: "local,docker", deny: "ssh,modal", allowPinned: false, denyPinned: false };
    // Nothing touched: both sides follow.
    expect(executionProfilePolicyMerge(prev, { allow: "local", deny: "" }, next)).toEqual({
      allow: "local,docker",
      deny: "ssh,modal",
    });
    // Deny touched: deny is the operator's, and the side they never edited
    // still follows the daemon — so Save writes ONLY what they changed.
    const merged = executionProfilePolicyMerge(prev, { allow: "local", deny: "ssh" }, next);
    expect(merged).toEqual({ allow: "local,docker", deny: "ssh" });
    expect(executionProfilePolicyWrites(next, merged)).toEqual([["AGEZT_EXEC_PROFILE_DENY", "ssh"]]);
  });

  it("lets an untouched backend field follow the daemon and keeps a touched one", () => {
    const prev = executionProfileEmptyBackend();
    prev.sshTarget = "deploy@example.com";
    prev.k8sPod = "runner-0";
    const next = executionProfileEmptyBackend();
    next.sshTarget = "moved@example.com";
    next.k8sPod = "runner-1";
    next.pinned = { AGEZT_EXEC_SSH_TARGET: false };
    const draft = { ...prev, k8sPod: "runner-9" };

    const merged = executionProfileBackendMerge(prev, draft, next);
    // The untouched field follows the daemon; the touched one stays put.
    expect(merged.sshTarget).toBe("moved@example.com");
    expect(merged.k8sPod).toBe("runner-9");
    // The pins are the daemon's, never the draft's.
    expect(merged.pinned).toEqual({ AGEZT_EXEC_SSH_TARGET: false });
    // And the Save the merged draft offers writes only the touched field — the
    // stale-whole-draft rule would have written the old ssh target back.
    expect(executionProfileBackendWrites(next, merged)).toEqual([["AGEZT_EXEC_K8S_POD", "runner-9"]]);
  });

  it("calls a field untouched when only its whitespace differs, because that is what Save compares", () => {
    const prev = executionProfileEmptyBackend();
    prev.sshTarget = "deploy@example.com";
    const next = { ...prev, sshTarget: "moved@example.com" };
    const draft = { ...prev, sshTarget: "  deploy@example.com  " };
    expect(executionProfileBackendMerge(prev, draft, next).sshTarget).toBe("moved@example.com");
  });
});

describe("what the backend header says", () => {
  it("calls a backend live only when it is enabled AND has what it needs", () => {
    const values = executionProfileEmptyBackend();
    const byId = (id: string) =>
      executionProfileBackendBadges(values).find((b) => b.id === id)!;
    expect(byId("ssh").tone).toBe("muted");
    values.sshEnabled = true;
    expect(byId("ssh").tone).toBe("muted");
    values.sshTarget = "deploy@example.com";
    expect(byId("ssh").tone).toBe("good");
    expect(byId("k8s").tone).toBe("muted");
    values.k8sEnabled = true;
    values.k8sPod = "runner-0";
    expect(byId("k8s").tone).toBe("good");
    expect(byId("modal").tone).toBe("muted");
    values.modalEnabled = true;
    expect(byId("modal").tone).toBe("good");
  });

  it("warns about docker only when it is enabled, and says the console cannot restart it", () => {
    const values = executionProfileEmptyBackend();
    const docker = () => executionProfileBackendBadges(values).find((b) => b.id === "docker")!;
    expect(docker().tone).toBe("muted");
    values.dockerEnabled = true;
    expect(docker().tone).toBe("warn");
    expect(docker().title).toContain("cannot restart it");
  });

  it("names the remote secret policy, and warns when it forwards metadata", () => {
    const values = executionProfileEmptyBackend();
    const remote = () =>
      executionProfileBackendBadges(values).find((b) => b.id === "remote-secrets")!;
    expect(remote().label).toBe("remote secrets deny");
    expect(remote().tone).toBe("good");
    values.remoteSecretPolicy = "metadata";
    expect(remote().label).toBe("remote secrets metadata");
    expect(remote().tone).toBe("warn");
  });
});
