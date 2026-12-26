// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import * as React from "react";
import { render, fireEvent, act, cleanup } from "@testing-library/react";
import { ArtifactsWorkspace } from "./artifacts-workspace";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
}

describe("ArtifactsWorkspace FileDetail (F27 regression)", () => {
  it("ignores stale large-file response after switching to a small file", async () => {
    const bigFetch = deferred<Response>();
    const smallFetch = deferred<Response>();
    let n = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/files/raw") || url.includes("path=big.txt") || url.includes("path=small.txt")) {
        return ++n === 1 ? bigFetch.promise : smallFetch.promise;
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            nodes: [
              { path: "big.txt", name: "big.txt", type: "file", size: 100 },
              { path: "small.txt", name: "small.txt", type: "file", size: 5 },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    const { findByText, queryByText } = render(React.createElement(ArtifactsWorkspace));
    fireEvent.click(await findByText("big.txt"));
    fireEvent.click(await findByText("small.txt"));

    await act(async () => {
      smallFetch.resolve(
        new Response("hello", {
          status: 200,
          headers: { "Content-Type": "text/plain", "content-length": "5" },
        }),
      );
    });
    await flush();

    await act(async () => {
      bigFetch.resolve(
        new Response("", {
          status: 200,
          headers: { "Content-Type": "text/plain", "content-length": "10000000" },
        }),
      );
    });
    await flush();

    expect(queryByText(/too large/i)).toBeNull();
  });
});
