// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import * as React from "react";
import { render, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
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
  it.each([
    ["at once", false],
    ["after the choice", true],
  ])("allows deselecting all routing tasks instead of snapping them back on, routing answered %s", async (_, late) => {
    let answerRouting = () => {};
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
        const answer = jsonResp({ task_types: ["chat", "code"], chains: {} });
        return late ? new Promise((resolve) => (answerRouting = () => resolve(answer))) : Promise.resolve(answer);
      }
      if (url.includes("/api/chains")) {
        return Promise.resolve(jsonResp({ chains: {}, default: "" }));
      }
      return Promise.resolve(jsonResp({ ok: true }));
    });

    const { findByRole, getByRole, getAllByRole, findByText } = render(
      React.createElement(UIProvider, null, React.createElement(SetupV2, null)),
    );

    fireEvent.click(await findByRole("button", { name: /keep the current one/i }));
    fireEvent.click(await findByRole("button", { name: /use openai/i }));
    fireEvent.click(await findByRole("button", { name: "Use model gpt-4o" }));

    await findByRole("button", { name: /use the stand-ins for chat/i });
    if (!late) await waitFor(() => expect(getAllByRole("button", { name: /use the stand-ins for/i })).toHaveLength(2));
    const kinds = () => getAllByRole("button", { name: /use the stand-ins for/i });
    for (const b of kinds()) fireEvent.click(b);
    await act(async () => answerRouting());
    await waitFor(() => expect(kinds()).toHaveLength(2));
    for (const b of kinds()) expect(b.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(getByRole("button", { name: /save and go on/i }));
    await findByText(/choose at least one/i);
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/api/routing/set"))).toBe(false);
  });
});
