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
const old = { id: "old", sign_ins: [], pages: [], used_ms: 0, in_use: true };

beforeEach(() => {
  vi.clearAllMocks();
  getJSON.mockResolvedValue({ sessions: [shop, old], count: 2 });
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
  getJSON.mockResolvedValue({ sessions: [], count: 0 });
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
  getJSON.mockResolvedValue({ sessions: many, count: 75 });
  render(<BrowserSessionsV2 />);
  await row("s0");
  expect(screen.getAllByRole("listitem")).toHaveLength(60);
  fireEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(70);
  expect(screen.getByText(/5 older sessions are not shown/)).toBeTruthy();
});
