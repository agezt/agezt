// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AgentEvent } from "@/app/events";
import { money } from "@/app/format";

const BUDGET = { utc_date: "2026-05-29", spent_mc: 16_500_000_000, ceiling_mc: 20_000_000_000, per_task: [], strict_pricing: false };
let replies: Record<string, unknown>;
let down: Set<string>;
let listen: (e: AgentEvent) => void;
const asked: string[] = [];
const postAction = vi.fn(async (_path: string, _params?: Record<string, string>) => ({ ...BUDGET }));
const chat = { busy: false, messages: [] as unknown[], send: vi.fn(), enqueue: vi.fn(), newChat: vi.fn() };

vi.mock("@/app/events", () => {
  // One function for good, as the real one: a new one at each drawing starts the page's wait again.
  const subscribe = (fn: typeof listen) => ((listen = fn), () => {});
  return { useEvents: () => ({ events: [], connected: true, lastEventAt: 0, subscribe }) };
});
vi.mock("@/app/api", () => ({
  getJSON: async (path: string, params?: Record<string, string>) => {
    asked.push(path);
    if (down.has(path)) throw new Error("down");
    const r = replies[path];
    return typeof r === "function" ? r(params) : (r ?? {});
  },
  postAction: (path: string, params?: Record<string, string>) => postAction(path, params),
}));
vi.mock("@/lib/chatStore", () => ({ useChat: () => chat }));

import { UIProvider } from "@/components/feedback";
import { spendSub, spendTone } from "@/components/v2/observe/spending-limit";
import { Home } from "./home";

let id = 0;
const run = (over: Record<string, unknown> = {}) => ({
  correlation_id: `run-${id++}`,
  agent: "ops",
  intent: "Check the disk",
  answer_preview: "Plenty of room.",
  status: "completed",
  started_unix_ms: Date.now() - 1000,
  completed_unix_ms: Date.now(),
  parent_correlation: "",
  ...over,
});
const runs = (...rows: unknown[]) => ({ count: rows.length, next_cursor: "", runs: rows });
const show = () =>
  render(
    <UIProvider>
      <Home />
    </UIProvider>,
  );
const title = () => screen.getByRole("heading", { level: 1 }).textContent;

beforeEach(() => {
  down = new Set();
  asked.length = 0;
  location.hash = "";
  chat.busy = false;
  chat.messages = [];
  vi.clearAllMocks();
  replies = {
    "/api/runs": runs(run()),
    "/api/agents": { profiles: [{ slug: "ops", name: "Operations" }] },
    "/api/schedules": { schedules: [] },
    "/api/approvals": { pending: [], count: 0 },
    "/api/version": { agezt: "1.2.3", revision: "abcdef1234" },
    "/api/budget": BUDGET,
    "/api/attention": { items: [], count: 0 },
  };
});
afterEach(cleanup);

describe("Home", () => {
  it("tells the day: how it went, who did what, and a way into the run", async () => {
    show();
    await waitFor(() => expect(title()).toBe("One thing got done today."));
    const happened = screen.getByRole("region", { name: "What happened" });
    expect(await within(happened).findByText(/Operations/)).toBeTruthy();
    expect(within(happened).getByText("Plenty of room.")).toBeTruthy();
    fireEvent.click(within(happened).getByRole("button", { name: /Check the disk/ }));
    expect(location.hash).toMatch(/^#runs\/run-/);
  });

  it("does not call an unread day a quiet one", async () => {
    down.add("/api/runs");
    show();
    expect((await screen.findByRole("alert")).textContent).toContain("today's work");
    expect(title()).toBe("Today");
  });

  it("does not call unread spending zero", async () => {
    down.add("/api/budget");
    show();
    expect((await screen.findByRole("alert")).textContent).toContain("today's spend");
    expect(screen.queryByText(/Spent \$0/)).toBeNull();
  });

  it("reads a busy day page by page, and says so when it stops early", async () => {
    replies["/api/runs"] = (p: { cursor?: string }) => ({ ...runs(run()), next_cursor: String(Number(p.cursor ?? 0) + 1) });
    show();
    expect(await screen.findByText("A busy day: this shows its latest 3 runs.")).toBeTruthy();
    expect(asked.filter((p) => p === "/api/runs")).toHaveLength(3);
  });

  it("shows new work as soon as it ends", async () => {
    let late: (v: unknown) => void = () => {};
    replies["/api/attention"] = () => new Promise((done) => (late = done));
    show();
    await waitFor(() => expect(title()).toBe("One thing got done today."));
    replies["/api/runs"] = runs(run(), run());
    listen({ kind: "task.completed" } as AgentEvent);
    // The page is drawn again while it waits a moment for more of the same news.
    late({ items: [], count: 0 });
    await waitFor(() => expect(title()).toBe("Two things got done today."), { timeout: 5000 });
  });

  it("puts what waits for a decision first, and sends the answer", async () => {
    replies["/api/approvals"] = { pending: [{ id: "a1", capability: "shell", reason: "git push" }], count: 1 };
    show();
    await waitFor(() => expect(title()).toBe("One thing got done today. One needs you."));
    fireEvent.click(screen.getByRole("button", { name: "Approve shell: git push" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/decide", { id: "a1", decision: "grant" }));
  });

  it("shows what a yes would allow", async () => {
    replies["/api/approvals"] = {
      pending: [{ id: "a1", capability: "shell", tool_name: "bash", reason: "push", actor: "release", input: "git push origin main", predicted_effects: ["updates the remote branch"], affected_resources: ["origin/main"] }],
      count: 1,
    };
    show();
    expect(await screen.findByText("git push origin main")).toBeTruthy();
    expect(screen.getByText(/Asked by release with the tool bash/)).toBeTruthy();
    expect(screen.getByText("It will: updates the remote branch")).toBeTruthy();
    expect(screen.getByText("It touches: origin/main")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Approve/ })).toBeTruthy();
  });

  it.each([
    ["cannot be undone", { effect_class: "irreversible" }],
    ["is only made good afterwards", { effect_class: "compensable" }],
    ["has an effect nobody here knows", { effect_class: "quantum" }],
    ["has more effects than the card can show", { predicted_effects: ["x".repeat(130)], affected_resources: ["y".repeat(130)] }],
    ["wants to be confirmed", { confirmation_prompt: "Type DELETE" }],
    ["could mean something harmful", { harmful_interpretation: "wipes the disk" }],
    ["is too long to show whole", { input: "x".repeat(241) }],
  ])("sends a request that %s to its own page instead of offering a yes", async (_what, over) => {
    replies["/api/approvals"] = { pending: [{ id: "a1", capability: "shell", reason: "clean", ...over }], count: 1 };
    show();
    expect((await screen.findByRole("link", { name: "Review shell: clean" })).getAttribute("href")).toBe("#approvals");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Deny/ })).toBeTruthy();
  });

  it("lists what comes next, and draws what is due today", async () => {
    const soon = Math.min(Date.now() + 60_000, new Date().setHours(23, 59, 59, 0));
    replies["/api/schedules"] = {
      schedules: [
        { id: "s1", agent: "ops", intent: "Sweep the logs", enabled: true, next_run_unix: soon / 1000 },
        { id: "s2", agent: "ops", intent: "Paused one", enabled: false, next_run_unix: soon / 1000 },
      ],
    };
    show();
    const next = await screen.findByRole("region", { name: "Next up" });
    expect(await within(next).findByText("Sweep the logs")).toBeTruthy();
    expect(screen.queryByText("Paused one")).toBeNull();
    expect(screen.getByRole("region", { name: "Today, hour by hour" }).querySelector('[title^="Sweep the logs"]')).toBeTruthy();
  });

  it("asks for the next thing in a chat of its own", async () => {
    chat.messages = ["an older conversation"];
    const view = show();
    const box = screen.getByRole("textbox", { name: /What should .* do next/ });
    fireEvent.change(box, { target: { value: " Book a table " } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(chat.newChat).toHaveBeenCalled();
    // Not before the new chat is there: the old one would go along with it.
    expect(chat.send).not.toHaveBeenCalled();
    chat.messages = [];
    view.rerender(
      <UIProvider>
        <Home />
      </UIProvider>,
    );
    await waitFor(() => expect(chat.send).toHaveBeenCalledWith("Book a table"));
    expect(location.hash).toBe("#chat");
  });

  it("waits in line while an answer is being written", () => {
    chat.busy = true;
    show();
    fireEvent.change(screen.getByRole("textbox", { name: /do next/ }), { target: { value: "And then this" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(chat.enqueue).toHaveBeenCalledWith("And then this");
    expect(chat.newChat).not.toHaveBeenCalled();
  });

  it("changes the daily limit, and never lifts it by accident", async () => {
    show();
    const field = (await screen.findByLabelText("New limit per day, in dollars")) as HTMLInputElement;
    for (const typed of ["", "0", "-5", "ten"]) {
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.click(screen.getByRole("button", { name: "Save limit" }));
      expect(screen.getByText(/Enter an amount above 0/)).toBeTruthy();
    }
    expect(postAction).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: "$7.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limit" }));
    expect(postAction).toHaveBeenCalledWith("/api/budget/set", { ceiling_mc: "7500000000" });
    expect(await screen.findByText("The daily limit is $7.50.")).toBeTruthy();

    postAction.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Remove limit" }));
    const dialog = await screen.findByRole("dialog");
    expect(postAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove limit" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/budget/set", { ceiling_mc: "0" }));
  });
});

describe("today's spending", () => {
  it("warns where the daemon warns", () => {
    const at = (spent_mc: number, ceiling_mc = 20e9) => spendTone({ ...BUDGET, spent_mc, ceiling_mc });
    expect([at(15e9), at(16e9), at(20e9), at(99e9, 0)]).toEqual(["muted", "warn", "bad", "muted"]);
    expect(spendSub({ ...BUDGET, ceiling_mc: 0 })).toBe("no daily limit");
    expect(spendSub({ ...BUDGET, spent_mc: 21e9 })).toContain("limit reached");
  });

  it("is written the way a price is, and exactly where a cent would hide it", () => {
    expect([0, 1.2e6, 4.2e8, 16.5e9].map(money)).toEqual(["$0", "$0.0012", "$0.42", "$16.50"]);
  });
});
