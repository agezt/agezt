// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { AgentEvent } from "@/app/events";
import { alertLink, groupAlerts, loadSeen, mergeEvents, saveSeen, unseen } from "./alertfeed";

const NOW = 1_800_000_000_000;
const ev = (seq: number, kind: string, minutesAgo: number, payload: Record<string, unknown> = {}, corr?: string): AgentEvent => ({
  seq,
  id: `e${seq}`,
  kind,
  ts_unix_ms: NOW - minutesAgo * 60_000,
  payload,
  correlation_id: corr,
});

describe("the alert feed", () => {
  beforeEach(() => localStorage.clear());

  it("lists a repeated problem once, with its count and latest time", () => {
    const groups = groupAlerts(
      [
        ev(1, "rate.limited", 90, { provider: "openai" }),
        ev(2, "budget.exceeded", 60),
        ev(3, "rate.limited", 5, { provider: "openai" }),
        ev(4, "rate.limited", 50, { provider: "groq" }),
        ev(5, "tool.result", 1),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.detail, g.count, g.tsMs])).toEqual([
      ["openai", 2, NOW - 5 * 60_000],
      ["groq", 1, NOW - 50 * 60_000],
      ["", 1, NOW - 60 * 60_000],
    ]);
    expect(groups[0].firstMs).toBe(NOW - 90 * 60_000);
  });

  it("sees through ids, times and counts, not through a different error", () => {
    const failed = (seq: number, error: string) => ev(seq, "task.failed", seq, { error });
    const groups = groupAlerts(
      [
        failed(1, "openai: status 429: used 29812 of 30000 tokens, try again in 1.204s (request req_8Kd02xZ9)"),
        failed(2, "openai: status 429: used 30000 of 30000 tokens, try again in 340ms (request req_77aQpL31)"),
        failed(3, "openai: status 401: wrong key"),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.count, g.detail.slice(8, 18)])).toEqual([
      [2, "status 429"],
      [1, "status 401"],
    ]);
  });

  it("keeps a halt after the resume, and drops what is older than a week", () => {
    const groups = groupAlerts([ev(1, "halt", 30), ev(2, "resume", 20), ev(3, "task.failed", 8 * 24 * 60)], NOW);
    expect(groups.map((g) => g.title)).toEqual(["everything is stopped"]);
  });

  it("counts only what happened, or happened again, since the last look", () => {
    const groups = groupAlerts(
      [ev(1, "rate.limited", 90), ev(2, "halt", 60), ev(3, "rate.limited", 5), ev(4, "task.failed", 80)],
      NOW,
    );
    expect(unseen(groups, 0)).toEqual({ warning: 2, critical: 1 });
    expect(unseen(groups, NOW - 30 * 60_000)).toEqual({ warning: 1, critical: 0 });
    expect(unseen(groups, NOW)).toEqual({ warning: 0, critical: 0 });
  });

  it("takes an event that arrives both ways once, in order", () => {
    const merged = mergeEvents([ev(2, "halt", 5), ev(3, "halt", 1)], [ev(2, "halt", 5), ev(1, "halt", 9)]);
    expect(merged.map((e) => e.seq)).toEqual([3, 2, 1]);
  });

  it("remembers the last look", () => {
    expect(loadSeen()).toBe(0);
    saveSeen(NOW);
    expect(loadSeen()).toBe(NOW);
  });

  it("says where to act", () => {
    const link = (e: AgentEvent) => alertLink(groupAlerts([e], NOW)[0])?.href;
    expect(link(ev(1, "budget.near_limit", 1))).toBe("#mission");
    expect(link(ev(1, "provider.breaker_open", 1, { provider: "x" }))).toBe("#models");
    expect(link(ev(1, "channel.error", 1, { channel: "telegram" }))).toBe("#channels");
    expect(link(ev(1, "task.failed", 1, {}, "run 1"))).toBe("#runs/run%201");
    expect(link(ev(1, "halt", 1))).toBeUndefined();
  });
});
