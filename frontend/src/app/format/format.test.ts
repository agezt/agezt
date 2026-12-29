import { describe, it, expect } from "vitest";
import { money, pct, byDescValue, fmtCount } from "@/app/format";

describe("money", () => {
  it("writes a price the way people do, and rounds nothing away under a dollar", () => {
    expect(money(0)).toBe("$0");
    expect(money(75_000_000)).toBe("$0.075");
    expect(money(420_000_000)).toBe("$0.42");
    expect(money(1_000_000)).toBe("$0.001");
    expect(money(400_000_000)).toBe("$0.40");
    expect(money(5_000)).toBe("under $0.0001");
    expect(money(5_000_000_000)).toBe("$5.00");
    expect(money(undefined)).toBe("$0");
  });
});

describe("pct", () => {
  it("formats a 0..1 rate as an integer percent", () => {
    expect(pct(0.5)).toBe("50%");
    expect(pct(0.333)).toBe("33%");
    expect(pct(undefined)).toBe("0%");
  });
  it("returns an em dash when the denominator is zero", () => {
    expect(pct(0.5, 0)).toBe("—");
    expect(pct(0.5, 3)).toBe("50%");
  });
});

describe("fmtCount", () => {
  it("rounds half-tenths up in thousands and millions", () => {
    expect(fmtCount(9849)).toBe("9.8K");
    expect(fmtCount(9850)).toBe("9.9K");
    expect(fmtCount(9851)).toBe("9.9K");
    expect(fmtCount(10_000)).toBe("10K");
    expect(fmtCount(1_149_999)).toBe("1.1M");
    expect(fmtCount(1_150_000)).toBe("1.2M");
  });
  it("keeps one decimal below 10K so small counts stay distinguishable", () => {
    expect(fmtCount(950)).toBe("950");
    expect(fmtCount(9840)).toBe("9.8K");
    expect(fmtCount(12400)).toBe("12K");
    expect(fmtCount(1_500_000)).toBe("1.5M");
    expect(fmtCount(1_000_000)).toBe("1M");
  });
});

describe("byDescValue", () => {
  it("sorts keys by descending numeric value", () => {
    expect(byDescValue({ a: 1, b: 9, c: 5 })).toEqual(["b", "c", "a"]);
  });
  it("handles an empty object", () => {
    expect(byDescValue({})).toEqual([]);
  });
});
