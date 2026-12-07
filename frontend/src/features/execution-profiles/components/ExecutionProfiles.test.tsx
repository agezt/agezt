// @vitest-environment jsdom
// The legacy execution-profiles page — its own chrome, the shared rules and the
// shared dialogs.
//
// WHAT THIS FILE IS
//
// V2-3e-2b moved the rules and the types up to `lib/executionprofiles.ts` (their
// own tests are in `src/lib/executionprofiles.test.ts`) and moved the two
// configuration forms into `components/v2/fleet/execution-profile-dialogs.tsx`,
// which the legacy page OPENS rather than draws. So this file no longer tests
// the helpers — a second copy of those assertions would be a second opinion
// about one rule — and it no longer expects the backend fields to be in the
// DOM before anything is opened.
//
// What it still pins is what the legacy page must keep saying and doing: its
// inventory rows, its health panel, the declutter law, and the two saves.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

import { ExecutionProfiles } from "@/features/execution-profiles/components/ExecutionProfiles";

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

const configValues = {
  fields: [
    { env: "AGEZT_EXEC_PROFILE_ALLOW", value: "local,warden", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_PROFILE_DENY", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_SSH", value: "on", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_SSH_TARGET", value: "deploy@example.com", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_SSH_WORKDIR", value: "/srv/app", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_SSH_IDENTITY", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_SSH_PORT", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_SSH_STRICT_HOST_KEY", value: "accept-new", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_K8S", value: "on", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_K8S_CONTEXT", value: "prod", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_K8S_NAMESPACE", value: "agents", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_K8S_POD", value: "runner-0", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_K8S_CONTAINER", value: "worker", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_K8S_WORKDIR", value: "/workspace", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_MODAL", value: "on", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_MODAL_REF", value: "app.py::main", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_MODAL_IMAGE", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_MODAL_ENVIRONMENT", value: "prod", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_MODAL_ADD_PYTHON", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_MODAL_WORKDIR", value: "/workspace", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_DAYTONA", value: "on", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_DAYTONA_SANDBOX", value: "sandbox-1", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_DAYTONA_WORKDIR", value: "/workspace", set: true, env_pinned: false },
    { env: "AGEZT_WARDEN_DOCKER", value: "", set: false, env_pinned: false },
    { env: "AGEZT_WARDEN_DOCKER_RUNTIME", value: "docker", set: true, env_pinned: false },
    { env: "AGEZT_WARDEN_DOCKER_IMAGE", value: "python:3.12-slim", set: true, env_pinned: false },
    { env: "AGEZT_WARDEN_DOCKER_NETWORK", value: "none", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_ENV_LOCAL", value: "SAFE_LOCAL", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_ENV_WARDEN", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_ENV_DOCKER", value: "SAFE_DOCKER", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_SECRET_ENV_LOCAL", value: "GITHUB_TOKEN", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_SECRET_ENV_WARDEN", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_SECRET_ENV_DOCKER", value: "OPENAI_API_KEY", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_SECRET_FILES_LOCAL", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_SECRET_FILES_WARDEN", value: "", set: false, env_pinned: false },
    { env: "AGEZT_EXEC_SECRET_FILES_DOCKER", value: "OPENAI_API_KEY:openai.key", set: true, env_pinned: false },
    { env: "AGEZT_EXEC_REMOTE_SECRET_POLICY", value: "deny", set: true, env_pinned: false },
    { env: "AGEZT_REMOTE_EVENT_MIRROR", value: "", set: false, env_pinned: false },
    { env: "AGEZT_REMOTE_ARTIFACT_BYTES", value: "", set: false, env_pinned: false },
  ],
};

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
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/execution_profiles") return Promise.resolve(inventory);
    if (path === "/api/execution_profile_check") return Promise.resolve(report);
    if (path === "/api/config/values") return Promise.resolve(configValues);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
  postJSON.mockResolvedValue({ applied: "live", saved: true });
});

afterEach(() => {
  cleanup();
  getJSON.mockReset();
  postJSON.mockReset();
});

describe("ExecutionProfiles view", () => {
  it("renders inventory rows with health check details", async () => {
    render(<ExecutionProfiles />);

    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/execution_profiles"));
    expect(getJSON).toHaveBeenCalledWith("/api/execution_profile_check");

    expect(screen.getByText("Execution Profiles")).toBeTruthy();
    expect(screen.getByText("linux/amd64")).toBeTruthy();
    expect(screen.getByText("Local host")).toBeTruthy();
    expect(screen.getAllByText("Docker/OCI").length).toBeGreaterThan(0);
    expect(screen.getByText("selectable")).toBeTruthy();
    expect(screen.getAllByText("local runtime profile").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/docker is on PATH/).length).toBeGreaterThan(0);
    // Declutter law: each row folds one raw "details" KeyValue — no
    // "not declared" filler cells, empty fields are simply skipped.
    expect(screen.getAllByText("details").length).toBeGreaterThan(0);
    expect(screen.getAllByText("isolation").length).toBeGreaterThan(0);
    expect(screen.queryByText("not declared")).toBeNull();
  });

  it("draws NO configuration form until a dialog is opened", async () => {
    render(<ExecutionProfiles />);
    await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());
    // The 37 backend fields used to be in this scroll. They are a dialog now,
    // so the page leads with the answers instead of the forms.
    expect(screen.queryByLabelText("SSH Target")).toBeNull();
    expect(screen.queryByLabelText("Remote Secret Policy")).toBeNull();
  });

  it("opens the shared run policy dialog and saves a changed deny list", async () => {
    render(<ExecutionProfiles />);
    await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    const deny = await screen.findByLabelText("Deny");
    fireEvent.change(deny, { target: { value: "docker" } });
    fireEvent.click(screen.getByRole("button", { name: "Save run policy" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_PROFILE_DENY",
        value: "docker",
      }),
    );
    // Only the side that changed is written — the WHOLE list, not "this one is
    // absent": a Save that also rewrote the untouched allow list would still
    // satisfy a "not called with" assertion.
    await waitFor(() => expect(postJSON.mock.calls.length).toBe(1));
    expect(postJSON.mock.calls.map((c) => c[1].name)).toEqual(["AGEZT_EXEC_PROFILE_DENY"]);
    expect(postJSON.mock.calls.map((c) => c[1].value)).toEqual(["docker"]);
  });

  it("opens the shared backend dialog and saves the changed values", async () => {
    render(<ExecutionProfiles />);
    await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Backend config" }));

    // The folds follow the daemon's enabled flags, so SSH is already open.
    const target = await screen.findByLabelText("SSH Target");
    fireEvent.change(target, { target: { value: "ops@example.com" } });
    fireEvent.change(screen.getByLabelText("K8s Pod"), { target: { value: "runner-1" } });
    fireEvent.change(screen.getByLabelText("Modal Ref"), { target: { value: "worker.py::main" } });
    fireEvent.change(screen.getByLabelText("Daytona Sandbox"), { target: { value: "sandbox-2" } });

    // Env passthrough and Remote AGEZT are closed until the operator opens them.
    fireEvent.click(screen.getByRole("button", { name: "Env Passthrough" }));
    fireEvent.change(screen.getByLabelText("Docker Env"), { target: { value: "SAFE_DOCKER, CI" } });
    fireEvent.change(screen.getByLabelText("Docker Secret Files"), {
      target: { value: "OPENAI_API_KEY:openai.key, GITHUB_TOKEN" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Remote AGEZT" }));
    fireEvent.click(screen.getByLabelText("Remote Secret Policy"));
    fireEvent.click(screen.getByRole("option", { name: "metadata" }));
    fireEvent.click(screen.getByLabelText("Remote Event Mirror"));
    fireEvent.click(screen.getByRole("option", { name: "redacted" }));
    fireEvent.click(screen.getByLabelText("Remote Artifact Bytes"));
    fireEvent.click(screen.getByRole("option", { name: "allow" }));

    fireEvent.click(screen.getByRole("button", { name: "Save backend config" }));

    await waitFor(() => {
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_SSH_TARGET",
        value: "ops@example.com",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_K8S_POD",
        value: "runner-1",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_MODAL_REF",
        value: "worker.py::main",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_DAYTONA_SANDBOX",
        value: "sandbox-2",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_ENV_DOCKER",
        value: "SAFE_DOCKER, CI",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_SECRET_FILES_DOCKER",
        value: "OPENAI_API_KEY:openai.key, GITHUB_TOKEN",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_EXEC_REMOTE_SECRET_POLICY",
        value: "metadata",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_REMOTE_EVENT_MIRROR",
        value: "redacted",
      });
      expect(postJSON).toHaveBeenCalledWith("/api/config/set", {
        name: "AGEZT_REMOTE_ARTIFACT_BYTES",
        value: "allow",
      });
    });
  });

  it("reports a save the daemon refused, and keeps the dialog open", async () => {
    postJSON.mockRejectedValue(new Error("config is read-only"));
    render(<ExecutionProfiles />);
    await waitFor(() => expect(screen.getByText("Local host")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Run policy" }));
    fireEvent.change(await screen.findByLabelText("Deny"), { target: { value: "docker" } });
    fireEvent.click(screen.getByRole("button", { name: "Save run policy" }));

    // The legacy page has no toast: it reports the refusal in its own error
    // line, and it does not close the dialog over work the operator can retry.
    await waitFor(() => expect(screen.getByText("config is read-only")).toBeTruthy());
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByLabelText("Deny") as HTMLInputElement).value).toBe("docker");
  });
});
