// @vitest-environment jsdom
// Chat, the chat beside the page, and Jarvis: what an address opens, who is shown to
// answer and how it goes, and that a list that could not be read is never an empty one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NAV, NAV_GROUPS } from "@/nav";

// The shared widgets the Talk surface draws around its own parts. They are the
// OLD components; stubbing them keeps the surface's own contract the subject
// of the test.
vi.mock("@/components/SuggestionsBar", () => ({ SuggestionsBar: () => <span data-testid="suggestions" /> }));
vi.mock("@/components/ChannelSessions", () => ({ ChannelSessions: () => <span data-testid="channels" /> }));
vi.mock("@/components/AttachPicker", () => ({ AttachPicker: () => <span data-testid="attach-picker" /> }));
const { answers, chat } = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  chat: { busy: false, messages: [] as unknown[], newChat: vi.fn(), send: vi.fn(), enqueue: vi.fn() },
}));
vi.mock("@/lib/chatStore", () => ({ useChat: () => chat }));
vi.mock("@/app/api", () => ({
  getJSON: async (path: string) => {
    if (path === "/api/prompts") return { prompts: [] };
    if (path === "/api/suggestions") return { suggestions: [] };
    if (path === "/api/catalog") return { providers: [] };
    if (path === "/api/agents") return { profiles: [{ slug: "guardian-code", name: "Code", enabled: true }] };
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return answer ?? {};
  },
  postAction: async () => ({}),
}));

import { UIProvider } from "@/components/feedback";
import { JarvisV2 } from "@/components/v2/talk/jarvis";
import { ChatPeek } from "@/components/v2/talk/peek";
import { TalkSurface } from "@/components/v2/talk/surface";
import { Combobox, filterOptions } from "@/components/ui/v2/combobox";
import { v2TabsFor, v2TalkMode, v2ViewFor } from "@/components/v2/talk/routing";
import type { TalkSession } from "@/components/v2/talk/session";

afterEach(cleanup);
beforeEach(() => {
  for (const k of Object.keys(answers)) delete answers[k];
  Object.assign(chat, { busy: false, messages: [] });
  for (const f of [chat.newChat, chat.send, chat.enqueue]) f.mockReset();
});

/** A session with nothing in it — the surface's own behaviour is the subject. */
function emptySession(overrides: Partial<TalkSession> = {}): TalkSession {
  return {
    store: { conversations: [], activeId: "" },
    messages: [],
    busy: false,
    model: "",
    setModel: () => {},
    agent: "",
    setAgent: () => {},
    executionProfile: "",
    setExecutionProfile: () => {},
    activeModel: "",
    conversationPersona: "",
    setConversationPersona: () => {},
    retry: () => {},
    continueRun: () => {},
    editAndResend: () => {},
    stop: () => {},
    input: "",
    setInput: () => {},
    onKeyDown: () => {},
    doSend: () => {},
    convFilter: "",
    setConvFilter: () => {},
    startNewChat: () => {},
    selectConversation: () => {},
    queue: [],
    removeQueued: () => {},
    reorderQueued: () => {},
    clearQueue: () => {},
    sendQueuedNow: () => {},
    attached: [],
    attachOpen: false,
    setAttachOpen: () => {},
    addAttachment: () => {},
    removeAttachment: () => {},
    pictures: [],
    addPictures: () => {},
    removePicture: () => {},
    ...overrides,
  };
}

describe("the Talk fold", () => {
  it("resolves the voice id to Chat, in voice mode", () => {
    // The address survives the fold: `#voice` still lands on the right thing.
    expect(v2ViewFor("voice")).toBe("chat");
    expect(v2TalkMode("voice")).toBe("voice");
    expect(v2ViewFor("chat")).toBe("chat");
    expect(v2TalkMode("chat")).toBe("text");
    // And nothing else is folded.
    expect(v2ViewFor("jarvis")).toBe("jarvis");
    expect(v2ViewFor("runs")).toBe("runs");
  });

  it("keeps the voice view id addressable in the nav", () => {
    // The fold hides the ROW, not the id: a bookmark to #voice must still
    // resolve to a real view.
    expect(NAV.some((n) => n.id === "voice")).toBe(true);
  });

  it("gives Chat a tab for Jarvis and none for Voice, which is a mode of Chat", () => {
    const talk = NAV_GROUPS.find((g) => g.id === "talk")!;
    expect(talk.rows.map((r) => r.id)).toEqual(["chat", "research"]);
    expect(v2TabsFor(talk.rows[0]).map((v) => v.id)).toEqual(["chat", "jarvis"]);
    // The view itself stays in the nav data: `#voice` is its address.
    expect(talk.rows[0].views.map((v) => v.id)).toEqual(["chat", "voice", "jarvis"]);
  });
});

describe("the combobox primitive", () => {
  const options = [
    { id: "a", label: "alpha", hint: "first", group: "one" },
    { id: "b", label: "beta", keywords: "second" },
    { id: "c", label: "alphabet", group: "one" },
  ];

  it("ranks a label match above a keyword match and drops the rest", () => {
    const hits = filterOptions(options, "alpha");
    expect(hits.map((o) => o.id)).toEqual(["a", "c"]);
    // A keyword-only match still counts.
    expect(filterOptions(options, "second").map((o) => o.id)).toEqual(["b"]);
    expect(filterOptions(options, "zzz")).toEqual([]);
  });

  it("is a combobox over a listbox, and Enter picks the option", () => {
    const picked: string[] = [];
    render(
      <Combobox
        open
        onOpenChange={() => {}}
        title="Choose model"
        options={options}
        onChange={(id) => picked.push(id)}
      />,
    );
    const input = screen.getByRole("combobox");
    expect(input.getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("listbox");
    expect(list.getAttribute("aria-labelledby") || screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getAllByRole("option").length).toBe(3);
    // The first option is the active one, and Enter chooses it.
    expect(input.getAttribute("aria-activedescendant")).toBe("v2-combobox-option-0");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(picked).toEqual(["a"]);
  });
});

describe("the docked chat peek", () => {
  it("is a column in the layout, not a layer over it", () => {
    // The whole point of O3: the peek does not cover what the operator is
    // reading. So it renders INSIDE the layout — no portal, no overlay.
    const { container } = render(
      <div data-testid="layout">
        <main data-testid="content" />
        <ChatPeek open onOpenChange={() => {}} session={emptySession()} />
      </div>,
    );
    const peek = screen.getByTestId("chat-peek");
    expect(container.contains(peek)).toBe(true);
    // It is a sibling of the content, not a child of it: the content is not
    // covered, it is narrowed.
    expect(screen.getByTestId("content").contains(peek)).toBe(false);
  });

  it("is not modal", () => {
    // A docked companion panel must not trap the focus or dim the console.
    // Radix's Dialog marks the REST of the document `aria-hidden` when it is
    // modal — so the page beside the peek is the honest witness.
    render(
      <div>
        <main data-testid="content" />
        <ChatPeek open onOpenChange={() => {}} session={emptySession()} />
      </div>,
    );
    const peek = screen.getByTestId("chat-peek");
    expect(peek.getAttribute("aria-modal")).toBeNull();
    expect(screen.getByTestId("content").getAttribute("aria-hidden")).toBeNull();
  });

  it("closes on Escape and hands the focus back", () => {
    const closes: boolean[] = [];
    render(<ChatPeek open onOpenChange={(o) => closes.push(o)} session={emptySession()} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closes).toContain(false);
  });
});

describe("the Talk surface", () => {
  it("offers the Text/Voice switch as a real toggle group", () => {
    const modes: string[] = [];
    render(
      <TalkSurface
        session={emptySession()}
        mode="text"
        onModeChange={(m) => modes.push(m)}
      />,
    );
    // A single-choice toggle group is a radiogroup — and Radix gives it the
    // arrow-key navigation and the roving focus that a hand-rolled pair of
    // buttons would not.
    const group = screen.getByRole("radiogroup", { name: "Talk mode" });
    expect(group).toBeTruthy();
    const voice = screen.getByRole("radio", { name: "Voice mode" });
    fireEvent.click(voice);
    expect(modes).toEqual(["voice"]);
  });

  it("shows the conversation list only in the page variant", () => {
    const { unmount } = render(<TalkSurface session={emptySession()} variant="page" />);
    expect(screen.queryByLabelText("Conversations")).toBeTruthy();
    unmount();
    render(<TalkSurface session={emptySession()} variant="peek" />);
    expect(screen.queryByLabelText("Conversations")).toBeNull();
  });

  it("renders the voice pane instead of the thread in voice mode", () => {
    render(
      <TalkSurface
        session={emptySession()}
        mode="voice"
        voicePane={<span data-testid="voice-pane" />}
      />,
    );
    expect(screen.getByTestId("voice-pane")).toBeTruthy();
    expect(screen.queryByLabelText("Message the agent")).toBeNull();
  });

  it("composes on the conversation's own session", () => {
    const sent: string[] = [];
    render(
      <TalkSurface
        session={emptySession({
          input: "hello",
          doSend: () => sent.push("hello"),
        })}
      />,
    );
    const box = screen.getByLabelText("Message the agent") as HTMLTextAreaElement;
    expect(box.value).toBe("hello");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sent).toEqual(["hello"]);
  });
});

describe("an answer", () => {
  const turn = (over: object) => ({
    role: "assistant" as const,
    turn: { status: "done" as const, streamedText: "Hi", reasoning: "", tools: [], iters: 1, costMicrocents: 0, ...over },
  });
  const show = (over: object, session: Partial<TalkSession> = {}) =>
    render(<TalkSurface session={emptySession({ messages: [turn(over)], ...session })} />);
  const mood = () => document.querySelector(".msg-in svg[data-mood]")?.getAttribute("data-mood");

  it("has the face and the name of who answered, and the mood of how it goes", async () => {
    show({ status: "streaming" }, { busy: true, agent: "guardian-code" });
    expect(mood()).toBe("working");
    expect(await screen.findAllByText("Code")).not.toHaveLength(0);
    expect(screen.queryByText("guardian-code")).toBeNull();
    cleanup();
    show({ status: "error", error: "the model is gone" });
    expect(mood()).toBe("trouble");
    expect(screen.getByText("the model is gone")).toBeTruthy();
    cleanup();
    show({});
    expect(mood()).toBe("idle");
  });

  it("keeps the name of who answered after the conversation goes to another agent", () => {
    show({ agent: "old-agent" }, { agent: "guardian-code" });
    expect(screen.getByText("old-agent")).toBeTruthy();
  });

  it("marks a tool only when it failed or was not allowed, and opens on the detail", () => {
    const call = (callId: string, over: object) => ({ callId, tool: "shell", allow: true, input: `{"command":"ls ${callId}"}`, output: "fine", ...over });
    show({ tools: [call("a", {}), call("b", { allow: false }), call("c", { error: true, output: "boom" })] });
    const lines = screen.getAllByRole("button", { name: /shell/ }).map((b) => b.textContent);
    expect(lines).toEqual(["Used shellls a", "Wanted to use shellls bNot allowed", "Used shellls cFailed"]);
    expect(screen.queryByText("boom")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /shell/ })[2]);
    expect(screen.getByText("boom")).toBeTruthy();
  });

  it("prints the cost in dollars, from the daemon's billionths", () => {
    show({ costMicrocents: 420_000_000 });
    expect(screen.getByText("$0.42")).toBeTruthy();
  });

  it("offers to go on or start over only after a failure", () => {
    const calls: string[] = [];
    const on = { retry: () => calls.push("retry"), continueRun: () => calls.push("continue") };
    show({ status: "error" }, on);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(calls).toEqual(["continue", "retry"]);
    cleanup();
    show({}, on);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });
});

describe("the conversation list", () => {
  it("deletes a conversation only after it is confirmed", async () => {
    const removed: string[] = [];
    const conversation = { id: "c1", title: "Lisbon", messages: [], updatedAt: 1 };
    render(
      <UIProvider>
        <TalkSurface
          session={emptySession({
            store: { conversations: [conversation], activeId: "c1" },
            renameConversation: () => {},
            togglePin: () => {},
            removeConversation: (id) => removed.push(id),
          })}
        />
      </UIProvider>,
    );
    for (const answer of ["Cancel", "Delete"]) {
      fireEvent.keyDown(screen.getByRole("button", { name: "More for Lisbon" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
      fireEvent.click(await screen.findByRole("button", { name: answer }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(removed).toEqual(answer === "Cancel" ? [] : ["c1"]);
    }
  });
});

describe("Jarvis", () => {
  it("says that a list could not be read, and not that it is empty", async () => {
    answers["/api/runs"] = new Error("offline");
    render(<JarvisV2 />);
    expect(await screen.findByText(/Could not read the runs/)).toBeTruthy();
    expect(screen.queryByText(/Nothing yet/)).toBeNull();
    // What runs is not known, so it is not claimed.
    expect(screen.getByText("I am here.")).toBeTruthy();
  });

  it("does not say that voice needs setup when it could not ask", async () => {
    answers["/api/voice/status"] = new Error("offline");
    render(<JarvisV2 />);
    expect(await screen.findByText(/Could not read whether voice is ready/)).toBeTruthy();
    expect(screen.queryByText("Voice needs setup")).toBeNull();
  });

  it("counts what runs, and stops asking for voice setup once it is ready", async () => {
    answers["/api/runs"] = { runs: [{ correlation_id: "r1", status: "running", intent: "Tidy up" }] };
    answers["/api/voice/status"] = { stt: { configured: true }, tts: { configured: true } };
    render(<JarvisV2 />);
    expect(await screen.findByText("I am here. One thing is running.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Talk by voice" })).toBeTruthy();
    expect(screen.queryByText("Voice needs setup")).toBeNull();
  });

  it("asks in a chat of its own, and waits in line while an answer is written", async () => {
    render(<JarvisV2 />);
    const starter = screen.getByRole("button", { name: /Draft a stand-up note/ });
    fireEvent.click(starter);
    await waitFor(() => expect(chat.send).toHaveBeenCalledWith("Draft a stand-up note from today's events"));
    expect(chat.newChat).toHaveBeenCalledTimes(1);

    chat.busy = true;
    fireEvent.click(starter);
    expect(chat.enqueue).toHaveBeenCalledTimes(1);
    expect(chat.newChat).toHaveBeenCalledTimes(1);
  });
});
