// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { getJSON, postAction, toast, confirm } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock("@/app/api", () => ({ getJSON, postAction }));
vi.mock("@/components/feedback", () => ({ useUI: () => ({ toast, confirm }) }));

import { BrowserSessionsV2 } from "@/components/v2/connect/browser-sessions";

const shop = {
  id: "shop",
  sign_ins: [{ site: "id.example", unix_ms: Date.now() - 3_600_000 }],
  pages: ["shop.example"],
  used_ms: Date.now() - 60_000,
  in_use: false,
};
const desk = { computer: "home-pc", unavailable: "" };
const old = { id: "old", sign_ins: [], pages: [], used_ms: 0, in_use: true };

beforeEach(() => {
  vi.clearAllMocks();
  getJSON.mockResolvedValue({ sessions: [shop, old], count: 2, sign_in: desk });
  postAction.mockResolvedValue({ ended: "shop" });
});
afterEach(cleanup);

const row = async (name: string) => (await screen.findByRole("heading", { name })).closest("li") as HTMLElement;

it("says where you signed in, and what it does not know", async () => {
  render(<BrowserSessionsV2 />);
  const first = await row("shop");
  expect(first.textContent).toContain("You opened id.example to sign in");
  expect(first.textContent).toContain("shop.example");
  const second = await row("old");
  expect(second.textContent).toContain("Open now");
  expect(second.textContent).toContain("An agent may have signed in itself");
  expect((within(second).getByRole("button", { name: "End session old" }) as HTMLButtonElement).disabled).toBe(true);
});

it("ends a session only after a yes, and reads the list again", async () => {
  render(<BrowserSessionsV2 />);
  const button = within(await row("shop")).getByRole("button", { name: "End session shop" });
  confirm.mockResolvedValueOnce(false);
  fireEvent.click(button);
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(postAction).not.toHaveBeenCalled();
  confirm.mockResolvedValueOnce(true);
  getJSON.mockResolvedValue({ sessions: [], count: 0, sign_in: desk });
  fireEvent.click(button);
  await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/browser_sessions/end", { id: "shop" }));
  expect(await screen.findByText("No browser session")).toBeTruthy();
});

it("shows what the daemon said when it fails", async () => {
  confirm.mockResolvedValue(true);
  postAction.mockRejectedValueOnce(new Error("a browser has this session open"));
  render(<BrowserSessionsV2 />);
  fireEvent.click(within(await row("shop")).getByRole("button", { name: "End session shop" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("a browser has this session open", "error"));
  cleanup();
  getJSON.mockRejectedValueOnce(new Error("no answer"));
  render(<BrowserSessionsV2 />);
  expect(await screen.findByText("no answer")).toBeTruthy();
});

it("does not draw hundreds at once, and says what is missing", async () => {
  const many = Array.from({ length: 70 }, (_, i) => ({ ...shop, id: `s${i}` }));
  getJSON.mockResolvedValue({ sessions: many, count: 75, sign_in: desk });
  render(<BrowserSessionsV2 />);
  await row("s0");
  expect(screen.getAllByRole("listitem")).toHaveLength(60);
  fireEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(70);
  expect(screen.getByText(/5 older sessions are not shown/)).toBeTruthy();
});

it("opens a window for a site, waits, and says when it is over", async () => {
  render(<BrowserSessionsV2 />);
  fireEvent.click(await screen.findByRole("button", { name: "Sign in to a site" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toContain("home-pc");
  const open = within(dialog).getByRole("button", { name: "Open window" });
  fireEvent.click(open);
  expect(postAction).not.toHaveBeenCalled(); // no address yet
  fireEvent.change(within(dialog).getByLabelText(/Address of the site/), { target: { value: " new.example " } });
  postAction.mockRejectedValueOnce(new Error("no such host"));
  fireEvent.click(open);
  expect(await within(dialog).findByText("no such host")).toBeTruthy();
  const last = { session: "new.example", site: "new.example", opened_ms: Date.now(), open: true, problem: "" };
  getJSON.mockResolvedValue({ sessions: [shop], count: 1, sign_in: { ...desk, last } });
  fireEvent.click(open);
  await waitFor(() => expect(postAction).toHaveBeenLastCalledWith("/api/browser_sessions/sign_in", { url: "new.example", session: "" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("new.example is open on home-pc"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect((screen.getByRole("button", { name: "Sign in to a site" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: /Sign in again/ })).toBeNull(); // one window at a time
  getJSON.mockResolvedValue({ sessions: [shop], count: 1, sign_in: { ...desk, last: { ...last, open: false, problem: "it was not kept" } } });
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("did not work: it was not kept"), { timeout: 4000 });
});

it("signs in again in the same session", async () => {
  render(<BrowserSessionsV2 />);
  fireEvent.click(within(await row("shop")).getByRole("button", { name: "Sign in again at id.example in shop" }));
  await waitFor(() =>
    expect(postAction).toHaveBeenCalledWith("/api/browser_sessions/sign_in", { url: "https://id.example/", session: "shop" }),
  );
});

it("says why nobody can sign in, and offers no button for it", async () => {
  getJSON.mockResolvedValue({ sessions: [shop], count: 1, sign_in: { computer: "home-pc", unavailable: "Agents have no browser." } });
  render(<BrowserSessionsV2 />);
  await row("shop");
  expect(screen.getByRole("status").textContent).toContain("Agents have no browser.");
  expect(screen.queryByRole("button", { name: /Sign in/ })).toBeNull();
});
