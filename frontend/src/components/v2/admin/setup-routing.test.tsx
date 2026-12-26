// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import * as React from "react";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { UIProvider } from "@/components/feedback";
import { SetupV2 } from "./setup";

function jsonResp(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SetupV2 (F22 regression)", () => {
  it("allows deselecting all routing tasks instead of snapping them back on", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/catalog")) {
        return Promise.resolve(
          jsonResp({
            providers: [
              {
                id: "openai",
                name: "OpenAI",
                has_key: true,
                configured: true,
                models: [{ id: "gpt-4o", name: "GPT-4o" }],
              },
            ],
          }),
        );
      }
      if (url.includes("/api/routing")) {
        return Promise.resolve(jsonResp({ task_types: ["chat", "code"], chains: {} }));
      }
      if (url.includes("/api/chains")) {
        return Promise.resolve(jsonResp({ chains: {}, default: "" }));
      }
      return Promise.resolve(jsonResp({ ok: true }));
    });

    const { findByRole, getByRole, findByText } = render(
      React.createElement(UIProvider, null, React.createElement(SetupV2, null)),
    );

    fireEvent.click(await findByRole("button", { name: /keep the current one/i }));
    fireEvent.click(await findByRole("button", { name: /use openai/i }));
    fireEvent.click(await findByRole("button", { name: "Use model gpt-4o" }));

    const chatBtn = await findByRole("button", { name: /use the stand-ins for chat/i });
    const codeBtn = getByRole("button", { name: /use the stand-ins for code/i });

    fireEvent.click(chatBtn);
    fireEvent.click(codeBtn);
    await waitFor(() => {
      expect(chatBtn.getAttribute("aria-pressed")).toBe("false");
      expect(codeBtn.getAttribute("aria-pressed")).toBe("false");
    });

    fireEvent.click(getByRole("button", { name: /save and go on/i }));
    await findByText(/choose at least one/i);
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/api/routing/set"))).toBe(false);
  });
});
