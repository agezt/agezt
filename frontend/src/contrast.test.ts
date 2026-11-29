// The console's colours must be readable, and the reading must be MEASURED.
//
// `lib/tone.ts` gives five meanings a colour: good, warn, bad, accent, muted.
// Those colours are the console's status language — `text-good` appears 103
// times, `text-bad` 148 — so if one of them is not legible, the console is
// lying to the operator about the state of the system. "warn" is the worst
// case: it is the colour that says "look at this".
//
// The audit found the light theme failing WCAG AA on every status colour:
// `good` at 3.20:1, `warn` at 2.55:1, `bad` at 4.11:1, `accent` at 4.07:1
// against the background, all under the 4.5:1 floor. Eleven of seventeen
// audited pairs failed, and the chip case — the tint of the tone over the
// surface — failed twelve more, down to 2.24:1.
//
// So this file does three things:
//
//   1. it parses the REAL token values out of `index.css` — not a copy, the
//      file the browser reads;
//   2. it converts OKLCH to sRGB the way CSS Color 4 does (reduce chroma
//      until the colour is in gamut, keeping lightness and hue) — clipping
//      instead gives a different colour and therefore a wrong ratio;
//   3. it asserts every meaningful pair clears AA, in BOTH themes.
//
// The chip case is the binding constraint, and it is the one a flat-surface
// check misses: a 10% tint of the tone moves the background TOWARD the text
// colour, so the chip contrast is LOWER than the flat contrast at the same
// lightness. Both are asserted here.
//
// The border pair is deliberately NOT asserted at 3:1: a recessive border is
// the design (M979 — "borders recede; depth comes from elevation + glass"),
// and WCAG 1.4.11 governs borders that carry MEANING, not separators. The
// meaningful borders are the ones a control draws around itself, and those
// are checked as `--border-default` in the V2 token scale.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const CSS = readFileSync(new URL("./index.css", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "utf8");

/** One OKLCH colour. */
type Oklch = { l: number; c: number; h: number };

/** Parse `--name: oklch(L C H);` out of a block of CSS. */
function token(block: string, name: string): Oklch {
  const re = new RegExp(`--${name}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([^)]+)\\)`);
  const m = block.match(re);
  if (!m) throw new Error(`token --${name} not found`);
  // The accent's hue is user-tunable: `var(--accent-hue, 255)`. The audit uses
  // the DEFAULT hue, because that is what an install without a stored
  // preference shows — and a hue the operator can rotate through the whole
  // circle must clear AA at its worst, not only at the default.
  const hueRaw = m[3].trim();
  const hue = hueRaw.startsWith("var(")
    ? parseFloat(hueRaw.slice(hueRaw.indexOf(",") + 1, hueRaw.lastIndexOf(")")))
    : parseFloat(hueRaw);
  return { l: parseFloat(m[1]), c: parseFloat(m[2]), h: hue };
}

/**
 * The body of a CSS rule.
 *
 * The selector must be followed by `{` — matching the bare selector would
 * find `.dark` inside `@custom-variant dark (&:is(.dark *));` and read the
 * LIGHT block under the name of the dark one.
 */
function block(selector: string): string {
  const re = new RegExp(`(^|[},;\\s])${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`);
  const m = CSS.match(re);
  if (!m || m.index === undefined) throw new Error(`${selector} not found`);
  const open = CSS.indexOf("{", m.index);
  const close = CSS.indexOf("}", open);
  return CSS.slice(open + 1, close);
}

const LIGHT = block(":root");
const DARK = block(".dark");

// --- OKLCH -> sRGB, with CSS Color 4 gamut mapping -------------------------

type Rgb = [number, number, number];

const EPS = 1e-4;

function toLinearSrgb({ l, c, h }: Oklch): Rgb {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const bAxis = c * Math.sin(rad);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * bAxis;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * bAxis;
  const s_ = l - 0.0894841775 * a - 1.291485548 * bAxis;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -EPS && v <= 1 + EPS);

function encode(c: number): number {
  if (c <= 0.0031308) return 12.92 * c;
  return 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
}

/**
 * CSS Color 4 §13: map into sRGB by reducing CHROMA until the colour fits,
 * keeping lightness and hue. Clipping the channels instead produces a
 * different colour (and so a different ratio) than what a browser paints.
 */
function toRgb(colour: Oklch): Rgb {
  let rgb = toLinearSrgb(colour);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = colour.c;
    for (let i = 0; i < 64; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(toLinearSrgb({ ...colour, c: mid }))) lo = mid;
      else hi = mid;
    }
    rgb = toLinearSrgb({ ...colour, c: lo });
  }
  return rgb.map((v) => Math.min(1, Math.max(0, encode(v)))) as Rgb;
}

// --- WCAG 2.x contrast ----------------------------------------------------

function luminance(rgb: Rgb): number {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb.map(lin) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(fg: Rgb, bg: Rgb): number {
  const a = luminance(fg);
  const b = luminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** CSS alpha compositing in sRGB space — what `bg-good/10` does. */
function over(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return fg.map((f, i) => f * alpha + bg[i] * (1 - alpha)) as Rgb;
}

// --- The audit ------------------------------------------------------------

const SURFACES = ["background", "card", "panel"] as const;
/** The five tones of `lib/tone.ts`. */
const TONES = ["accent", "good", "warn", "bad", "muted"] as const;

/**
 * The accent's hue is user-tunable (M716) and `lib/accent.ts` offers ten
 * presets. So the accent must clear AA at EVERY preset hue, not only at the
 * default — otherwise the console is legible in one theme of the operator's
 * choosing and unreadable in nine others. The list is the ten from
 * `ACCENTS`; a hue that is not offered does not have to pass.
 */
const ACCENT_HUES = [255, 280, 300, 330, 10, 45, 75, 150, 185, 220];

const AA_TEXT = 4.5;

function audit(theme: string, css: string) {
  const rgb = (name: string) => toRgb(token(css, name));
  const failures: string[] = [];

  for (const tone of TONES) {
    const fg = rgb(tone);
    for (const surface of SURFACES) {
      const bg = rgb(surface);
      const flat = ratio(fg, bg);
      if (flat < AA_TEXT) {
        failures.push(
          `${theme}: ${tone} on ${surface} — flat text ${flat.toFixed(2)}:1 (need ${AA_TEXT})`,
        );
      }
      // The chip: bg-<tone>/10 over the surface, with text-<tone> on top.
      const chip = ratio(fg, over(fg, bg, 0.1));
      if (chip < AA_TEXT) {
        failures.push(
          `${theme}: ${tone} on ${surface} — chip text ${chip.toFixed(2)}:1 (need ${AA_TEXT})`,
        );
      }
    }
  }
  return failures;
}

/** The accent at every hue the operator can pick. */
function auditAccentHues(theme: string, css: string) {
  const failures: string[] = [];
  const { l, c } = token(css, "accent");
  for (const hue of ACCENT_HUES) {
    const fg = toRgb({ l, c, h: hue });
    for (const surface of SURFACES) {
      const bg = toRgb(token(css, surface));
      const flat = ratio(fg, bg);
      if (flat < AA_TEXT) {
        failures.push(
          `${theme}: accent(hue ${hue}) on ${surface} — flat text ${flat.toFixed(2)}:1 (need ${AA_TEXT})`,
        );
      }
      const chip = ratio(fg, over(fg, bg, 0.1));
      if (chip < AA_TEXT) {
        failures.push(
          `${theme}: accent(hue ${hue}) on ${surface} — chip text ${chip.toFixed(2)}:1 (need ${AA_TEXT})`,
        );
      }
    }
  }
  return failures;
}

describe("colour contrast", () => {
  it("reads both themes out of index.css", () => {
    // If the parser stops finding the blocks, the audit below would pass
    // vacuously — so assert the tokens were actually read.
    expect(token(LIGHT, "good").l).toBeGreaterThan(0);
    expect(token(DARK, "good").l).toBeGreaterThan(0);
    expect(SURFACES.length).toBe(3);
    expect(TONES.length).toBe(5);
  });

  it("clears WCAG AA for every status colour in the LIGHT theme", () => {
    const failures = audit("light", LIGHT);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("clears WCAG AA for every status colour in the DARK theme", () => {
    const failures = audit("dark", DARK);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("clears WCAG AA for the accent at EVERY hue the operator can pick", () => {
    const failures = [...auditAccentHues("light", LIGHT), ...auditAccentHues("dark", DARK)];
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
