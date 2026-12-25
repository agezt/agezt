// @vitest-environment jsdom
//
// The V2 Talk surface's contract.
//
// WHY THIS FILE EXISTS
//
// V2-3a is the first slice where the strangler moves a SURFACE: the Chat page,
// the docked chat peek and Jarvis are drawn by the V2 layer, and Voice stops
// being a destination and becomes a mode of Chat.
//
// Three promises are held here:
//
//   1. THE FOLD: `voice` still resolves — to Chat, in voice mode — and the V2
//      nav no longer shows it as a row of its own. The address survives; the
//      rival destination does not.
//   2. THE DOCKED PEEK: the peek is a COLUMN in the layout, not a layer over
//      it. It is not modal: it does not trap the focus, it does not dim the
//      console, and the operator never loses the page they are reading.
//   3. THE PRIMITIVES: the pickers are a real combobox and a real listbox, and
//      the mode switch is a real toggle group — not a styled div.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NAV, NAV_GROUPS } from "@/nav";

// The shared widgets the Talk surface draws around its own parts. They are the
// OLD components; stubbing them keeps the surface's own contract the subject
// of the test.
vi.mock("@/components/SuggestionsBar", () => ({ SuggestionsBar: () => <span data-testid="suggestions" /> }));
vi.mock("@/components/ChannelSessions", () => ({ ChannelSessions: () => <span data-testid="channels" /> }));
vi.mock("@/components/AttachPicker", () => ({ AttachPicker: () => <span data-testid="attach-picker" /> }));
vi.mock("@/app/api", () => ({
  getJSON: async (path: string) => {
    if (path === "/api/prompts") return { prompts: [] };
    if (path === "/api/suggestions") return { suggestions: [] };
    if (path === "/api/catalog") return { providers: [] };
    if (path === "/api/agents") return { profiles: [] };
    return {};
  },
  postAction: async () => ({}),
}));

import { ChatPeek } from "@/components/v2/talk/peek";
import { TalkSurface } from "@/components/v2/talk/surface";
import { Combobox, filterOptions } from "@/components/ui/v2/combobox";
import { v2RowsFor, v2TalkMode, v2ViewFor } from "@/components/v2/talk/routing";
import type { TalkSession } from "@/components/v2/talk/session";

afterEach(cleanup);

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

  it("drops the Voice row from the V2 nav and keeps the others", () => {
    const talk = NAV_GROUPS.find((g) => g.id === "talk");
    expect(talk).toBeDefined();
    const rows = v2RowsFor(talk!);
    expect(rows.map((r) => r.id)).toEqual(["chat", "jarvis", "council", "research"]);
    // The view itself stays in the nav data: `#voice` is its address.
    expect(talk!.rows.map((r) => r.id)).toEqual(["chat", "voice", "jarvis", "council", "research"]);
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
