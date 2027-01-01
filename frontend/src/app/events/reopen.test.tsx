// @vitest-environment jsdom
//
// The event stream while AGEZT restarts: the page opens it again with a new key, says so
// when it is no longer let in, and reads what it missed.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventsProvider, useEvents } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { onSignedOut, tellSignedIn } from "@/app/api/signed-out";

class Stream {
  static all: Stream[] = [];
  onopen?: () => void;
  onerror?: () => void;
  onmessage?: (m: { data: string }) => void;
  closed = false;
  constructor(public url: string) {
    Stream.all.push(this);
  }
  close() {
    this.closed = true;
  }
}

const key = vi.fn();
const read = vi.fn();
function Page() {
  const { connected, events } = useEvents();
  useCaughtUp(read);
  return <p>{`${connected ? "on" : "off"} ${events.length}`}</p>;
}
const last = () => Stream.all[Stream.all.length - 1];
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  Stream.all = [];
  key.mockReset().mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ token: `k${key.mock.calls.length}` }) }));
  read.mockReset();
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", key);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const refuse = { ok: false, status: 401, json: async () => ({}) };

it("opens a lost stream again with a new key and reads what it missed", async () => {
  render(<EventsProvider><Page /></EventsProvider>);
  await pass(0);
  expect(last().url).toBe("/events?st=k1");
  act(() => last().onopen?.());
  expect(read).toHaveBeenCalledTimes(1);

  const old = last();
  act(() => old.onerror?.());
  expect(old.closed).toBe(true);
  expect(screen.getByText("off 0")).toBeTruthy();
  await pass(600);
  expect(Stream.all).toHaveLength(2);
  expect(last().url).toBe("/events?st=k2");
  act(() => last().onopen?.());
  act(() => last().onmessage?.({ data: '{"id":"e1"}' }));
  expect(screen.getByText("on 1")).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);

  // A late word of the old one changes nothing.
  act(() => old.onerror?.());
  await pass(20_000);
  expect(Stream.all).toHaveLength(2);
});

it("says when it is no longer let in, and opens at once after the login", async () => {
  const out = vi.fn();
  const off = onSignedOut(out);
  key.mockImplementation(async () => refuse);
  render(<EventsProvider><Page /></EventsProvider>);
  await pass(0);
  expect(out).toHaveBeenCalledTimes(1);
  expect(Stream.all).toHaveLength(0); // the old key is not tried in the address
  await pass(60_000);
  key.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ token: "new" }) }));
  act(() => tellSignedIn());
  await pass(0);
  expect(last().url).toBe("/events?st=new");
  off();
});

it("waits for an AGEZT that is away without asking all the time, and is not signed out by it", async () => {
  const out = vi.fn();
  const off = onSignedOut(out);
  key.mockRejectedValue(new TypeError("Failed to fetch"));
  render(<EventsProvider><Page /></EventsProvider>);
  await pass(60_000);
  expect(out).not.toHaveBeenCalled();
  expect(key.mock.calls.length).toBeGreaterThan(8);
  expect(key.mock.calls.length).toBeLessThan(20);
  off();
});

it("stops with the page", async () => {
  const { unmount } = render(<EventsProvider><Page /></EventsProvider>);
  await pass(0);
  act(() => last().onerror?.());
  unmount();
  await pass(60_000);
  expect(Stream.all).toHaveLength(1);
});
