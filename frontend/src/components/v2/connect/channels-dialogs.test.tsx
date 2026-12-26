// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import * as React from "react";
import { render, fireEvent, act, cleanup } from "@testing-library/react";
import { UIProvider } from "@/components/feedback";
import { ChannelConnectDialog } from "./channels-dialogs";
import type { ChannelAccount, ChannelRow } from "@/lib/channels";

function jsonResp(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const oauthRow = {
  kind: "slack",
  display: "Slack",
  configured: false,
  enabled: false,
  oauth_supported: true,
  connect_method: "oauth",
  fields: [],
} as unknown as ChannelRow;

const acct = {
  label: "work",
  configured: false,
  fields: [],
} as unknown as ChannelAccount;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

describe("ChannelConnectDialog (F29 regression)", () => {
  it("cancels OAuth polling timer and callbacks on unmount", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let statusCalls = 0;
    const onSaved = vi.fn();
    vi.spyOn(window, "open").mockImplementation(() => null);
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/channel/oauth/start")) {
        return Promise.resolve(jsonResp({ authorize_url: "https://example.test/auth", state: "st-1" }));
      }
      if (url.includes("/api/channel/oauth/status")) {
        statusCalls++;
        return Promise.resolve(jsonResp({ status: "done" }));
      }
      return Promise.resolve(jsonResp({}));
    });

    const { getByLabelText, unmount } = render(
      React.createElement(
        UIProvider,
        null,
        React.createElement(ChannelConnectDialog, {
          open: true,
          onOpenChange: vi.fn(),
          onSaved,
          row: oauthRow,
          account: acct,
          isNew: true,
        }),
      ),
    );
    fireEvent.change(getByLabelText(/client id/i), { target: { value: "cid" } });
    fireEvent.change(document.getElementById("channel-oauth-secret")!, { target: { value: "csec" } });
    const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Sign in with Slack"))!;
    fireEvent.click(btn);
    await flush();

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(6000);
    });
    await flush();

    expect(statusCalls).toBe(0);
    expect(onSaved).not.toHaveBeenCalled();
  });
});
