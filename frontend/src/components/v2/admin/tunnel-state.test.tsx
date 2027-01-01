// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { getJSON, withToken } = vi.hoisted(() => ({ getJSON: vi.fn(), withToken: vi.fn() }));
vi.mock("@/app/api", () => ({ getJSON, withToken }));

import { TunnelState } from "./tunnel-state";

const toast = vi.fn();
const writeText = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  withToken.mockImplementation((u: string) => u + "?token=T");
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(cleanup);

async function show(tunnel: unknown) {
  getJSON.mockResolvedValue({ tunnel });
  const page = render(<TunnelState toast={toast} />);
  await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/status"));
  return page;
}

describe("TunnelState", () => {
  it("is not there without a tunnel", async () => {
    const page = await show(undefined);
    expect(page.container.textContent).toBe("");
  });

  it("says why it does not work, and that it is waited for", async () => {
    await show({ service: "ngrok", problem: "ngrok is not running: no authtoken" });
    expect(await screen.findByText(/does not work.*no authtoken/)).toBeTruthy();
    cleanup();
    await show({ service: "ngrok" });
    expect(await screen.findByText(/has not said its address/)).toBeTruthy();
  });

  it("copies the link with the token, and never shows it", async () => {
    const page = await show({ service: "cloudflare", url: "https://x.trycloudflare.com", console: true, needs_token: true });
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://x.trycloudflare.com?token=T"));
    expect(page.container.textContent).not.toContain("token=T");
  });

  it("puts no token into a guessed address, or where the password is enough, or that leads elsewhere", async () => {
    for (const other of [{ console: true, needs_token: true, guessed: true }, { console: true }, { target: "http://127.0.0.1:1" }]) {
      await show({ service: "custom command", url: "https://help.example", ...other });
      fireEvent.click(await screen.findByRole("button", { name: "Copy address" }));
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith("https://help.example"));
      cleanup();
    }
    expect(withToken).not.toHaveBeenCalled();
  });

  it("says when the browser does not let it copy", async () => {
    writeText.mockRejectedValue(new Error("no"));
    await show({ service: "cloudflare", url: "https://x.trycloudflare.com", console: true, no_password: true, needs_token: true });
    expect(await screen.findByText(/Set a password/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The address could not be copied", "error"));
  });
});
