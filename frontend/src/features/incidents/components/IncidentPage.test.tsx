// @vitest-environment jsdom
// The page of one repair: how it stands, what can be done, and what happened. Every action
// is asked for here with the payload the daemon gets.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postAction = vi.fn();
const postJSON = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));
const subscribe = vi.fn(() => () => {});
vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: [], connected: true, subscribe }),
}));

import { IncidentPage } from "@/features/incidents/components/IncidentPage";
import { UIProvider } from "@/components/feedback";

function withUI(node: ReactNode) {
  return <UIProvider>{node}</UIProvider>;
}

const failedItem = {
  seq: 8,
  kind: "info",
  subject: "doctor.auto_repair",
  category: "doctor",
  title: "a config repair failed",
  detail: "builder · repair failed",
  agent: "builder",
  root_agent: "builder",
  incident_id: "root-1",
  root_incident_id: "root-1",
  chain_depth: 0,
  phase: "failed",
  ts_unix_ms: 40,
  correlation_id: "corr-1",
};

const exhaustedItem = {
  seq: 9,
  kind: "info",
  subject: "doctor.auto_repair",
  category: "doctor",
  title: "routing chain exhausted",
  detail: "builder · forced chain exhausted",
  agent: "builder",
  root_agent: "builder",
  incident_id: "root-1",
  root_incident_id: "root-1",
  phase: "routing_force_exhausted_detected",
  routing_task_type: "chat",
  routing_task_model_chain: ["m1", "m2"],
  ts_unix_ms: 50,
};

function mockAPI({
  items = [failedItem] as unknown[],
  events = [] as unknown[],
  profiles = [{ slug: "builder", name: "Builder", enabled: true }] as unknown[],
} = {}) {
  getJSON.mockImplementation((url: string) => {
    if (url === "/api/autonomy") return Promise.resolve({ items });
    if (url === "/api/journal") return Promise.resolve({ events });
    if (url === "/api/agents") return Promise.resolve({ profiles });
    if (url === "/api/agents/escalations") return Promise.resolve({ escalations: [] });
    return Promise.resolve({});
  });
}

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  postJSON.mockReset();
  subscribe.mockClear();
  postAction.mockResolvedValue({ ok: true });
  postJSON.mockResolvedValue({ ok: true });
  location.hash = "";
});

const page = (id = "root-1") => render(withUI(<IncidentPage incidentId={id} onNavigate={() => {}} />));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const lineage = { incident_id: "root-1", root_incident_id: "root-1", parent_incident_id: "" };

const resolved = (payload: Record<string, unknown>, seq = 60) => ({
  id: `ev${seq}`,
  seq,
  kind: "info",
  subject: "agent.resolve",
  ts_unix_ms: seq,
  payload: { phase: "completed", agent: "builder", incident_id: "root-1", root_incident_id: "root-1", ...payload },
});
const team = [
  { slug: "builder", name: "Builder", enabled: true, owner_agent: "lead" },
  { slug: "lead", name: "Lead", enabled: true },
  { slug: "helper", name: "Helper", enabled: true },
  { slug: "worker", name: "Worker", enabled: true, direct_callable: false },
];

describe("IncidentPage", () => {
  it("says who is being repaired, how it stands and why the last step failed", async () => {
    mockAPI({
      events: [{ id: "e8", seq: 8, kind: "info", subject: "doctor.auto_repair", ts_unix_ms: 40, payload: { phase: "failed", error: "model m1 is unknown", incident_id: "root-1", root_incident_id: "root-1" } }],
    });
    page();
    expect(await screen.findByRole("heading", { name: "Repair of Builder" })).toBeTruthy();
    expect(screen.getByText("Not repaired")).toBeTruthy();
    const steps = within(screen.getByRole("list", { name: "What happened" }));
    expect(steps.getByText("The settings of Builder could not be repaired")).toBeTruthy();
    expect(steps.getByText("model m1 is unknown")).toBeTruthy();
    // The identifiers are kept, folded.
    expect(screen.getByText("First repair ID")).toBeTruthy();
    expect(screen.getByText("corr-1")).toBeTruthy();
  });

  it("says what came of a finished step, not what it was asked for", async () => {
    const done = { ...failedItem, seq: 9, ts_unix_ms: 41, subject: "agent.repair", phase: "completed" };
    mockAPI({
      items: [done],
      events: [{ id: "e9", seq: 9, kind: "info", subject: "agent.repair", ts_unix_ms: 41, payload: { phase: "completed", reason: "it stopped", applied: ["model", "soul"], incident_id: "root-1" } }],
    });
    page();
    expect(await screen.findByText("Changed: model; soul")).toBeTruthy();
    expect(screen.queryByText("it stopped")).toBeNull();
    expect(screen.getByText("Finished")).toBeTruthy();
  });

  it("sends a doctor and wakes the agent with the repair it belongs to", async () => {
    mockAPI();
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Send a doctor" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/repair", expect.objectContaining({ ref: "builder", ...lineage })));
    await waitFor(() => expect((button("Wake it") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button("Wake it"));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", expect.objectContaining({ ref: "builder", reason: "incident root-1 needs active ownership", ...lineage })),
    );
  });

  it("pauses, retires after a question, and opens the agent and its repair tools", async () => {
    mockAPI();
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Pause it" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "builder", enabled: "false" }));
    await waitFor(() => expect((button("Retire it") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button("Retire it"));
    fireEvent.click(await screen.findByRole("button", { name: "Retire" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/agents/retire", { ref: "builder", reason: "operator retired from incident:root-1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Repair it yourself" }));
    expect(await screen.findByRole("button", { name: "Self-repair" })).toBeTruthy();
    fireEvent.click(button("Close"));
    fireEvent.click(within(await screen.findByRole("list", { name: "Agents" })).getByRole("button", { name: "Builder" }));
    expect(location.hash).toContain("agent/builder");
  });

  it("resumes a paused agent and brings back a retired one", async () => {
    mockAPI({ profiles: [{ slug: "builder", name: "Builder", enabled: false }] });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Resume it" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "builder", enabled: "true" }));
    expect(screen.queryByRole("button", { name: "Wake it" })).toBeNull();
    cleanup();
    mockAPI({ profiles: [{ slug: "builder", name: "Builder", enabled: false, retired: true }] });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Bring it back" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/agents/revive", { ref: "builder" }));
  });

  it("hands a repair over when the models ran out, and says who cannot take it", async () => {
    mockAPI({ items: [failedItem, exhaustedItem], profiles: team });
    page();
    expect(await screen.findByText("Needs you")).toBeTruthy();
    expect(screen.getByText(/None of the models chosen for chat worked: m1, then m2\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send a doctor" })).toBeNull();
    fireEvent.click(button("Hand it over"));
    const dialog = within(await screen.findByRole("dialog"));
    // The agent itself, its manager and an agent only its manager calls are not offered.
    expect(dialog.getAllByRole("radio")).toHaveLength(1);
    expect(dialog.getByText("Worker: Only its manager can call it")).toBeTruthy();
    expect((dialog.getByRole("button", { name: "Hand it over" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dialog.getByRole("radio", { name: /Helper/ }));
    fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "please look at the keys" } });
    fireEvent.click(dialog.getByRole("button", { name: "Hand it over" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/resolve", {
        ref: "builder",
        resolution: "delegated",
        delegate_to: "helper",
        summary: "please look at the keys",
        ...lineage,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("takes other models, but not the ones that failed", async () => {
    mockAPI({ items: [exhaustedItem], profiles: team });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Choose other models" }));
    const dialog = within(await screen.findByRole("dialog"));
    const models = dialog.getByLabelText("Models, one on each line");
    const use = dialog.getByRole("button", { name: "Use these models" }) as HTMLButtonElement;
    fireEvent.change(models, { target: { value: "m1\nm2" } });
    expect(dialog.getByText(/These are the models that failed/)).toBeTruthy();
    expect(use.disabled).toBe(true);
    fireEvent.change(models, { target: { value: "m3\nm1" } });
    expect(dialog.getByText("New: m3. No longer used: m2.")).toBeTruthy();
    // A refusal is said where the choice is made, and the choice stays.
    postJSON.mockRejectedValueOnce(new Error("agent builder is paused"));
    fireEvent.click(use);
    expect(await dialog.findByText("agent builder is paused")).toBeTruthy();
    await waitFor(() => expect(use.disabled).toBe(false));
    fireEvent.click(use);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        "/api/agents/resolve",
        expect.objectContaining({ ref: "builder", resolution: "force_chain", task_type: "chat", task_model_chain: ["m3", "m1"], ...lineage }),
      ),
    );
  });

  it("pauses by decision, and gives the usual actions back once it is decided", async () => {
    mockAPI({ items: [exhaustedItem], profiles: team });
    page();
    await screen.findByText("Needs you");
    fireEvent.click(button("Pause it"));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/resolve", expect.objectContaining({ ref: "builder", resolution: "paused", ...lineage })));
    cleanup();
    // It used to say "decide" for ever, without a way to resume the agent it had paused.
    mockAPI({
      items: [exhaustedItem, { ...exhaustedItem, seq: 61, ts_unix_ms: 61, subject: "agent.resolve", phase: "completed", resolution: "paused" }],
      profiles: [{ ...team[0], enabled: false }, ...team.slice(1)],
    });
    page();
    expect(await screen.findByText("Decided")).toBeTruthy();
    expect(button("Resume it")).toBeTruthy();
    expect(button("Decide again")).toBeTruthy();
  });

  it("offers earlier decisions again", async () => {
    mockAPI({
      items: [{ ...exhaustedItem, ts_unix_ms: 90, seq: 90 }],
      profiles: team,
      events: [
        resolved({ resolution: "delegated", delegate_to: "helper", resolution_summary: "handed to helper" }, 60),
        resolved({ resolution: "force_chain", routing_task_type: "chat", routing_task_model_chain: ["m7", "m8"] }, 61),
      ],
    });
    page();
    expect(await screen.findByText("You gave the repair of Builder to Helper")).toBeTruthy();
    expect(screen.getByText("handed to helper")).toBeTruthy();
    fireEvent.click(button("Hand it over again"));
    let dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("radio", { name: /Helper/ }).getAttribute("aria-checked")).toBe("true");
    expect((dialog.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("handed to helper");
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    fireEvent.click(button("Start from these models"));
    dialog = within(await screen.findByRole("dialog"));
    expect((dialog.getByLabelText("Models, one on each line") as HTMLTextAreaElement).value).toBe("m7, m8");
    fireEvent.change(dialog.getByLabelText("Models, one on each line"), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: "Use m7, then m8" }));
    expect((dialog.getByLabelText("Models, one on each line") as HTMLTextAreaElement).value).toBe("m7, m8");
  });

  it("asks the manager with a text that is seen, and keeps the text when it could not be sent", async () => {
    mockAPI({ items: [exhaustedItem], profiles: team });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Wake Lead" }));
    // The manager had no step in it, and its page is still one click away.
    expect(within(screen.getByRole("list", { name: "Agents" })).getByRole("button", { name: "Lead" })).toBeTruthy();
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", expect.objectContaining({ ref: "lead", ...lineage })));
    postJSON.mockRejectedValueOnce(new Error("board is closed"));
    fireEvent.click(button("Ask to pause it"));
    const box = (await screen.findByLabelText("Message")) as HTMLTextAreaElement;
    expect(box.value).toContain("choose paused for builder");
    await waitFor(() => expect((button("Send") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button("Send"));
    await waitFor(() => expect(screen.getAllByText("board is closed").length).toBeGreaterThan(0));
    expect(box.value).toContain("choose paused for builder");
    fireEvent.click(button("Send"));
    await waitFor(() =>
      expect(postJSON).toHaveBeenLastCalledWith("/api/board/send", {
        from: "operator",
        to: "lead",
        topic: "incident:root-1",
        text: expect.stringContaining("choose paused for builder"),
        help: true,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not call an agent gone when the list of agents could not be read", async () => {
    mockAPI();
    const answer = getJSON.getMockImplementation()!;
    getJSON.mockImplementation((url: string) => (url === "/api/agents" ? Promise.reject(new Error("timed out")) : answer(url)));
    page();
    expect(await screen.findByText(/Could not read the agents/)).toBeTruthy();
    expect(screen.queryByText(/no longer on the team/)).toBeNull();
    // Reading it again puts the actions back and takes the message away.
    getJSON.mockImplementation(answer);
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("button", { name: "Send a doctor" })).toBeTruthy();
    expect(screen.queryByText(/Could not read/)).toBeNull();
  });

  it("says when the repair is not listed any more", async () => {
    mockAPI({ items: [] });
    page("ghost-9");
    expect(await screen.findByText("This repair is not listed any more")).toBeTruthy();
  });
});
