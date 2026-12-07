// @vitest-environment jsdom
// The V2 execution-profiles row.
//
// WHAT THIS FILE IS
//
// V2-3e-2b writes three things: the rules and types (`lib/executionprofiles.ts`,
// tested in `src/lib/executionprofiles.test.ts`), the two SHARED dialogs
// (`components/v2/fleet/execution-profile-dialogs.tsx`), and the data machine
// both shells read through (`components/v2/fleet/use-execution-profile-config.ts`).
// This file pins the V2 ROW's own behaviour — the census in tiles, the table of
// profiles, the expanding detail row, the health section's order, and the two
// saves — and the two defects the slice fixes:
//
//   1. the drafts never refreshed. `reload()` wrote the new server values into
//      the refs BEFORE the state updaters ran, so every draft read as touched
//      and none was ever replaced by a fresh read;
//   2. the Daytona fold and the field inside it were both named "Daytona
//      Sandbox" — a labelled region and a control sharing one accessible name.
//
// The rules themselves are NOT re-tested here: a second copy of those
// assertions would be a second opinion about one rule.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { getJSON, postJSON, toast } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  authHeaders: (h?: HeadersInit) => new Headers(h),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: vi.fn() }),
}));

import { ExecutionProfilesV2 } from "@/components/v2/fleet/execution-profiles";

const inventory = {
  host_os: "linux",
  host_arch: "amd64",
  count: 2,
  routed_count: 1,
  supported_count: 1,
  degraded_count: 1,
  profiles: [
    {
      id: "local",
      name: "Local host",
      summary: "Direct host execution.",
      status: "supported",
      routed: true,
      requested_isolation: "none",
      effective_isolation: "none",
      tools: ["shell"],
      backends: ["host process"],
      filesystem: "workspace",
      network: "host network",
      secrets: "not forwarded",
      limits: ["timeout"],
      cleanup: "tool-specific",
    },
    {
      id: "docker",
      name: "Docker/OCI",
      summary: "Container-backed execution.",
      status: "planned",
      routed: false,
      degraded: true,
      degrade_reason: "container execution is not routed yet",
      requested_isolation: "container",
      effective_isolation: "not_routed",
      tools: [],
      backends: ["Docker or Podman"],
      filesystem: "bind mount",
      network: "container network",
      secrets: "declared mounts only",
      limits: ["cpu", "memory"],
      cleanup: "container cleanup",
    },
  ],
};

const report = {
  count: 2,
  ok_count: 1,
  warning_count: 1,
  fail_count: 0,
  routable_run_profiles: ["local"],
  checks: [
    {
      id: "local.profile",
      profile_id: "local",
      status: "ok",
      title: "local runtime profile",
      detail: "direct host execution tools are routable",
      routed: true,
    },
    {
      id: "docker.backend",
      profile_id: "docker",
      status: "warning",
      title: "Docker/OCI profile",
      detail: "docker is on PATH, but AGEZT does not route this execution profile yet",
      next: "wire this backend into the tool execution path before advertising it as selectable",
      backend_available: true,
      backend: "docker",
    },
  ],
};

/** The daemon's config values, as the test may change them between reads. */
const server = {
  allow: "local,warden",
  deny: "",
  /** Per-env overrides a test needs: another value, or an environment pin. */
  values: {} as Record<string, string>,
  pinned: {} as Record<string, boolean>,
};

function configFields() {
  const base: Array<[string, string]> = [
    ["AGEZT_EXEC_PROFILE_ALLOW", server.allow],
    ["AGEZT_EXEC_PROFILE_DENY", server.deny],
    ["AGEZT_EXEC_SSH", "on"],
    ["AGEZT_EXEC_SSH_TARGET", "deploy@example.com"],
    ["AGEZT_EXEC_SSH_WORKDIR", "/srv/app"],
    ["AGEZT_EXEC_SSH_IDENTITY", ""],
    ["AGEZT_EXEC_SSH_PORT", ""],
    ["AGEZT_EXEC_SSH_STRICT_HOST_KEY", "accept-new"],
    ["AGEZT_EXEC_K8S", "on"],
    ["AGEZT_EXEC_K8S_CONTEXT", "prod"],
    ["AGEZT_EXEC_K8S_NAMESPACE", "agents"],
    ["AGEZT_EXEC_K8S_POD", "runner-0"],
    ["AGEZT_EXEC_K8S_CONTAINER", "worker"],
    ["AGEZT_EXEC_K8S_WORKDIR", "/workspace"],
    ["AGEZT_EXEC_MODAL", "on"],
    ["AGEZT_EXEC_MODAL_REF", "app.py::main"],
    ["AGEZT_EXEC_MODAL_IMAGE", ""],
    ["AGEZT_EXEC_MODAL_ENVIRONMENT", "prod"],
    ["AGEZT_EXEC_MODAL_ADD_PYTHON", ""],
    ["AGEZT_EXEC_MODAL_WORKDIR", "/workspace"],
    ["AGEZT_EXEC_DAYTONA", "on"],
    ["AGEZT_EXEC_DAYTONA_SANDBOX", "sandbox-1"],
    ["AGEZT_EXEC_DAYTONA_WORKDIR", "/workspace"],
    ["AGEZT_WARDEN_DOCKER", ""],
    ["AGEZT_WARDEN_DOCKER_RUNTIME", "docker"],
    ["AGEZT_WARDEN_DOCKER_IMAGE", "python:3.12-slim"],
    ["AGEZT_WARDEN_DOCKER_NETWORK", "none"],
    ["AGEZT_EXEC_ENV_LOCAL", "SAFE_LOCAL"],
    ["AGEZT_EXEC_ENV_WARDEN", ""],
    ["AGEZT_EXEC_ENV_DOCKER", "SAFE_DOCKER"],
    ["AGEZT_EXEC_SECRET_ENV_LOCAL", "GITHUB_TOKEN"],
    ["AGEZT_EXEC_SECRET_ENV_WARDEN", ""],
    ["AGEZT_EXEC_SECRET_ENV_DOCKER", "OPENAI_API_KEY"],
    ["AGEZT_EXEC_SECRET_FILES_LOCAL", ""],
    ["AGEZT_EXEC_SECRET_FILES_WARDEN", ""],
    ["AGEZT_EXEC_SECRET_FILES_DOCKER", "OPENAI_API_KEY:openai.key"],
    ["AGEZT_EXEC_REMOTE_SECRET_POLICY", "deny"],
    ["AGEZT_REMOTE_EVENT_MIRROR", ""],
    ["AGEZT_REMOTE_ARTIFACT_BYTES", ""],
  ];
  return base.map(([env, value]) => {
    const v = env in server.values ? server.values[env] : value;
    return { env, value: v, set: v !== "", env_pinned: !!server.pinned[env] };
  });
}

const configLoads = () => getJSON.mock.calls.filter((c) => c[0] === "/api/config/values").length;

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  toast.mockReset();
  // The daemon remembers a write, the way the real one would — so a re-read
  // after a Save answers with what was saved.
  postJSON.mockImplementation((_path: string, body: { name: string; value: string }) => {
    if (body.name === "AGEZT_EXEC_PROFILE_ALLOW") server.allow = body.value;
    else if (body.name === "AGEZT_EXEC_PROFILE_DENY") server.deny = body.value;
    else server.values[body.name] = body.value;
    return Promise.resolve({ applied: "live", saved: true });
  });
  server.allow = "local,warden";
  server.deny = "";
  server.values = {};
  server.pinned = {};
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/execution_profiles") return Promise.resolve(inventory);
    if (path === "/api/execution_profile_check") return Promise.resolve(report);
    if (path === "/api/config/values") return Promise.resolve({ fields: configFields() });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

afterEach(cleanup);

/** The table's body rows, in order — the header row excluded. */
function profileRows(): HTMLElement[] {
  const table = screen.getByRole("table", {
    name: "The execution profiles this daemon can run an agent under",
  });
  return within(table).getAllByRole("row").slice(1);
}

async function renderRow() {
  render(<ExecutionProfilesV2 />);
  await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());
}

describe("the V2 execution-profiles row", () => {
  it("leads with the census in tiles, so the totals are read before the rows", async () => {
    await renderRow();
    // Each tile is found by the hint that says what it counts, so an assertion
    // cannot accidentally read a row's number.
    const tile = (hint: string) => within(screen.getByTitle(hint));
    expect(tile("Every execution profile the daemon advertises").getByText("2")).toBeTruthy();
    expect(tile("Profiles a run may currently be routed to").getByText("1")).toBeTruthy();
    expect(tile("Profiles the health report calls routable").getByText("1")).toBeTruthy();
    expect(tile("Profiles whose backends this host can actually run").getByText("1")).toBeTruthy();
    expect(tile("Health checks that need a look").getByText("1")).toBeTruthy();
    expect(tile("Health checks that failed").getByText("0")).toBeTruthy();

    // The same tiles, over a report that actually FAILED a check. A census
    // only ever read against a clean report cannot tell a tile that counts
    // failures from a tile that prints a zero — both answer `0` there.
    cleanup();
    const failing = {
      ...report,
      fail_count: 1,
      checks: [
        ...report.checks,
        {
          id: "local.sandbox",
          profile_id: "local",
          status: "fail",
          title: "local sandbox runtime",
          detail: "the host has no sandbox runtime to confine a run under",
          routed: true,
        },
      ],
    };
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/execution_profiles") return Promise.resolve(inventory);
      if (path === "/api/execution_profile_check") return Promise.resolve(failing);
      if (path === "/api/config/values") return Promise.resolve({ fields: configFields() });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<ExecutionProfilesV2 />);
    await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());

    expect(within(screen.getByTitle("Health checks that failed")).getByText("1")).toBeTruthy();
    // A failing check does not move a number this tile does not own.
    expect(within(screen.getByTitle("Health checks that need a look")).getByText("1")).toBeTruthy();
  });

  it("names the host this daemon runs on", async () => {
    await renderRow();
    expect(screen.getByText("linux/amd64 — what this daemon can run an agent under.")).toBeTruthy();
  });

  it("prints the profiles as a table whose columns say what they count", async () => {
    await renderRow();
    const table = screen.getByRole("table", {
      name: "The execution profiles this daemon can run an agent under",
    });
    for (const column of ["Profile", "Status", "Isolation", "Routing", "Checks"]) {
      expect(within(table).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    const [local, docker] = profileRows();
    expect(within(local).getByRole("button", { name: "Local host" })).toBeTruthy();
    expect(within(local).getByText("supported")).toBeTruthy();
    expect(within(local).getByText("routed")).toBeTruthy();
    expect(within(local).getByText("selectable")).toBeTruthy();
    expect(within(local).queryByText("degraded")).toBeNull();

    // A planned, degraded, unrouted profile says all three, and is NOT
    // selectable even though the daemon answered the check.
    expect(within(docker).getByText("planned")).toBeTruthy();
    expect(within(docker).getByText("degraded")).toBeTruthy();
    expect(within(docker).getByText("not routed")).toBeTruthy();
    expect(within(docker).queryByText("selectable")).toBeNull();
  });

  it("opens a profile's details and its own checks, and closes them again", async () => {
    await renderRow();
    const toggle = within(profileRows()[0]).getByRole("button", { name: "Local host" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText("host network")).toBeTruthy());
    // The stored fields, once — and the check that belongs to this profile.
    for (const term of ["isolation", "tools", "backends", "limits", "filesystem", "network", "secrets", "cleanup"]) {
      expect(screen.getByText(term)).toBeTruthy();
    }
    expect(screen.getByText("local runtime profile")).toBeTruthy();
    // This profile's own fields — and not the other profile's.
    expect(screen.getByText("tool-specific")).toBeTruthy();
    expect(screen.queryByText("container cleanup")).toBeNull();
    expect(screen.queryByText("bind mount")).toBeNull();

    fireEvent.click(within(profileRows()[0]).getByRole("button", { name: "Local host" }));
    await waitFor(() => expect(screen.queryByText("host network")).toBeNull());
  });

  it("shows the health problems first and folds everything that passed", async () => {
    await renderRow();
    expect(screen.getByText("Health checks")).toBeTruthy();
    expect(screen.getByText("1 warn")).toBeTruthy();
    // The warning is on screen; the passing check is behind one line.
    expect(screen.getByText("Docker/OCI profile")).toBeTruthy();
    expect(screen.getByText(/wire this backend into the tool execution path/)).toBeTruthy();
    expect(screen.queryByText("local runtime profile")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "1 passing" }));
    await waitFor(() => expect(screen.getByText("local runtime profile")).toBeTruthy());
  });

  it("says there are no profiles rather than printing an empty table", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/execution_profiles")
        return Promise.resolve({ host_os: "linux", host_arch: "amd64", count: 0, profiles: [] });
      if (path === "/api/execution_profile_check") return Promise.resolve(report);
      if (path === "/api/config/values") return Promise.resolve({ fields: configFields() });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<ExecutionProfilesV2 />);
    await waitFor(() => expect(screen.getByText("No execution profiles")).toBeTruthy());
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("reports a failed read instead of rendering an empty page, and the retry is real", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/execution_profiles") return Promise.reject(new Error("daemon unreachable"));
      if (path === "/api/execution_profile_check") return Promise.resolve(report);
      if (path === "/api/config/values") return Promise.resolve({ fields: configFields() });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<ExecutionProfilesV2 />);
    await waitFor(() => expect(screen.getByText("daemon unreachable")).toBeTruthy());
    expect(screen.queryByRole("table")).toBeNull();

    getJSON.mockImplementation((path: string) => {
      if (path === "/api/execution_profiles") return Promise.resolve(inventory);
      if (path === "/api/execution_profile_check") return Promise.resolve(report);
      if (path === "/api/config/values") return Promise.resolve({ fields: configFields() });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());
    expect(screen.queryByText("daemon unreachable")).toBeNull();
  });

  it("draws NO configuration form until a dialog is opened", async () => {
    await renderRow();
    // The 37 backend fields used to be in this scroll. They are a dialog now,
    // so the page leads with the answers instead of the forms.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByLabelText("SSH Target")).toBeNull();
    expect(screen.queryByLabelText("Remote Secret Policy")).toBeNull();
  });

  it("opens the shared run policy dialog as a MODAL, and Escape closes it", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    const dialog = await screen.findByRole("dialog");
    // Radix puts `aria-hidden` on everything outside the panel but never writes
    // `aria-modal` itself, so the V2 skin does (see `ui/v2/dialog.tsx`).
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(within(dialog).getByText("Selectable now: local")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says there is nothing to save until a policy side changes, then writes only that side", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    await screen.findByLabelText("Allow");
    expect(screen.getByText("Nothing to save.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save run policy" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Deny"), { target: { value: "docker" } });
    await waitFor(() => expect(screen.getByText("1 value to save")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save run policy" }));

    // The WHOLE list, not "this one is absent": a Save that also rewrote the
    // untouched allow list would still satisfy a "not called with" assertion.
    await waitFor(() => expect(postJSON.mock.calls.length).toBe(1));
    expect(postJSON.mock.calls.map((c) => c[1])).toEqual([
      { name: "AGEZT_EXEC_PROFILE_DENY", value: "docker" },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // A save RE-READS the daemon: reopening the dialog shows the daemon's own
    // answer, and there is nothing left to save.
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    expect(((await screen.findByLabelText("Deny")) as HTMLInputElement).value).toBe("docker");
    expect(screen.getByText("Nothing to save.")).toBeTruthy();
  });

  it("opens the backend folds the daemon's own enabled flags ask for", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    // The form says how many values it holds, from the one list it is built
    // from — a count written down anywhere else would drift from the form.
    expect(
      screen.getByText("37 configuration values — saved ones apply on the next run."),
    ).toBeTruthy();
    // SSH, Kubernetes, Modal and Daytona are enabled, so their folds arrive
    // open; Docker is disabled, so its fold is one line until it is opened.
    expect(await screen.findByLabelText("SSH Target")).toBeTruthy();
    expect(screen.getByLabelText("K8s Pod")).toBeTruthy();
    expect(screen.getByLabelText("Daytona Sandbox")).toBeTruthy();
    expect(screen.queryByLabelText("Docker Runtime")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Docker/OCI" }));
    await waitFor(() => expect(screen.getByLabelText("Docker Runtime")).toBeTruthy());
  });

  it("saves exactly the backend values that changed", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    fireEvent.change(await screen.findByLabelText("SSH Target"), {
      target: { value: "ops@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remote AGEZT" }));
    fireEvent.click(screen.getByLabelText("Remote Secret Policy"));
    fireEvent.click(screen.getByRole("option", { name: "metadata" }));

    await waitFor(() => expect(screen.getByText("2 values to save")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save backend config" }));

    await waitFor(() => expect(postJSON.mock.calls.length).toBe(2));
    expect(postJSON.mock.calls.map((c) => c[1])).toEqual([
      { name: "AGEZT_EXEC_SSH_TARGET", value: "ops@example.com" },
      { name: "AGEZT_EXEC_REMOTE_SECRET_POLICY", value: "metadata" },
    ]);
  });

  it("refreshes an untouched draft when a fresh read brings new values", async () => {
    // The defect this fixes: the draft was compared against the refs AFTER
    // they had been overwritten, so every draft read as touched and none ever
    // refreshed — the dialog kept the values it was first opened with.
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    expect(((await screen.findByLabelText("Allow")) as HTMLInputElement).value).toBe("local,warden");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    server.allow = "local,warden,docker";
    const before = configLoads();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(configLoads()).toBe(before + 1));

    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    expect(((await screen.findByLabelText("Allow")) as HTMLInputElement).value).toBe(
      "local,warden,docker",
    );
  });

  it("keeps a draft the operator has touched, and still lets the untouched side follow", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    fireEvent.change(await screen.findByLabelText("Deny"), { target: { value: "docker" } });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    server.allow = "local,warden,docker";
    const before = configLoads();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(configLoads()).toBe(before + 1));

    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    // The side the operator edited is theirs — a poll must not throw away work
    // the Save button is offering to write. The side they never edited follows
    // the daemon, so the Save writes ONE value and never reverts the daemon's
    // own change.
    expect(((await screen.findByLabelText("Deny")) as HTMLInputElement).value).toBe("docker");
    expect((screen.getByLabelText("Allow") as HTMLInputElement).value).toBe("local,warden,docker");
    expect(screen.getByText("1 value to save")).toBeTruthy();
  });

  it("refreshes an untouched BACKEND draft when a fresh read brings new values", async () => {
    // The same defect, in the other form: with the refs overwritten before the
    // updaters ran, a backend value that arrived after mount never reached the
    // draft — and the fold that follows its enabled flag never opened.
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    expect(((await screen.findByLabelText("SSH Target")) as HTMLInputElement).value).toBe(
      "deploy@example.com",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    server.values["AGEZT_EXEC_SSH_TARGET"] = "moved@example.com";
    const before = configLoads();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(configLoads()).toBe(before + 1));

    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    expect(((await screen.findByLabelText("SSH Target")) as HTMLInputElement).value).toBe(
      "moved@example.com",
    );
  });

  it("writes the daemon's default as the EMPTY string when the blank choice is picked", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    fireEvent.click(screen.getByRole("button", { name: "Remote AGEZT" }));
    // The daemon holds "deny"; picking the blank choice means "the daemon's own
    // default", and the model has no unset — so the write is the empty string.
    fireEvent.click(screen.getByLabelText("Remote Secret Policy"));
    fireEvent.click(screen.getByRole("option", { name: "default (deny)" }));

    await waitFor(() => expect(screen.getByText("1 value to save")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save backend config" }));
    await waitFor(() => expect(postJSON.mock.calls.length).toBe(1));
    expect(postJSON.mock.calls.map((c) => c[1])).toEqual([
      { name: "AGEZT_EXEC_REMOTE_SECRET_POLICY", value: "" },
    ]);
  });

  it("names the blank choice for what the daemon's default means, and shows a value it does not offer", async () => {
    server.values["AGEZT_REMOTE_ARTIFACT_BYTES"] = "sideways";
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    fireEvent.click(screen.getByRole("button", { name: "Remote AGEZT" }));

    // An empty value must read as the daemon's default, in the field's own
    // words — not as the sentinel that carries it.
    expect(screen.getByLabelText("Remote Event Mirror").textContent).toBe("default (off)");
    // And a value this list does not offer is still OFFERED: a select that
    // silently falls back to the default hides what the daemon holds.
    fireEvent.click(screen.getByLabelText("Remote Artifact Bytes"));
    expect(await screen.findByRole("option", { name: "sideways" })).toBeTruthy();
  });

  it("draws a pinned value disabled and says the environment owns it", async () => {
    server.pinned["AGEZT_EXEC_SSH_TARGET"] = true;
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));
    // The label carries the pin, so it reads "SSH Target external".
    const target = (await screen.findByLabelText(/^SSH Target/)) as HTMLInputElement;
    expect(target.disabled).toBe(true);
    // A control that looks editable and is not wastes the operator's time.
    expect(screen.getAllByText("external").length).toBeGreaterThan(0);
  });

  it("says both sides are pinned when the environment owns the whole policy", async () => {
    server.pinned["AGEZT_EXEC_PROFILE_ALLOW"] = true;
    server.pinned["AGEZT_EXEC_PROFILE_DENY"] = true;
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    await screen.findByLabelText(/^Allow/);
    expect(screen.getByText("Both sides are pinned by the environment.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save run policy" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getAllByText("external").length).toBeGreaterThan(0);
    // The dialog's own badge says who owns this form — and a pinned form is not
    // "live", whatever the fields say.
    expect(screen.queryByText("live")).toBeNull();
    expect((screen.getByLabelText(/^Allow/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Deny/) as HTMLInputElement).disabled).toBe(true);
  });

  it("reports a save the daemon refused, and keeps the dialog open", async () => {
    postJSON.mockRejectedValue(new Error("config is read-only"));
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    fireEvent.change(await screen.findByLabelText("Deny"), { target: { value: "docker" } });
    fireEvent.click(screen.getByRole("button", { name: "Save run policy" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("config is read-only", "error"));
    // The work is still on screen: closing the dialog would throw it away.
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByLabelText("Deny") as HTMLInputElement).value).toBe("docker");
  });
});
