import { describe, expect, it } from "vitest";

import { standingInitiativeMode, standingInitiativeWire } from "./standing";

describe("what an order may do", () => {
  it("sends 'only report' by name, because the daemon takes an empty mode as 'act'", () => {
    expect(standingInitiativeWire("inform")).toBe("inform_only");
    expect(standingInitiativeWire("ask")).toBe("ask");
  });
  it("never shows an order without a mode as one that only reports", () => {
    expect(standingInitiativeMode("")).toBe("act_or_ask");
    expect(standingInitiativeMode(undefined)).toBe("act_or_ask");
    expect(standingInitiativeMode("inform_only")).toBe("inform");
  });
});
