// @vitest-environment jsdom
// The Diagnostics tab's capability control — the policy form, the four presets,
// the config-center access table and the effective tool-access table.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7g moves the form up out of `agentdetail/CapabilityPanel.tsx` and
// `agentdetail/capability.tsx`. Every control here is a WRITE with a path and a
// payload: `/api/agents/capabilities` carries eleven fields and
// `/api/configcenter/access` carries the two allow/exclude lists. A port that
// renamed one field, dropped a trim, or reordered the presets' writes would
// still look identical — so these tests read the DOM for the payload and for
// the daemon's own sentences, not for the pixels.
//
// The panel that owns this form is `agent-diag-panel.test.tsx`; the shell that
// folds both is `v2agentdetail.test.tsx`.
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const mocked = vi.hoisted(() => ({ postJSON: vi.fn() }));
vi.mock("@/app/api", () => ({
  postJSON: (...a: unknown[]) => mocked.postJSON(...a),
  getJSON: vi.fn(),
}));

import { UIProvider } from "@/components/feedback";
import { DiagCapabilityPanel } from "@/components/v2/fleet/agent-diag-capability";
import { type AgentProfile } from "@/lib/agentshared";
import {
  type AgentConfigPermissionRow,
  type AgentPermissionsSnapshot,
  type ToolCatalogRow,
} from "@/lib/agentdetailshared";

type ConfigEntry = NonNullable<AgentPermissionsSnapshot["config_entries"]>[number];

afterEach(cleanup);
beforeEach(() => {
  mocked.postJSON.mockReset();
  mocked.postJSON.mockResolvedValue({});
});

function profile(over: Partial<AgentProfile> = {}): AgentProfile {
  return { slug: "ops", name: "Ops", enabled: true, ...over } as AgentProfile;
}

function snapshot(over: Partial<AgentPermissionsSnapshot> = {}): AgentPermissionsSnapshot {
  return { permissions: [], config_entries: [], ...over };
}

function configRow(over: Partial<AgentConfigPermissionRow> = {}): ConfigEntry {
  return {
    key: "a-runtime",
    rating: "internal",
    visible: true,
    owned: true,
    source: "config_allowed",
    reason: "",
    allowed_agents: [],
    excluded_agents: [],
    description: "",
    ...over,
  } as ConfigEntry;
}

function tool(over: Partial<ToolCatalogRow> = {}): ToolCatalogRow {
  return { name: "memory", description: "remember", capability: "memory", ...over } as ToolCatalogRow;
}

function panel(props: Partial<ComponentProps<typeof DiagCapabilityPanel>> = {}) {
  const onChanged = vi.fn();
  render(
    <UIProvider>
      <DiagCapabilityPanel
        slug="ops"
        profile={profile()}
        toolCatalog={[]}
        edictLevels={{}}
        agentPermissions={snapshot()}
        busy={false}
        onChanged={onChanged}
        {...props}
      />
    </UIProvider>,
  );
  return { onChanged };
}

function inputValue(label: string): string {
  return (screen.getByLabelText(label) as HTMLInputElement).value;
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

describe("the form's defaults", () => {
  it("fills every field from the profile and its noise policy", () => {
    panel({
      profile: profile({
        trust_ceiling: "L2",
        tool_allow: ["memory"],
        tool_deny: ["notify"],
        memory_scope: "agent/ops",
        workdir: "agents/ops",
        max_cost_mc: 50_000_000,
        max_daily_mc: 500_000_000,
        config_overrides: { AGEZT_MODE: "quiet" },
        noise_policy: {
          silent_on_success: true,
          disable_memory_writes: true,
          min_notify_severity: "warning",
          min_notify_interval_sec: 3600,
        },
      }),
    });

    expect(screen.getByRole("radio", { name: /L2/ }).getAttribute("aria-checked")).toBe("true");
    expect(inputValue("Tools it may use")).toBe("memory");
    expect(inputValue("Tools it may not use")).toBe("notify");
    expect(inputValue("Where its memory is kept")).toBe("agent/ops");
    expect(inputValue("Work folder")).toBe("agents/ops");
    expect(inputValue("Highest cost of a run ($)")).toBe("0.05");
    expect(inputValue("Highest cost of a day ($)")).toBe("0.5");
    expect(inputValue("Settings of its own")).toBe("AGEZT_MODE=quiet");
    expect(inputValue("Seconds between two notices")).toBe("3600");
    expect(screen.getByRole("switch", { name: "Say nothing when all went well" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: "Do not write to memory" }).getAttribute("aria-checked")).toBe("true");
    // The "blocked" caption is the switch's own second line, not a hidden input.
    expect(screen.getByRole("radio", { name: "Warnings" }).getAttribute("aria-checked")).toBe("true");
  });

  it("falls back to L4, an open posture and zero cooldown when the profile is silent", () => {
    panel();

    expect(screen.getByRole("radio", { name: /L4/ }).getAttribute("aria-checked")).toBe("true");
    expect(inputValue("Tools it may use")).toBe("");
    expect(inputValue("Tools it may not use")).toBe("");
    expect(inputValue("Where its memory is kept")).toBe("");
    expect(inputValue("Work folder")).toBe("");
    expect(inputValue("Highest cost of a run ($)")).toBe("");
    expect(inputValue("Highest cost of a day ($)")).toBe("");
    expect(inputValue("Settings of its own")).toBe("");
    expect(inputValue("Seconds between two notices")).toBe("0");
    expect(screen.getByRole("switch", { name: "Say nothing when all went well" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "Do not write to memory" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("radio", { name: "Everything" }).getAttribute("aria-checked")).toBe("true");
  });

  it("reloads its drafts when the shell hands it a new profile", () => {
    const onChanged = vi.fn();
    const ui = (p: AgentProfile) => (
      <UIProvider>
        <DiagCapabilityPanel
          slug="ops"
          profile={p}
          toolCatalog={[]}
          edictLevels={{}}
          agentPermissions={snapshot()}
          busy={false}
          onChanged={onChanged}
        />
      </UIProvider>
    );
    const { rerender } = render(ui(profile({ tool_allow: ["memory"], trust_ceiling: "L4" })));

    expect(inputValue("Tools it may use")).toBe("memory");
    rerender(ui(profile({ tool_allow: ["shell"], trust_ceiling: "L1", memory_scope: "team/ops" })));

    expect(inputValue("Tools it may use")).toBe("shell");
    expect(inputValue("Where its memory is kept")).toBe("team/ops");
    expect(screen.getByRole("radio", { name: /L1/ }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("saving the capability policy", () => {
  it("sends the whole policy — trimmed, converted and normalized — and refreshes the shell", async () => {
    const { onChanged } = panel({
      profile: profile({
        trust_ceiling: "L2",
        tool_allow: ["memory"],
        tool_deny: ["notify"],
        memory_scope: "agent/ops",
        workdir: "agents/ops",
        max_cost_mc: 50_000_000,
        max_daily_mc: 500_000_000,
        config_overrides: { AGEZT_MODE: "old" },
      }),
    });

    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Trust ceiling" })).getByRole("radio", { name: /L3/ }));
    fireEvent.change(screen.getByLabelText("Tools it may use"), { target: { value: "memory, shell" } });
    fireEvent.change(screen.getByLabelText("Tools it may not use"), { target: { value: "notify, browser" } });
    fireEvent.change(screen.getByLabelText("Where its memory is kept"), { target: { value: " team/ops " } });
    fireEvent.change(screen.getByLabelText("Work folder"), { target: { value: " agents/ops-lab " } });
    fireEvent.change(screen.getByLabelText("Highest cost of a run ($)"), { target: { value: "0.25" } });
    fireEvent.change(screen.getByLabelText("Highest cost of a day ($)"), { target: { value: "2.5" } });
    fireEvent.change(screen.getByLabelText("Settings of its own"), {
      target: { value: "AGEZT_MODE=new\nAGEZT_PROVIDER=openai" },
    });
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Notify level" })).getByRole("radio", { name: "Warnings" }));
    fireEvent.change(screen.getByLabelText("Seconds between two notices"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("switch", { name: "Say nothing when all went well" }));
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/agents/capabilities", {
        ref: "ops",
        trust_ceiling: "L3",
        tool_allow: ["memory", "shell"],
        tool_deny: ["notify", "browser"],
        memory_scope: "team/ops",
        workdir: "agents/ops-lab",
        max_cost_mc: 250_000_000,
        max_daily_mc: 2_500_000_000,
        noise_policy: {
          silent_on_success: true,
          disable_memory_writes: false,
          min_notify_severity: "warning",
          min_notify_interval_sec: 120,
        },
        config_overrides: { AGEZT_MODE: "new", AGEZT_PROVIDER: "openai" },
      }),
    );
    await waitFor(() => expect(screen.getByText("ops capability policy updated")).toBeTruthy());
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("keeps memory out of the allowlist and in the denylist when memory writes are blocked", async () => {
    panel({
      profile: profile({
        tool_allow: ["memory", "shell"],
        tool_deny: [],
        noise_policy: {
          silent_on_success: false,
          disable_memory_writes: true,
          min_notify_severity: "info",
          min_notify_interval_sec: 0,
        },
      }),
    });

    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          ref: "ops",
          tool_allow: ["shell"],
          tool_deny: ["memory"],
        }),
      ),
    );
  });

  it("refuses a tool that is both allowed and denied, before the daemon sees it", async () => {
    const { onChanged } = panel({
      profile: profile({ tool_allow: ["memory"], tool_deny: [] }),
    });

    fireEvent.change(screen.getByLabelText("Tools it may not use"), { target: { value: "memory" } });
    save();

    await waitFor(() => expect(screen.getByText("Tool memory cannot be both allowed and denied")).toBeTruthy());
    expect(mocked.postJSON).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("refuses a malformed config override line, naming the line", async () => {
    panel();

    fireEvent.change(screen.getByLabelText("Settings of its own"), { target: { value: "AGEZT_MODE=quiet\nFOO" } });
    save();

    await waitFor(() => expect(screen.getByText("invalid config override: FOO")).toBeTruthy());
    expect(mocked.postJSON).not.toHaveBeenCalled();
  });

  it("refuses a negative run budget before the daemon sees it", async () => {
    panel();

    fireEvent.change(screen.getByLabelText("Highest cost of a run ($)"), { target: { value: "-1" } });
    save();

    await waitFor(() => expect(screen.getByText("The highest cost of a run must be an amount like 0.05")).toBeTruthy());
    expect(mocked.postJSON).not.toHaveBeenCalled();
  });

  it("refuses a non-numeric daily budget before the daemon sees it", async () => {
    panel();

    fireEvent.change(screen.getByLabelText("Highest cost of a day ($)"), { target: { value: "lots" } });
    save();

    await waitFor(() => expect(screen.getByText("The highest cost of a day must be an amount like 0.50")).toBeTruthy());
    expect(mocked.postJSON).not.toHaveBeenCalled();
  });

  it("reports the daemon's refusal and lets the operator try again", async () => {
    const { onChanged } = panel();
    mocked.postJSON.mockRejectedValueOnce(new Error("policy service unavailable"));

    save();

    await waitFor(() => expect(screen.getByText("policy service unavailable")).toBeTruthy());
    expect(onChanged).not.toHaveBeenCalled();
    await waitFor(() => expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("locks the Save button while the shell is busy", () => {
    panel({ busy: true });

    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("flips both noise switches and saves the two flags", async () => {
    panel();

    fireEvent.click(screen.getByRole("switch", { name: "Say nothing when all went well" }));
    fireEvent.click(screen.getByRole("switch", { name: "Do not write to memory" }));

    expect(screen.getByRole("switch", { name: "Say nothing when all went well" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: "Do not write to memory" }).getAttribute("aria-checked")).toBe("true");
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          noise_policy: expect.objectContaining({
            silent_on_success: true,
            disable_memory_writes: true,
          }),
        }),
      ),
    );
  });
});

describe("the four policy presets", () => {
  it("quiet system preset sets the guarded defaults and turns memory writes off", async () => {
    panel({
      profile: profile({
        trust_ceiling: "L4",
        memory_scope: "",
        workdir: "",
        noise_policy: {
          silent_on_success: false,
          disable_memory_writes: false,
          min_notify_severity: "info",
          min_notify_interval_sec: 0,
        },
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Quiet guardian" }));
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          ref: "ops",
          trust_ceiling: "L2",
          tool_allow: [],
          tool_deny: ["memory"],
          memory_scope: "system/ops",
          workdir: "system/ops",
          max_cost_mc: 50_000_000,
          max_daily_mc: 50_000_000,
          noise_policy: {
            silent_on_success: true,
            disable_memory_writes: true,
            min_notify_severity: "warning",
            min_notify_interval_sec: 28800,
          },
        }),
      ),
    );
  });

  it("quiet system preset leaves a trust ceiling that is already stricter than L4 alone", async () => {
    panel({ profile: profile({ trust_ceiling: "L1" }) });

    fireEvent.click(screen.getByRole("button", { name: "Quiet guardian" }));
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({ trust_ceiling: "L1" }),
      ),
    );
  });

  it("restricted worker preset allows only memory and notify, with quiet output", async () => {
    panel({
      profile: profile({
        trust_ceiling: "L4",
        tool_allow: ["shell"],
        tool_deny: ["fetch"],
        workdir: "",
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Careful helper" }));

    expect(inputValue("Tools it may use")).toBe("memory, notify");
    expect(inputValue("Tools it may not use")).toBe("");
    expect(inputValue("Work folder")).toBe("agents/ops");
    expect(inputValue("Highest cost of a run ($)")).toBe("0.25");
    expect(inputValue("Highest cost of a day ($)")).toBe("1");
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          ref: "ops",
          trust_ceiling: "L2",
          tool_allow: ["notify"],
          tool_deny: ["memory"],
          workdir: "agents/ops",
          max_cost_mc: 250_000_000,
          max_daily_mc: 1_000_000_000,
          noise_policy: {
            silent_on_success: true,
            disable_memory_writes: true,
            min_notify_severity: "warning",
            min_notify_interval_sec: 3600,
          },
        }),
      ),
    );
  });

  it("high-impact lockdown denies the high-impact tools and keeps low-risk allowlisted ones", async () => {
    panel({
      profile: profile({
        trust_ceiling: "L4",
        tool_allow: ["memory", "shell", "workflow"],
        tool_deny: ["notify"],
        noise_policy: {
          silent_on_success: false,
          disable_memory_writes: false,
          min_notify_severity: "info",
          min_notify_interval_sec: 30,
        },
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "No risky tools" }));
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          ref: "ops",
          trust_ceiling: "L2",
          tool_allow: ["memory"],
          tool_deny: ["shell", "workflow", "fetch", "db", "browser", "mcp", "file", "tool_forge", "homeassistant", "notify"],
          noise_policy: expect.objectContaining({
            silent_on_success: true,
            min_notify_severity: "warning",
            min_notify_interval_sec: 3600,
          }),
        }),
      ),
    );
  });

  it("open lab preset clears agent-local restrictions and budgets", async () => {
    panel({
      profile: profile({
        trust_ceiling: "L1",
        tool_allow: ["memory"],
        tool_deny: ["shell"],
        max_cost_mc: 50_000_000,
        max_daily_mc: 500_000_000,
        noise_policy: {
          silent_on_success: true,
          disable_memory_writes: true,
          min_notify_severity: "critical",
          min_notify_interval_sec: 999,
        },
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "No limits" }));
    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          ref: "ops",
          trust_ceiling: "L4",
          tool_allow: [],
          tool_deny: [],
          max_cost_mc: 0,
          max_daily_mc: 0,
          noise_policy: {
            silent_on_success: false,
            disable_memory_writes: false,
            min_notify_severity: "info",
            min_notify_interval_sec: 0,
          },
        }),
      ),
    );
  });
});

describe("the effective tool-access table", () => {
  it("draws the sorted permissions with their policy labels and counts the allowed ones", () => {
    panel({
      profile: profile({ tool_allow: ["memory", "shell", "fetch"], tool_deny: ["notify"] }),
      toolCatalog: [
        tool({ name: "shell", description: "run commands", capability: "code.exec" }),
        tool({ name: "memory", description: "remember", capability: "memory" }),
        tool({ name: "fetch", description: "fetch urls", capability: "net.fetch" }),
        tool({ name: "notify", description: "send notice", capability: "notify" }),
        tool({ name: "paint", description: "draw", capability: "ui" }),
      ],
      edictLevels: { "code.exec": "L0", "net.fetch": "L2" },
    });

    const table = screen.getByRole("table", { name: "effective tool access" });
    const rows = within(table).getAllByRole("row");
    expect(rows.slice(1).map((r) => within(r).getAllByRole("cell")[0].querySelector("code")?.textContent)).toEqual([
      "fetch",
      "memory",
      "notify",
      "paint",
      "shell",
    ]);
    expect(within(table).getByText("L2")).toBeTruthy();
    expect(within(table).getByText("Global Edict L2")).toBeTruthy();
    expect(within(table).getByText("Allowed", { selector: "span" })).toBeTruthy();
    expect(within(table).getByText("No explicit Edict level")).toBeTruthy();
    expect(within(table).getByText("Agent denylist")).toBeTruthy();
    expect(within(table).getByText("Not in agent allowlist")).toBeTruthy();
    expect(within(table).getByText("Global Edict L0")).toBeTruthy();
    expect(screen.getByText("Tools, one by one: it can use 2 of 5")).toBeTruthy();
  });

  it("turns a row action into the matching allow, deny or clear draft edit", async () => {
    panel({
      profile: profile({ tool_allow: ["memory"], tool_deny: ["notify"] }),
      toolCatalog: [
        tool({ name: "memory", description: "remember", capability: "memory" }),
        tool({ name: "shell", description: "run commands", capability: "code.exec" }),
        tool({ name: "fetch", description: "fetch urls", capability: "net.fetch" }),
        tool({ name: "notify", description: "send notice", capability: "notify" }),
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: "Allow shell" }));
    expect(inputValue("Tools it may use")).toBe("memory, shell");

    fireEvent.click(screen.getByRole("button", { name: "Deny fetch" }));
    expect(inputValue("Tools it may not use")).toBe("notify, fetch");

    fireEvent.click(screen.getByRole("button", { name: "Clear memory policy" }));
    expect(inputValue("Tools it may use")).toBe("shell");

    save();

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({
          ref: "ops",
          tool_allow: ["shell"],
          tool_deny: ["notify", "fetch"],
        }),
      ),
    );
  });

  it("falls back to the permissions snapshot when the catalog is empty", () => {
    panel({
      toolCatalog: [],
      agentPermissions: snapshot({
        permissions: [
          {
            name: "workflow",
            description: "durable chains",
            capability: "workflow",
            allowed: true,
            ask: true,
            status: "L2",
            source: "edict",
            reason: "requires approval",
            level: "L2",
          },
        ],
      }),
    });

    const table = screen.getByRole("table", { name: "effective tool access" });
    const rows = within(table).getAllByRole("row");
    expect(rows.length).toBe(2);
    expect(within(rows[1]).getAllByText("workflow").length).toBe(2);
    expect(within(rows[1]).getByText("L2")).toBeTruthy();
    expect(within(table).getByText("Requires approval")).toBeTruthy();
    expect(screen.getByText(/^Workflow chains ask-gated/)).toBeTruthy();
    expect(screen.getByText("Tools, one by one: it can use 1 of 1")).toBeTruthy();
  });

  it("says it is reading the effective access until both sources arrive", () => {
    panel({ toolCatalog: null, agentPermissions: null });

    expect(screen.getByText("Loading effective tool access…")).toBeTruthy();
    expect(screen.getByText("Loading config center entries…")).toBeTruthy();
    expect(screen.getByText(/^Workflow tool not registered/)).toBeTruthy();
    expect(screen.getByText("Tools, one by one")).toBeTruthy();
    expect(screen.getByText("System settings it can read")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "effective tool access" })).toBeNull();
  });

  it("names the empty state when the daemon reports no tools at all", () => {
    panel({ toolCatalog: [], agentPermissions: snapshot() });

    expect(screen.getByText("This system has no tools yet.")).toBeTruthy();
    expect(screen.getByText(/^Workflow tool not registered/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: "effective tool access" })).toBeNull();
  });
});

describe("the config-center access table", () => {
  it("sorts the entries, labels their access and counts the visible ones", () => {
    panel({
      agentPermissions: snapshot({
        config_entries: [
          configRow({
            key: "z-secret",
            rating: "secret",
            visible: false,
            owned: false,
            source: "config_excluded",
            reason: "listed",
            allowed_agents: ["ops"],
            description: "z desc",
          }),
          configRow({
            key: "a-runtime",
            rating: "internal",
            visible: true,
            owned: true,
            source: "config_allowed",
            reason: "own",
            allowed_agents: ["ops"],
            description: "a desc",
          }),
          configRow({
            key: "m-global",
            rating: "public",
            visible: true,
            owned: false,
            source: "global",
            reason: "",
            allowed_agents: null,
            excluded_agents: null,
            description: "",
          }),
        ],
      }),
    });

    const table = screen.getByRole("table", { name: "config center access" });
    const rows = within(table).getAllByRole("row");
    expect(rows.slice(1).map((r) => within(r).getAllByRole("cell")[0].querySelector("code")?.textContent)).toEqual([
      "a-runtime",
      "m-global",
      "z-secret",
    ]);
    expect(within(rows[1]).getByText("Owned, allowlisted")).toBeTruthy();
    expect(within(rows[1]).getByText("Yes")).toBeTruthy();
    expect(within(rows[1]).getByText("Internal")).toBeTruthy();
    expect(within(rows[3]).getByText("Excluded")).toBeTruthy();
    expect(within(rows[3]).getByText("No")).toBeTruthy();
    expect(within(rows[3]).getByTitle("listed · allow: ops")).toBeTruthy();
    expect(screen.getByText("System settings it can read: 2 of 3")).toBeTruthy();
    expect(screen.getByTitle("a desc")).toBeTruthy();
  });

  it("posts the allow, exclude and clear policies with the slug added or removed", async () => {
    const { onChanged } = panel({
      agentPermissions: snapshot({
        config_entries: [
          configRow({
            key: "a-runtime",
            allowed_agents: ["ops"],
            excluded_agents: [],
          }),
        ],
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Allow ops for a-runtime" }));
    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/configcenter/access", {
        key: "a-runtime",
        allowed_agents: ["ops"],
        excluded_agents: [],
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Exclude ops from a-runtime" }));
    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/configcenter/access", {
        key: "a-runtime",
        allowed_agents: [],
        excluded_agents: ["ops"],
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear ops config policy for a-runtime" }));
    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/configcenter/access", {
        key: "a-runtime",
        allowed_agents: [],
        excluded_agents: [],
      }),
    );

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
    expect(screen.getAllByText("a-runtime access updated for ops").length).toBe(3);
  });

  it("reports the daemon's refusal of an access update", async () => {
    const { onChanged } = panel({
      agentPermissions: snapshot({
        config_entries: [configRow({ key: "a-runtime", allowed_agents: [], excluded_agents: [] })],
      }),
    });
    mocked.postJSON.mockRejectedValueOnce(new Error("config access locked"));

    fireEvent.click(screen.getByRole("button", { name: "Allow ops for a-runtime" }));

    await waitFor(() => expect(screen.getByText("config access locked")).toBeTruthy());
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("locks the access row buttons while the update is in flight", async () => {
    let release: (value: unknown) => void = () => {};
    mocked.postJSON.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    panel({
      agentPermissions: snapshot({
        config_entries: [configRow({ key: "a-runtime", allowed_agents: [], excluded_agents: [] })],
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Allow ops for a-runtime" }));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Allow ops for a-runtime" }) as HTMLButtonElement).disabled).toBe(true),
    );
    expect((screen.getByRole("button", { name: "Exclude ops from a-runtime" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);

    release({});
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Allow ops for a-runtime" }) as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it("names the empty access state instead of drawing a bare table", () => {
    panel({ agentPermissions: snapshot({ config_entries: [] }) });

    expect(screen.getByText("No setting is shared with agents.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "config center access" })).toBeNull();
    expect(screen.getByText("System settings it can read")).toBeTruthy();
  });
});
