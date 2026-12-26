// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import * as React from "react";
import { render, act, cleanup } from "@testing-library/react";
import { usePolled } from "./poll";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("usePolled (F24 regression)", () => {
  it("ignores stale responses and rejections from earlier overlapping ticks", async () => {
    vi.useFakeTimers();
    const p1 = deferred<string>();
    const p2 = deferred<string>();
    const p3 = deferred<string>();
    const p4 = deferred<string>();
    const queue = [p1, p2, p3, p4];
    let idx = 0;
    const load = vi.fn(() => queue[idx++].promise);

    let latest = { data: null as string | null, error: null as string | null };
    function Harness() {
      const s = usePolled("k", load, 1000);
      latest = { data: s.data, error: s.error };
      return null;
    }

    render(React.createElement(Harness));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await act(async () => {
      p2.resolve("fresh");
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      p1.resolve("stale");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(latest.data).toBe("fresh");
    expect(latest.error).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await act(async () => {
      p4.resolve("newest");
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      p3.reject(new Error("old timeout"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(latest.data).toBe("newest");
    expect(latest.error).toBeNull();
  });

  it("shows the answers of a server that is slower than the interval", async () => {
    vi.useFakeTimers();
    let n = 0;
    const load = () => new Promise<string>((res) => setTimeout(() => res(`answer ${++n}`), 1500));
    let latest = { data: null as string | null, loading: true };
    function Harness() {
      const s = usePolled("k", load, 1000);
      latest = { data: s.data, loading: s.loading };
      return null;
    }
    render(React.createElement(Harness));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(latest).toEqual({ data: "answer 1", loading: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(latest.data).toBe("answer 2");
  });
});
