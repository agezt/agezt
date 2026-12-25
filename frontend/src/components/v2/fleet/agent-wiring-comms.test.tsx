// @vitest-environment jsdom
// The Wiring tab's mailbox half — the counts, the two composers, the list and the
// four writes behind it.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7f moves the mailbox up out of `agentdetail/comms.tsx`. The mailbox is
// where an operator acts as an agent, so the payloads are the contract: `from`
// is the agent, the reply names the message it answers, and the ack names who
// acknowledged it. A port that renamed a field would look identical and be
// wrong, so the assertions here are on the body rather than on the pixels.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const mocked = vi.hoisted(() => ({ postJSON: vi.fn(), openIncident: vi.fn() }));
vi.mock("@/app/api", () => ({
  postJSON: (...a: unknown[]) => mocked.postJSON(...a),
  getJSON: vi.fn(),
}));
vi.mock("@/lib/incidentnav", () => ({ openIncident: (...a: unknown[]) => mocked.openIncident(...a) }));

import { UIProvider } from "@/components/feedback";
import { WiringComms } from "@/components/v2/fleet/agent-wiring-comms";
import { type AgentEscalation } from "@/lib/agentdetail";
import { type BoardMessage } from "@/lib/agentdetailshared";

afterEach(cleanup);
beforeEach(() => {
  mocked.postJSON.mockReset();
  mocked.postJSON.mockResolvedValue({});
  mocked.openIncident.mockReset();
});

let seq = 0;
function message(over: Partial<BoardMessage> = {}): BoardMessage {
  seq += 1;
  return {
    id: `msg-${seq}`,
    from: "lead",
    to: "ops",
    topic: "dm",
    text: "status?",
    ts_unix_ms: Date.now() - 60_000,
    ...over,
  };
}

function comms(props: Partial<React.ComponentProps<typeof WiringComms>> = {}) {
  const onFocusRun = vi.fn();
  const onChanged = vi.fn();
  render(
    <UIProvider>
      <WiringComms
        slug="ops"
        messages={[]}
        escalations={[]}
        onFocusRun={onFocusRun}
        onChanged={onChanged}
        {...props}
      />
    </UIProvider>,
  );
  return { onFocusRun, onChanged };
}

describe("the mailbox's states", () => {
  it("says it is reading rather than drawing an empty list", () => {
    comms({ messages: null });

    expect(screen.getByText("Loading the mailbox…")).toBeTruthy();
    expect(screen.queryByText(/^No messages yet/)).toBeNull();
  });

  it("names the empty state and explains what would appear", () => {
    comms({ messages: [] });

    expect(screen.getByText("No messages yet. What it sends and gets is listed here.")).toBeTruthy();
  });
});

describe("what waits", () => {
  it("counts only what others sent and it has not answered", () => {
    comms({
      messages: [
        message({ from: "lead", to: "ops", id: "m1" }),
        message({ from: "ops", to: "lead", id: "m2", acked_by: ["lead"] }),
        message({ from: "lead", to: "*", id: "m3" }),
        message({ from: "ops", to: "*", id: "m4", acked_by: ["ops"] }),
        // Three theirs and two ours, so a count that inverted its filter reads 2.
        message({ from: "planner", to: "*", id: "m5" }),
      ],
    });

    // m1, m3 and m5; m2 and m4 are its own.
    expect(screen.getByText(/^3 waiting/)).toBeTruthy();
    expect(screen.getAllByText("Waiting")).toHaveLength(3);
    // Seen is said once, by the other agent; its own mark on its own message is not news.
    expect(screen.getAllByText(/seen by lead/i)).toHaveLength(1);
  });
});

describe("the two composers", () => {
  it("sends AS the operator, with the topic the operator typed", async () => {
    const { onChanged } = comms({ messages: [] });

    fireEvent.change(screen.getByLabelText("Mailbox topic"), { target: { value: "ask" } });
    fireEvent.change(screen.getByLabelText("Mailbox message"), { target: { value: "how goes it" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/board/send", {
        from: "operator",
        to: "ops",
        topic: "ask",
        text: "how goes it",
      }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect((screen.getByLabelText("Mailbox message") as HTMLInputElement).value).toBe("");
  });

  it("falls back to the daemon's own default topic when the field is empty", async () => {
    comms({ messages: [] });

    fireEvent.change(screen.getByLabelText("Mailbox topic"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Mailbox message"), { target: { value: "hi" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));

    await waitFor(() => expect(mocked.postJSON).toHaveBeenCalled());
    expect(mocked.postJSON.mock.calls[0][1].topic).toBe("dm");
  });

  it("will not send an empty body", () => {
    comms({ messages: [] });

    expect(screen.getByRole("button", { name: /^Send$/ }).hasAttribute("disabled")).toBe(true);
  });

  it("sends AS the agent, which needs both a target and a body", async () => {
    comms({ messages: [] });

    const sendAs = screen.getByRole("button", { name: /Send as agent/ });
    expect(sendAs.hasAttribute("disabled")).toBe(true);

    fireEvent.change(screen.getByLabelText("Agent outbox recipient"), { target: { value: "worker" } });
    fireEvent.change(screen.getByLabelText("Agent outbox topic"), { target: { value: "handoff" } });
    fireEvent.change(screen.getByLabelText("Agent outbox message"), { target: { value: "take it" } });
    fireEvent.click(sendAs);

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/board/send", {
        from: "ops",
        to: "worker",
        topic: "handoff",
        text: "take it",
      }),
    );
  });
});

describe("the list's writes", () => {
  it("acknowledges a waiting message as this agent", async () => {
    const { onChanged } = comms({ messages: [message({ id: "m1" })] });

    fireEvent.click(screen.getByRole("button", { name: "Mark as seen" }));

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/board/ack", { id: "m1", by: "ops" }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("replies to the message it was opened on, and to no other", async () => {
    comms({ messages: [message({ id: "m1" }), message({ id: "m2", text: "second" })] });

    fireEvent.click(screen.getAllByRole("button", { name: /Reply$/ })[1]);
    fireEvent.change(screen.getByLabelText("Reply to m2"), { target: { value: "on it" } });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/board/send", {
        from: "ops",
        reply_to: "m2",
        text: "on it",
      }),
    );
  });

  it("closes the reply it is on when the same row is pressed again", () => {
    comms({ messages: [message({ id: "m1" })] });

    fireEvent.click(screen.getByRole("button", { name: /Reply$/ }));
    expect(screen.getByLabelText("Reply to m1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Reply$/ }));
    expect(screen.queryByLabelText("Reply to m1")).toBeNull();
  });
});

describe("the rows", () => {
  /** The row whose body carries this text — the badge is asserted INSIDE it. */
  function rowWith(body: string): HTMLElement {
    const row = screen.getAllByRole("listitem").find((li) => li.textContent?.includes(body));
    if (!row) throw new Error(`no row contains ${body}`);
    return row;
  }

  it("names each row's direction: sent, received, or broadcast", () => {
    comms({
      messages: [
        message({ from: "ops", to: "lead", id: "m1", text: "one" }),
        message({ from: "lead", to: "ops", id: "m2", text: "two" }),
        message({ from: "lead", to: "*", id: "m3", text: "three" }),
      ],
    });

    // Asked of the ROW, not of the page: a badge that said the right three words
    // on the wrong three rows is the mistake this rule is about, and a page-wide
    // "does the word appear" would pass it.
    expect(within(rowWith("one")).getByText("To lead")).toBeTruthy();
    expect(within(rowWith("two")).getByText("From lead")).toBeTruthy();
    expect(within(rowWith("three")).getByText("From lead, to everyone")).toBeTruthy();
  });

  it("prints who saw it, that it asked for help, and that it woke the agent", () => {
    comms({
      messages: [
        message({ id: "m1", acked_by: ["lead", "ops"], help: true }),
        message({ id: "m2", text: "woke" }),
      ],
      wokeMessages: { m2: { correlation_id: "run-9" } as never },
    });

    expect(screen.getByText(/^Seen by lead, ops/)).toBeTruthy();
    expect(screen.getByText("Asks for help")).toBeTruthy();
    expect(screen.getByText("This message woke the agent")).toBeTruthy();
  });

  it("windowed the list at sixty rows, not at everything the daemon sent", () => {
    const many = Array.from({ length: 61 }, (_, i) => message({ id: `m${i}`, text: `body ${i}` }));

    comms({ messages: many });

    expect(screen.queryByText("body 59")).toBeTruthy();
    expect(screen.queryByText("body 60")).toBeNull();
  });
});

describe("the causality lineage", () => {
  function escalation(over: Partial<AgentEscalation> = {}): AgentEscalation {
    return {
      message_id: "m1",
      origin_kind: "delegated",
      origin_agent: "worker",
      wake_correlation_id: "run-77",
      incident_id: "inc-2",
      root_incident_id: "inc-1",
      parent_incident_id: "inc-1",
      root_agent: "lead",
      chain_depth: 2,
      ...over,
    } as AgentEscalation;
  }

  it("hands the wake run to Activity and each incident to the incident page", () => {
    const { onFocusRun } = comms({ messages: [message({ id: "m1" })], escalations: [escalation()] });

    fireEvent.click(screen.getByText(/^run /));
    expect(onFocusRun).toHaveBeenCalledWith("run-77");

    fireEvent.click(screen.getByText(/^root /));
    expect(mocked.openIncident).toHaveBeenCalledWith("inc-1");

    fireEvent.click(screen.getByText(/^incident /));
    expect(mocked.openIncident).toHaveBeenCalledWith("inc-2");
  });

  it("draws no lineage for a message that caused nothing", () => {
    comms({ messages: [message({ id: "m1" })], escalations: [] });

    expect(screen.queryByText(/^run /)).toBeNull();
  });
});

describe("the hand-offs", () => {
  it("opens the board on this agent's own mailbox", () => {
    comms({ messages: [] });

    expect(screen.getByRole("link", { name: /Open board/ }).getAttribute("href")).toBe("#board?agent=ops");
  });

  it("says what kind of messages wait", () => {
    comms({ messages: [message({ id: "m1", help: true, ts_unix_ms: Date.now() })] });

    const line = screen.getByText(/^1 waiting/);
    expect(line.textContent).toContain("1 direct");
    expect(line.textContent).toContain("1 help");
  });
});
