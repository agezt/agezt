// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import * as React from "react";
import { render, fireEvent, act, cleanup } from "@testing-library/react";
import { UIProvider } from "@/components/feedback";
import { DataV2 } from "./data";

function jsonResp(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
}

describe("DataV2 (F23 regression)", () => {
  it("cancels pending debounced search timer when switching collections", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      if (url.includes("/api/data/collections")) {
        return Promise.resolve(
          jsonResp({
            collections: [
              { name: "expenses", title: "Expenses", count: 1, fields: [{ name: "item", type: "text" }] },
              { name: "contacts", title: "Contacts", count: 1, fields: [{ name: "item", type: "text" }] },
            ],
          }),
        );
      }
      if (url.includes("/api/data/records")) {
        if (url.includes("collection=expenses")) {
          return Promise.resolve(jsonResp({ records: [{ id: "e1", fields: { item: "Coffee" } }] }));
        }
        return Promise.resolve(jsonResp({ records: [{ id: "c1", fields: { item: "Alice" } }] }));
      }
      return Promise.resolve(jsonResp({}));
    });

    const { getByText, getByPlaceholderText, queryByText } = render(
      React.createElement(UIProvider, null, React.createElement(DataV2, null)),
    );
    await flush();

    const searchInput = getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: "a" } });
    calls.length = 0;
    fireEvent.click(getByText("Contacts"));
    await flush();

    await act(async () => {
      vi.advanceTimersByTime(300);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(calls.some((u) => u.includes("collection=expenses"))).toBe(false);
    expect(queryByText("Alice")).not.toBeNull();
    expect(queryByText("Coffee")).toBeNull();
  });
});
