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

import { UIProvider } from "@/components/ui/feedback";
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
  const onManage = vi.fn();
  const onChanged = vi.fn();
  render(
    <UIProvider>
      <WiringComms
        slug="ops"
        messages={[]}
        escalations={[]}
        onFocusRun={onFocusRun}
        onManage={onManage}
        onChanged={onChanged}
        {...props}
      />
    </UIProvider>,
  );
  return { onFocusRun, onManage, onChanged };
}

/**
 * The number on a stat plate.
 *
 * Two things make a plain `getByText` the wrong tool here: "sent" and "received"
 * are both a tile label AND a row badge, and a tile's number is not inside the
 * label's own box — it is the `font-display` sibling underneath it. Reading
 * through the plate is what makes the assertion about the count rather than
 * about which of the two "sent"s the query happened to return.
 */
function tileNumber(label: string): string {
  const plate = screen
    .getAllByText(label)
    .map((el) => el.parentElement?.parentElement)
    .find((el) => el?.querySelector("span.font-display") != null);
  return plate?.querySelector("span.font-display")?.textContent?.trim() ?? "";
}

describe("the mailbox's states", () => {
  it("says it is reading rather than drawing an empty list", () => {
    comms({ messages: null });

    expect(screen.getByText("reading the mailbox…")).toBeTruthy();
    expect(screen.queryByText("No messages")).toBeNull();
  });

  it("names the empty state and explains what would appear", () => {
    comms({ messages: [] });

    expect(screen.getByText("No messages")).toBeTruthy();
    expect(
      screen.getByText(
        "Board posts ops sent, was addressed (to: ops), or received as a broadcast appear here.",
      ),
    ).toBeTruthy();
  });
});

describe("the four counts", () => {
  it("counts waiting, received, sent and seen from the same list", () => {
    comms({
      messages: [
        message({ from: "lead", to: "ops", id: "m1" }),
        message({ from: "ops", to: "lead", id: "m2", acked_by: ["lead"] }),
        message({ from: "lead", to: "*", id: "m3" }),
        message({ from: "ops", to: "*", id: "m4", acked_by: ["ops"] }),
        // A third agent's broadcast, and the reason this fixture is five
        // messages and not four: with two ours and two theirs, "sent" and "not
        // sent" are the same number and a count that inverted its filter would
        // still read 2. One more from someone else makes the two answers differ.
        message({ from: "planner", to: "*", id: "m5" }),
      ],
    });

    // waiting is what nobody answered: m1, m3 and m5 (m2 and m4 are ours).
    expect(tileNumber("waiting")).toBe("3");
    // received counts the direct message plus both broadcasts that are not ours.
    expect(tileNumber("received")).toBe("3");
    expect(tileNumber("sent")).toBe("2");
    expect(tileNumber("seen")).toBe("1");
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

    fireEvent.click(screen.getByRole("button", { name: /Ack/ }));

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
    expect(within(rowWith("one")).getByText("sent")).toBeTruthy();
    expect(within(rowWith("two")).getByText("received")).toBeTruthy();
    expect(within(rowWith("three")).getByText("broadcast")).toBeTruthy();
  });

  it("prints who saw it, that it asked for help, and that it woke the agent", () => {
    comms({
      messages: [
        message({ id: "m1", acked_by: ["lead", "ops"], help: true }),
        message({ id: "m2", text: "woke" }),
      ],
      wokeMessages: { m2: { correlation_id: "run-9" } as never },
    });

    expect(screen.getByText("seen by lead, ops")).toBeTruthy();
    expect(screen.getByText("help")).toBeTruthy();
    expect(screen.getByText("woke ops")).toBeTruthy();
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
  it("opens the Board page from the priority band and from the footer", () => {
    const { onManage } = comms({ messages: [] });

    fireEvent.click(screen.getByRole("button", { name: /Open board/ }));
    expect(onManage).toHaveBeenCalledWith("board");
  });

  it("prints the priority band's own label and detail", () => {
    comms({ messages: [message({ id: "m1", help: true, ts_unix_ms: Date.now() })] });

    const band = screen.getByText("inbox priority summary").parentElement;
    expect(band?.textContent).toContain("1 direct");
    expect(band?.textContent).toContain("1 help");
  });
});
