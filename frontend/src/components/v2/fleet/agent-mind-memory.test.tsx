// @vitest-environment jsdom
// The Mind tab's memory list — the strings, the window and the write.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7e moves the Mind tab up, and a port that "looks right" is not the
// question: the list carries a scope line, a 60-row window, a promote write and
// a 280-character clip, and every one of them is a rule the operator already
// relies on. So these tests ask the DOM rather than the screenshot.
//
// The panel that renders this is not tested here: the busy flag, the write and
// the navigation are its (and the shell's), and this file only proves the list
// calls back with the same path, the same payload and the same success
// sentence it always did.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { MindMemory } from "@/components/v2/fleet/agent-mind-memory";
import { type MemoryRecord } from "@/lib/agentdetail";

afterEach(cleanup);

function record(over: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id: "m1",
    type: "fact",
    subject: "deploy target",
    content: "prod runs from /srv/ops",
    confidence: 0.85,
    last_seen_ms: Date.now() - 3 * 60_000,
    ...over,
  };
}

function list(props: Partial<React.ComponentProps<typeof MindMemory>> = {}) {
  return render(
    <MindMemory
      records={[record()]}
      scope="ops"
      busy={false}
      onAction={() => {}}
      onManage={() => {}}
      {...props}
    />,
  );
}

describe("the memory list's states", () => {
  it("waits with a labelled loading state, not an empty list", () => {
    list({ records: null });

    expect(screen.getByText("Loading memory records…")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("names the empty state and explains where shared knowledge went", () => {
    list({ records: [] });

    expect(screen.getByText("No private memory yet")).toBeTruthy();
    expect(
      screen.getByText(
        "Records this agent writes to its private scope (ops) appear here. Shared knowledge lives in the Memory page.",
      ),
    ).toBeTruthy();
  });
});

describe("the memory list's scope line", () => {
  it("prints the scope, the count and nothing else", () => {
    list({ scope: "ops", records: [record({ id: "m1" }), record({ id: "m2" })] });

    const header = screen.getByText(/record\(s\)/);
    expect(header.textContent).toBe("private to scope ops · 2 record(s)");
  });
});

describe("the memory list's rows", () => {
  it("prints the type, the subject, the confidence and how long ago it was seen", () => {
    list();

    expect(screen.getByText("fact")).toBeTruthy();
    expect(screen.getByText("deploy target")).toBeTruthy();
    expect(screen.getByText("conf 0.85")).toBeTruthy();
    expect(screen.getByText("3m ago")).toBeTruthy();
    expect(screen.getByText("prod runs from /srv/ops")).toBeTruthy();
  });

  it("clips a record body at 280 characters and no further", () => {
    list({ records: [record({ content: "a".repeat(400) })] });

    // 279 characters and the ellipsis: the bound is 280, not "roughly 280".
    expect(screen.getByText(`${"a".repeat(279)}…`)).toBeTruthy();
    expect(screen.queryByText("a".repeat(400))).toBeNull();
  });

  it("prints a row for a record the daemon left partly blank", () => {
    // No confidence is not "0.00 confidence": a number the daemon did not send
    // is a number this list must not invent.
    list({ records: [record({ confidence: undefined, subject: undefined, content: undefined })] });

    expect(screen.getByText("fact")).toBeTruthy();
    expect(screen.queryByText(/conf /)).toBeNull();
  });
});

describe("the memory list's promote write", () => {
  it("posts the record's id to the promote path and reports the sentence", () => {
    const onAction = vi.fn();
    list({ onAction });

    fireEvent.click(screen.getByTitle("Promote to shared memory"));

    expect(onAction).toHaveBeenCalledWith("/api/memory/promote", { id: "m1" }, "promoted to shared");
  });

  it("refuses the write while one is in flight", () => {
    const onAction = vi.fn();
    list({ busy: true, onAction });

    const promote = screen.getByTitle("Promote to shared memory") as HTMLButtonElement;
    expect(promote.disabled).toBe(true);
    fireEvent.click(promote);
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("the memory list's window", () => {
  function many(n: number): MemoryRecord[] {
    return Array.from({ length: n }, (_, i) => record({ id: `m${i}`, content: undefined }));
  }

  it("renders sixty rows and says how much list is left", () => {
    list({ records: many(61) });

    expect(screen.getAllByRole("listitem")).toHaveLength(60);
    expect(screen.getByText("60 of 61 memory records")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 1 more" })).toBeTruthy();
  });

  it("grows one window at a time and says when the list is drained", () => {
    list({ records: many(61) });

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more" }));

    expect(screen.getAllByRole("listitem")).toHaveLength(61);
    expect(screen.getByText("— end of memory records —")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Load / })).toBeNull();
  });

  it("adds a full window, never the whole remainder", () => {
    list({ records: many(121) });

    // The page size is `min(60, total - shown)`: a single press must not drain
    // a 121-row list in one go, because that is the DOM the window exists to
    // hold back.
    expect(screen.getByText("60 of 121 memory records")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load 60 more" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(120);
    expect(screen.getByRole("button", { name: "Load 1 more" })).toBeTruthy();
  });

  it("draws no load-more row for a list that fits the window", () => {
    list({ records: many(3) });

    expect(screen.queryByRole("button", { name: /^Load / })).toBeNull();
    expect(screen.queryByText(/of 3 memory records/)).toBeNull();
  });
});

describe("the memory list's hand-off", () => {
  it("opens the Memory page", () => {
    const onManage = vi.fn();
    list({ onManage });

    fireEvent.click(screen.getByRole("button", { name: /Open Memory/ }));
    expect(onManage).toHaveBeenCalledWith("memory");
  });
});
