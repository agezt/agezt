// The execution profiles' rules and types, in one place.
//
// WHY THIS EXISTS
//
// The Execution Profiles page answers one question — what can this daemon
// actually RUN an agent under? — and answering it needs a handful of rules:
// what a status is called, how the counts roll up, what a config value means,
// and which writes a Save actually performs. The legacy page owned every one of
// those rules inside its own component, which is exactly the shape the V2 layer
// cannot migrate (src/boundaries.test.ts, R2: the shared layer may not import a
// feature).
//
// The TYPES lived in `features/execution-profiles/components/types.ts`, which
// the V2 layer could not reach either — and two of them are PINNED by
// `app/api/payloadtypes.ratchet.test.ts` to the daemon's own rows. They moved
// here with the rules, and the two `@pin` markers moved with them in the same
// slice: a pin names a file, and a pin that names a file nobody may import is a
// pin about nothing.
//
// So the rules and the types live here, and BOTH surfaces read them: the V2 row
// (`components/v2/fleet/execution-profiles.tsx`) and the legacy page
// (`features/execution-profiles/components/page.tsx`), which the console still
// serves while the V2 flag is off. One copy of the rules, two renderings — the
// same discipline every migrated row in this repo follows.
import type { Tone } from "@/lib/tone";
import type {
  ConfigValuesResponseFieldsItem,
  ExecutionProfileCheckResponse,
  ExecutionProfileCheckResponseChecksItem,
  ExecutionProfilesResponse,
  ExecutionProfilesResponseProfilesItem,
} from "@/app/api/types.generated";

// ── the rows the surfaces read ─────────────────────────────────────────────

/**
 * One execution profile row (kernel/executionprofiles.Profile), as the page
 * reads it. Every field is OPTIONAL where the daemon's is required: the browser
 * is the lenient side of the wire, so a row the daemon sends is always
 * assignable here, and a field the daemon has not sent yet does not have to be
 * invented.
 */
export type ExecutionProfile = {
  id?: ExecutionProfilesResponseProfilesItem["id"];
  name?: ExecutionProfilesResponseProfilesItem["name"];
  summary?: ExecutionProfilesResponseProfilesItem["summary"];
  status?: ExecutionProfilesResponseProfilesItem["status"];
  /** Few people use it. A label only: it works like any other. */
  experimental?: ExecutionProfilesResponseProfilesItem["experimental"];
  routed?: ExecutionProfilesResponseProfilesItem["routed"];
  requested_isolation?: ExecutionProfilesResponseProfilesItem["requested_isolation"];
  effective_isolation?: ExecutionProfilesResponseProfilesItem["effective_isolation"];
  degraded?: ExecutionProfilesResponseProfilesItem["degraded"];
  degrade_reason?: ExecutionProfilesResponseProfilesItem["degrade_reason"];
  tools?: ExecutionProfilesResponseProfilesItem["tools"];
  backends?: ExecutionProfilesResponseProfilesItem["backends"];
  filesystem?: ExecutionProfilesResponseProfilesItem["filesystem"];
  network?: ExecutionProfilesResponseProfilesItem["network"];
  environment?: ExecutionProfilesResponseProfilesItem["environment"];
  secrets?: ExecutionProfilesResponseProfilesItem["secrets"];
  secret_policy?: ExecutionProfilesResponseProfilesItem["secret_policy"];
  limits?: ExecutionProfilesResponseProfilesItem["limits"];
  browser_access?: ExecutionProfilesResponseProfilesItem["browser_access"];
  cleanup?: ExecutionProfilesResponseProfilesItem["cleanup"];
  policy_capability?: ExecutionProfilesResponseProfilesItem["policy_capability"];
  notes?: ExecutionProfilesResponseProfilesItem["notes"];
};

export type ExecutionProfileInventory = {
  host_os?: ExecutionProfilesResponse["host_os"];
  host_arch?: ExecutionProfilesResponse["host_arch"];
  profiles?: ExecutionProfile[] | null;
  count?: ExecutionProfilesResponse["count"];
  routed_count?: ExecutionProfilesResponse["routed_count"];
  supported_count?: ExecutionProfilesResponse["supported_count"];
  degraded_count?: ExecutionProfilesResponse["degraded_count"];
};

export type ExecutionProfileCheck = {
  id?: ExecutionProfileCheckResponseChecksItem["id"];
  profile_id?: ExecutionProfileCheckResponseChecksItem["profile_id"];
  status?: ExecutionProfileCheckResponseChecksItem["status"];
  title?: ExecutionProfileCheckResponseChecksItem["title"];
  detail?: ExecutionProfileCheckResponseChecksItem["detail"];
  next?: ExecutionProfileCheckResponseChecksItem["next"];
  routed?: ExecutionProfileCheckResponseChecksItem["routed"];
  degraded?: ExecutionProfileCheckResponseChecksItem["degraded"];
  backend_available?: ExecutionProfileCheckResponseChecksItem["backend_available"];
  backend?: ExecutionProfileCheckResponseChecksItem["backend"];
};

export type ExecutionProfileHealthReport = {
  host_os?: ExecutionProfileCheckResponse["host_os"];
  host_arch?: ExecutionProfileCheckResponse["host_arch"];
  checks?: ExecutionProfileCheck[] | null;
  count?: ExecutionProfileCheckResponse["count"];
  ok_count?: ExecutionProfileCheckResponse["ok_count"];
  warning_count?: ExecutionProfileCheckResponse["warning_count"];
  fail_count?: ExecutionProfileCheckResponse["fail_count"];
  routable_run_profiles?: ExecutionProfileCheckResponse["routable_run_profiles"];
};

/** One config value the daemon reports (`/api/config/values`). */
export type ConfigValueEntry = {
  env?: ConfigValuesResponseFieldsItem["env"];
  value?: ConfigValuesResponseFieldsItem["value"];
  set?: ConfigValuesResponseFieldsItem["set"];
  env_pinned?: ConfigValuesResponseFieldsItem["env_pinned"];
};

/** The run policy as the form holds it — the browser's own vocabulary. */
export interface ExecutionProfilePolicyValues {
  allow: string;
  deny: string;
  allowPinned: boolean;
  denyPinned: boolean;
}

/** The backend configuration as the form holds it — 37 fields and the pin map. */
export interface ExecutionProfileBackendValues {
  sshEnabled: boolean;
  sshTarget: string;
  sshWorkDir: string;
  sshIdentity: string;
  sshPort: string;
  sshStrictHostKey: string;
  k8sEnabled: boolean;
  k8sContext: string;
  k8sNamespace: string;
  k8sPod: string;
  k8sContainer: string;
  k8sWorkDir: string;
  modalEnabled: boolean;
  modalRef: string;
  modalImage: string;
  modalEnvironment: string;
  modalAddPython: string;
  modalWorkDir: string;
  daytonaEnabled: boolean;
  daytonaSandbox: string;
  daytonaWorkDir: string;
  dockerEnabled: boolean;
  dockerRuntime: string;
  dockerImage: string;
  dockerNetwork: string;
  envLocal: string;
  envWarden: string;
  envDocker: string;
  secretEnvLocal: string;
  secretEnvWarden: string;
  secretEnvDocker: string;
  secretFilesLocal: string;
  secretFilesWarden: string;
  secretFilesDocker: string;
  remoteSecretPolicy: string;
  remoteEventMirror: string;
  remoteArtifactBytes: string;
  pinned: Record<string, boolean>;
}

// ── the backend form, described ONCE ───────────────────────────────────────

/** One control in the backend form: which field it writes, and which env. */
export type ExecutionBackendField = {
  /** The `ExecutionProfileBackendValues` key this control edits. */
  field: Exclude<keyof ExecutionProfileBackendValues, "pinned">;
  /** The env var it is stored in — the daemon's name, not a browser one. */
  env: string;
  label: string;
  control: "toggle" | "text" | "select";
  placeholder?: string;
  /** The choices a select offers; the blank one is always the daemon default. */
  choices?: string[];
  /** What the blank choice MEANS — it is not the same word for every select. */
  blankLabel?: string;
};

/** One fold of the backend form. */
export type ExecutionBackendSection = {
  id: string;
  title: string;
  /** The fold opens itself when this backend is enabled. */
  opensWith?: Exclude<keyof ExecutionProfileBackendValues, "pinned">;
  fields: ExecutionBackendField[];
};

/**
 * THE backend form.
 *
 * The old page held this contract three times: the parser that read 37 env
 * names, the payload builder that wrote them, and the form that drew them.
 * Three lists of thirty-seven names is three chances to be wrong in three
 * different places, and the one thing that could have caught it — a test that
 * the lists agree — cannot be written while they are three lists.
 *
 * So there is one list. The parser, the payload, the zero value and the form
 * are all derived from it, and `executionprofiles.test.ts` pins that the list
 * covers every field of the model exactly once.
 */
export const EXECUTION_BACKEND_SECTIONS: ExecutionBackendSection[] = [
  {
    id: "ssh",
    title: "SSH Remote",
    opensWith: "sshEnabled",
    fields: [
      { field: "sshEnabled", env: "AGEZT_EXEC_SSH", label: "Enable SSH", control: "toggle" },
      {
        field: "sshTarget",
        env: "AGEZT_EXEC_SSH_TARGET",
        label: "SSH Target",
        control: "text",
        placeholder: "deploy@example.com",
      },
      {
        field: "sshWorkDir",
        env: "AGEZT_EXEC_SSH_WORKDIR",
        label: "SSH Workdir",
        control: "text",
        placeholder: "/srv/app",
      },
      {
        field: "sshIdentity",
        env: "AGEZT_EXEC_SSH_IDENTITY",
        label: "SSH Identity",
        control: "text",
        placeholder: "~/.ssh/id_ed25519",
      },
      { field: "sshPort", env: "AGEZT_EXEC_SSH_PORT", label: "SSH Port", control: "text", placeholder: "22" },
      {
        field: "sshStrictHostKey",
        env: "AGEZT_EXEC_SSH_STRICT_HOST_KEY",
        label: "Strict Host Key",
        control: "text",
        placeholder: "accept-new",
      },
    ],
  },
  {
    id: "k8s",
    title: "Kubernetes Pod",
    opensWith: "k8sEnabled",
    fields: [
      { field: "k8sEnabled", env: "AGEZT_EXEC_K8S", label: "Enable K8s", control: "toggle" },
      { field: "k8sPod", env: "AGEZT_EXEC_K8S_POD", label: "K8s Pod", control: "text", placeholder: "runner-0" },
      {
        field: "k8sContext",
        env: "AGEZT_EXEC_K8S_CONTEXT",
        label: "K8s Context",
        control: "text",
        placeholder: "prod",
      },
      {
        field: "k8sNamespace",
        env: "AGEZT_EXEC_K8S_NAMESPACE",
        label: "K8s Namespace",
        control: "text",
        placeholder: "agents",
      },
      {
        field: "k8sContainer",
        env: "AGEZT_EXEC_K8S_CONTAINER",
        label: "K8s Container",
        control: "text",
        placeholder: "worker",
      },
      {
        field: "k8sWorkDir",
        env: "AGEZT_EXEC_K8S_WORKDIR",
        label: "K8s Workdir",
        control: "text",
        placeholder: "/workspace",
      },
    ],
  },
  {
    id: "modal",
    title: "Modal Shell",
    opensWith: "modalEnabled",
    fields: [
      { field: "modalEnabled", env: "AGEZT_EXEC_MODAL", label: "Enable Modal", control: "toggle" },
      {
        field: "modalRef",
        env: "AGEZT_EXEC_MODAL_REF",
        label: "Modal Ref",
        control: "text",
        placeholder: "app.py::main",
      },
      {
        field: "modalImage",
        env: "AGEZT_EXEC_MODAL_IMAGE",
        label: "Modal Image",
        control: "text",
        placeholder: "python:3.12",
      },
      {
        field: "modalEnvironment",
        env: "AGEZT_EXEC_MODAL_ENVIRONMENT",
        label: "Modal Env",
        control: "text",
        placeholder: "prod",
      },
      {
        field: "modalAddPython",
        env: "AGEZT_EXEC_MODAL_ADD_PYTHON",
        label: "Add Python",
        control: "text",
        placeholder: "3.12",
      },
      {
        field: "modalWorkDir",
        env: "AGEZT_EXEC_MODAL_WORKDIR",
        label: "Modal Workdir",
        control: "text",
        placeholder: "/workspace",
      },
    ],
  },
  {
    id: "daytona",
    // NOT "Daytona Sandbox": that is the label of the field below, and the fold
    // is a labelled region — a region and a control inside it sharing one
    // accessible name is a name that resolves to two things.
    title: "Daytona",
    opensWith: "daytonaEnabled",
    fields: [
      { field: "daytonaEnabled", env: "AGEZT_EXEC_DAYTONA", label: "Enable Daytona", control: "toggle" },
      {
        field: "daytonaSandbox",
        env: "AGEZT_EXEC_DAYTONA_SANDBOX",
        label: "Daytona Sandbox",
        control: "text",
        placeholder: "sandbox-1",
      },
      {
        field: "daytonaWorkDir",
        env: "AGEZT_EXEC_DAYTONA_WORKDIR",
        label: "Daytona Workdir",
        control: "text",
        placeholder: "/workspace",
      },
    ],
  },
  {
    id: "docker",
    title: "Docker or Podman container",
    opensWith: "dockerEnabled",
    fields: [
      { field: "dockerEnabled", env: "AGEZT_WARDEN_DOCKER", label: "Enable Docker", control: "toggle" },
      {
        field: "dockerRuntime",
        env: "AGEZT_WARDEN_DOCKER_RUNTIME",
        label: "Docker Runtime",
        control: "text",
        placeholder: "docker",
      },
      {
        field: "dockerImage",
        env: "AGEZT_WARDEN_DOCKER_IMAGE",
        label: "Docker Image",
        control: "text",
        placeholder: "python:3.12-slim",
      },
      {
        field: "dockerNetwork",
        env: "AGEZT_WARDEN_DOCKER_NETWORK",
        label: "Docker Network",
        control: "text",
        placeholder: "none",
      },
    ],
  },
  {
    id: "env",
    title: "Env Passthrough",
    fields: [
      {
        field: "envLocal",
        env: "AGEZT_EXEC_ENV_LOCAL",
        label: "Local Env",
        control: "text",
        placeholder: "FOO, BAR",
      },
      {
        field: "secretEnvLocal",
        env: "AGEZT_EXEC_SECRET_ENV_LOCAL",
        label: "Local Secret Env",
        control: "text",
        placeholder: "OPENAI_API_KEY",
      },
      {
        field: "envWarden",
        env: "AGEZT_EXEC_ENV_WARDEN",
        label: "Warden Env",
        control: "text",
        placeholder: "FOO, BAR",
      },
      {
        field: "secretEnvWarden",
        env: "AGEZT_EXEC_SECRET_ENV_WARDEN",
        label: "Warden Secret Env",
        control: "text",
        placeholder: "OPENAI_API_KEY",
      },
      {
        field: "envDocker",
        env: "AGEZT_EXEC_ENV_DOCKER",
        label: "Docker Env",
        control: "text",
        placeholder: "FOO, BAR",
      },
      {
        field: "secretEnvDocker",
        env: "AGEZT_EXEC_SECRET_ENV_DOCKER",
        label: "Docker Secret Env",
        control: "text",
        placeholder: "OPENAI_API_KEY",
      },
      {
        field: "secretFilesLocal",
        env: "AGEZT_EXEC_SECRET_FILES_LOCAL",
        label: "Local Secret Files",
        control: "text",
        placeholder: "OPENAI_API_KEY:openai.key",
      },
      {
        field: "secretFilesWarden",
        env: "AGEZT_EXEC_SECRET_FILES_WARDEN",
        label: "Warden Secret Files",
        control: "text",
        placeholder: "OPENAI_API_KEY:openai.key",
      },
      {
        field: "secretFilesDocker",
        env: "AGEZT_EXEC_SECRET_FILES_DOCKER",
        label: "Docker Secret Files",
        control: "text",
        placeholder: "OPENAI_API_KEY:openai.key",
      },
    ],
  },
  {
    id: "remote",
    title: "Remote AGEZT",
    fields: [
      {
        field: "remoteSecretPolicy",
        env: "AGEZT_EXEC_REMOTE_SECRET_POLICY",
        label: "Remote Secret Policy",
        control: "select",
        choices: ["", "deny", "metadata"],
        blankLabel: "default (deny)",
      },
      {
        field: "remoteEventMirror",
        env: "AGEZT_REMOTE_EVENT_MIRROR",
        label: "Remote Event Mirror",
        control: "select",
        choices: ["", "off", "metadata", "redacted"],
        blankLabel: "default (off)",
      },
      {
        field: "remoteArtifactBytes",
        env: "AGEZT_REMOTE_ARTIFACT_BYTES",
        label: "Remote Artifact Bytes",
        control: "select",
        choices: ["", "off", "allow"],
        blankLabel: "default (off)",
      },
    ],
  },
];

/** Every backend field, in the order the form draws them. */
const BACKEND_FIELDS: ExecutionBackendField[] = EXECUTION_BACKEND_SECTIONS.flatMap((s) => s.fields);

/** How many configuration values the backend form holds — the dialog's own line. */
export function backendFieldCount(): number {
  return BACKEND_FIELDS.length;
}

// ── what a status IS CALLED ────────────────────────────────────────────────

/**
 * How a profile's status reads.
 *
 * Every answer is a real tone. The rule used to answer `default` for `planned`
 * and for anything it did not recognise, and `default` is not one of the
 * console's tones — so a planned profile's row drew NO tone border and NO chip
 * background at all, and nobody noticed because the cast that fed it was
 * accepted by the compiler. A status nobody has classified is context, not an
 * alarm: `muted`.
 */
export function profileStatusTone(status?: string, degraded = false): Tone {
  if (degraded) return "warn";
  switch ((status || "").toLowerCase()) {
    case "supported":
      return "good";
    case "degraded":
    case "partial":
      return "warn";
    default:
      return "muted";
  }
}

/** How a health check's status reads. An unclassified check is context. */
export function checkStatusTone(status?: string): Tone {
  switch ((status || "").toLowerCase()) {
    case "ok":
      return "good";
    case "warning":
      return "warn";
    case "fail":
      return "bad";
    default:
      return "muted";
  }
}

// ── what the page COUNTS ───────────────────────────────────────────────────

/** The checks that belong to one profile, keyed by its id. */
export function checksByProfileID(
  checks: ExecutionProfileCheck[] = [],
): Record<string, ExecutionProfileCheck[]> {
  const out: Record<string, ExecutionProfileCheck[]> = {};
  for (const check of checks) {
    const id = (check.profile_id || "").trim();
    if (!id) continue;
    out[id] = [...(out[id] || []), check];
  }
  return out;
}

/**
 * The seven numbers the tiles show.
 *
 * The daemon's own counts are preferred; the row-counting fallback is what
 * keeps the tiles honest when a count is missing, so a tile never reads `0`
 * because a field did not arrive.
 */
export function executionProfileRollup(
  inventory: ExecutionProfileInventory | null,
  report: ExecutionProfileHealthReport | null,
) {
  const profiles = inventory?.profiles || [];
  const checks = report?.checks || [];
  return {
    total: inventory?.count ?? profiles.length,
    routed: inventory?.routed_count ?? profiles.filter((p) => p.routed).length,
    supported: inventory?.supported_count ?? profiles.filter((p) => p.status === "supported").length,
    degraded: inventory?.degraded_count ?? profiles.filter((p) => p.degraded).length,
    selectable: report?.routable_run_profiles?.length ?? 0,
    warnings: report?.warning_count ?? checks.filter((c) => c.status === "warning").length,
    failures: report?.fail_count ?? checks.filter((c) => c.status === "fail").length,
  };
}

/** The host this daemon runs on — the page's own description line. */
export function executionProfileHost(
  inventory: ExecutionProfileInventory | null | undefined,
): string | undefined {
  return inventory?.host_os && inventory?.host_arch
    ? `${inventory.host_os}/${inventory.host_arch}`
    : undefined;
}

/** The health panel's headline: what is wrong, in one word and one tone. */
export function executionProfileHealthBadge(rollup: {
  warnings: number;
  failures: number;
}): { label: string; tone: Tone } {
  if (rollup.failures > 0) return { label: `${rollup.failures} fail`, tone: "bad" };
  if (rollup.warnings > 0) return { label: `${rollup.warnings} warn`, tone: "warn" };
  return { label: "ok", tone: "good" };
}

/**
 * The policy form's own sentence about what a policy may name.
 *
 * "None selectable" is the answer that matters when the daemon routes nothing:
 * a policy that lists profiles the daemon cannot run is a policy that reads as
 * a capability and is not one.
 */
export function executionProfileSelectableSentence(selectable: string[] = []): string {
  return selectable.length
    ? `Selectable now: ${selectable.join(", ")}`
    : "No execution profile is selectable right now.";
}

// ── what the checks panel SHOWS ────────────────────────────────────────────

/**
 * Problems first, everything that passed folded behind one line.
 *
 * The partition is a rule and not a layout: a panel that lists twelve `ok`
 * checks above the one warning an operator opened the page to read is a panel
 * that hid its own answer.
 */
export function executionProfileCheckSplit(checks: ExecutionProfileCheck[] = []): {
  problems: ExecutionProfileCheck[];
  passing: ExecutionProfileCheck[];
} {
  const problems: ExecutionProfileCheck[] = [];
  const passing: ExecutionProfileCheck[] = [];
  for (const check of checks) {
    if (checkStatusTone(check.status) === "good") passing.push(check);
    else problems.push(check);
  }
  return { problems, passing };
}

/**
 * Whether a profile runs under LESS isolation than it asked for.
 *
 * Only a real comparison counts: two empty strings are not "a change", and a
 * profile whose isolation the daemon did not report is unknown, not degraded.
 */
export function executionProfileIsolationChanged(profile: ExecutionProfile): boolean {
  return (
    (profile.requested_isolation || "") !== "" &&
    (profile.effective_isolation || "") !== "" &&
    profile.requested_isolation !== profile.effective_isolation
  );
}

// ── what the config values MEAN ────────────────────────────────────────────

/** The four spellings a config value uses for "yes". */
function configTruthy(value: string): boolean {
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

/** The run policy the daemon currently holds, with each side's pin. */
export function executionProfilePolicyFromConfigValues(
  fields: ConfigValueEntry[] = [],
): ExecutionProfilePolicyValues {
  const byEnv = new Map(fields.map((field) => [field.env, field]));
  const allow = byEnv.get("AGEZT_EXEC_PROFILE_ALLOW");
  const deny = byEnv.get("AGEZT_EXEC_PROFILE_DENY");
  return {
    allow: allow?.value || "",
    deny: deny?.value || "",
    allowPinned: !!allow?.env_pinned,
    denyPinned: !!deny?.env_pinned,
  };
}

/** The backend configuration the daemon currently holds, with every pin. */
export function executionProfileBackendFromConfigValues(
  fields: ConfigValueEntry[] = [],
): ExecutionProfileBackendValues {
  const byEnv = new Map(fields.map((field) => [field.env, field]));
  // EVERY env the daemon reported is pinned-or-not, not only the ones this
  // form writes: an env the form does not know about is still an env the
  // operator cannot change from here.
  const pinned: Record<string, boolean> = {};
  for (const field of fields) {
    if (field.env) pinned[field.env] = !!field.env_pinned;
  }
  const out = executionProfileEmptyBackend();
  out.pinned = pinned;
  const sink = out as unknown as Record<string, unknown>;
  for (const f of BACKEND_FIELDS) {
    const raw = byEnv.get(f.env)?.value || "";
    sink[f.field] = f.control === "toggle" ? configTruthy(raw) : raw;
  }
  return out;
}

// ── what a SAVE writes ─────────────────────────────────────────────────────

/** The backend form's zero value — derived, so a new field cannot be missed. */
export function executionProfileEmptyBackend(): ExecutionProfileBackendValues {
  const out: Record<string, unknown> = { pinned: {} };
  for (const f of BACKEND_FIELDS) out[f.field] = f.control === "toggle" ? false : "";
  return out as unknown as ExecutionProfileBackendValues;
}

/**
 * The config-write contract: the `[env, value]` pairs a backend form posts.
 *
 * A toggle is `"on"` or the EMPTY STRING — there is no "unset" in this model,
 * so a disabled backend is written as `""`. Strings are trimmed on the way out,
 * which is why the write decision compares PAYLOADS rather than raw fields.
 */
function backendConfigPayloads(values: ExecutionProfileBackendValues): Array<[string, string]> {
  return BACKEND_FIELDS.map((f) => {
    const raw = (values as unknown as Record<string, unknown>)[f.field];
    if (f.control === "toggle") return [f.env, raw ? "on" : ""] as [string, string];
    return [f.env, String(raw ?? "").trim()] as [string, string];
  });
}

/** Both policy sides are pinned by the environment — nothing here can be saved. */
export function executionProfilePolicyLocked(policy: ExecutionProfilePolicyValues): boolean {
  return policy.allowPinned && policy.denyPinned;
}

/**
 * The policy writes a Save performs: a changed side, unless the environment
 * pinned it.
 *
 * The list IS the answer to "is this form dirty?": a Save that is enabled and
 * writes nothing is a button that lies, and an empty list is exactly the case
 * where nothing would be written.
 */
export function executionProfilePolicyWrites(
  policy: ExecutionProfilePolicyValues,
  draft: { allow: string; deny: string },
): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const allow = draft.allow.trim();
  const deny = draft.deny.trim();
  if (!policy.allowPinned && allow !== policy.allow) {
    out.push(["AGEZT_EXEC_PROFILE_ALLOW", allow]);
  }
  if (!policy.denyPinned && deny !== policy.deny) {
    out.push(["AGEZT_EXEC_PROFILE_DENY", deny]);
  }
  return out;
}

/**
 * The backend writes a Save performs: a payload that differs from the daemon's
 * own, unless the environment pinned that env.
 *
 * The comparison is on the PAYLOADS, not on the raw fields — the payload is what
 * would be posted, so "changed" means "would post something different". The
 * rule used to compare raw fields for the Save button and payloads for the
 * writes, so a field whose only difference was trailing whitespace enabled a
 * Save that wrote nothing.
 */
export function executionProfileBackendWrites(
  backend: ExecutionProfileBackendValues,
  draft: ExecutionProfileBackendValues,
): Array<[string, string]> {
  const current = new Map(backendConfigPayloads(backend));
  const out: Array<[string, string]> = [];
  for (const [env, value] of backendConfigPayloads(draft)) {
    if (backend.pinned[env]) continue;
    if (value !== (current.get(env) ?? "")) out.push([env, value]);
  }
  return out;
}

// ── what a fresh read does to a DRAFT ──────────────────────────────────────

/**
 * The policy draft a fresh read leaves behind — PER SIDE.
 *
 * The rule this replaces kept the WHOLE draft as soon as one side was touched,
 * which meant a side the operator never edited kept the value it had when the
 * dialog was first opened; if the daemon moved on since, Save offered to write
 * the stale value back and undo a change made somewhere else. A side the
 * operator has not touched follows the daemon, so every write a Save offers
 * corresponds to something the operator actually changed.
 */
export function executionProfilePolicyMerge(
  prev: ExecutionProfilePolicyValues,
  draft: { allow: string; deny: string },
  next: ExecutionProfilePolicyValues,
): { allow: string; deny: string } {
  return {
    allow: draft.allow === prev.allow ? next.allow : draft.allow,
    deny: draft.deny === prev.deny ? next.deny : draft.deny,
  };
}

/**
 * The backend draft a fresh read leaves behind — PER FIELD.
 *
 * "Untouched" is decided on the payload, the same comparison `…BackendWrites`
 * makes, so the merge and the Save button cannot disagree about what changed.
 * The pins are the daemon's, never the draft's.
 */
export function executionProfileBackendMerge(
  prev: ExecutionProfileBackendValues,
  draft: ExecutionProfileBackendValues,
  next: ExecutionProfileBackendValues,
): ExecutionProfileBackendValues {
  const prevPayload = new Map(backendConfigPayloads(prev));
  const draftPayload = new Map(backendConfigPayloads(draft));
  const out = executionProfileEmptyBackend();
  out.pinned = next.pinned;
  const sink = out as unknown as Record<string, unknown>;
  const nextSink = next as unknown as Record<string, unknown>;
  const draftSink = draft as unknown as Record<string, unknown>;
  for (const f of BACKEND_FIELDS) {
    sink[f.field] =
      prevPayload.get(f.env) === draftPayload.get(f.env) ? nextSink[f.field] : draftSink[f.field];
  }
  return out;
}

// ── what the backend header SAYS ───────────────────────────────────────────

/**
 * The seven badges above the backend form, as data.
 *
 * Each one answers "is this backend actually usable right now?", which is a
 * question about the DRAFT (what the operator is about to save), not about the
 * daemon. The titles are the part the badges could not say out loud: a badge
 * reading `docker restart` looks like a button and is not one.
 */
export function executionProfileBackendBadges(
  values: ExecutionProfileBackendValues,
): Array<{ id: string; label: string; tone: Tone; title: string }> {
  return [
    {
      id: "ssh",
      label: "ssh live",
      tone: values.sshEnabled && values.sshTarget.trim() ? "good" : "muted",
      title: "Enabled, with a target — the daemon can reach this backend",
    },
    {
      id: "k8s",
      label: "k8s live",
      tone: values.k8sEnabled && values.k8sPod.trim() ? "good" : "muted",
      title: "Enabled, with a pod — the daemon can reach this backend",
    },
    {
      id: "modal",
      label: "modal live",
      tone: values.modalEnabled ? "good" : "muted",
      title: "Enabled — the daemon can reach this backend",
    },
    {
      id: "daytona",
      label: "daytona live",
      tone: values.daytonaEnabled && values.daytonaSandbox.trim() ? "good" : "muted",
      title: "Enabled, with a sandbox — the daemon can reach this backend",
    },
    {
      id: "docker",
      label: "docker restart",
      tone: values.dockerEnabled ? "warn" : "muted",
      title: "Docker changes take effect after a daemon restart — this console cannot restart it",
    },
    {
      id: "env",
      label: "env live",
      tone: "accent",
      title: "Environment passthrough applies on the next run",
    },
    {
      id: "remote-secrets",
      label: `remote secrets ${values.remoteSecretPolicy || "deny"}`,
      tone: values.remoteSecretPolicy === "metadata" ? "warn" : "good",
      title: "How much of a remote agent's secrets this daemon forwards",
    },
  ];
}
