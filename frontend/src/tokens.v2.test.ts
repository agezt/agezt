// The V2 token scale must exist, must exist in BOTH themes, must be reachable
// as a utility, and must be legible.
//
// WHY THIS EXISTS
//
// The console's colour list was a FLAT list: `--background --foreground --card
// --panel --muted --border --accent --good --warn --bad`. A flat list cannot
// say "the surface this floats on" or "the border that carries meaning", so
// every surface invents `bg-panel` or `bg-card` and the elevation reads as
// noise. The V2 plan (docs/CONSOLE-V2-PLAN.md §3.1) replaces it with a
// three-tier scale, and this gate is what holds that scale in place.
//
// FOUR RULES, FOUR TEETH
//
//   1. EVERY semantic token is defined in the light theme AND in the dark
//      theme, under the SAME name. A token that exists in one theme only is
//      a hole the operator sees as a wrong colour, not as a missing token.
//   2. EVERY colour token is mapped in `@theme inline`, so it is reachable as
//      a utility (`bg-surface-overlay`). A token nobody can name is dead
//      weight in the stylesheet.
//   3. The guarded surfaces name NO legacy flat colour. The old tokens stay
//      (V2 is a strangler), but a NEW component — and every retained surface
//      V2-5a retired — must speak the new vocabulary; otherwise the scale
//      starts as two vocabularies and stays two forever.
//   4. Every ink/status-on-surface pair clears WCAG AA (4.5:1), and every
//      MEANINGFUL border clears the 3:1 floor of WCAG 1.4.11.
//
// WHY THE BORDER RULE HAS A SPLIT
//
// WCAG 1.4.11 governs borders that carry MEANING, not separators. The
// console's M979 decision is "borders recede; depth comes from elevation and
// glass", so the decorative hairlines (`line-subtle`, `line-default`) are
// deliberately recessive and are NOT held to 3:1. The meaningful ones — the
// frame a control draws around itself (`line-control`) and an emphasised
// divider (`line-strong`) — ARE. Asserting 3:1 on every line would have
// meant rewriting the console's whole visual language; asserting nothing
// would have let a control's frame disappear.
//
// HOW THE COLOURS ARE MEASURED
//
// Exactly as in src/contrast.test.ts: the values are read out of the REAL
// `index.css` (not a copy), and OKLCH is converted to sRGB the way CSS
// Color 4 does — by reducing chroma until the colour is in gamut, keeping
// lightness and hue. Clipping the channels instead produces a different
// colour, and therefore a different ratio, than the browser paints.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL("./", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const CSS = readFileSync(join(SRC, "index.css"), "utf8");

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

/** Whether a block declares `--name:` at all. */
function declares(css: string, name: string): boolean {
  return new RegExp(`--${name}\\s*:`).test(css);
}

// --- The scale -------------------------------------------------------------

/** Tier 2 — the semantic colours. */
const COLOUR_TOKENS = [
  "surface-canvas",
  "surface-raised",
  "surface-overlay",
  "surface-sunken",
  "surface-inset",
  "ink-primary",
  "ink-secondary",
  "ink-muted",
  "ink-inverted",
  "line-subtle",
  "line-default",
  "line-control",
  "line-strong",
  "status-good",
  "status-warn",
  "status-bad",
  "status-info",
  "focus-ring",
] as const;

/** Tier 3 — the component slots. Theme-independent by nature. */
const SLOT_TOKENS = ["control-height", "control-radius", "row-height"] as const;

/** The semantic spacing scale. */
const SPACING_TOKENS = [
  "space-gutter",
  "space-section",
  "space-block",
  "space-inline",
  "space-field-gap",
  "space-row-gap",
] as const;

/**
 * The legacy flat colours. A token may still DECLARE these (the old
 * components still use them — V2 is a strangler), but the V2 primitive layer
 * must not NAME them.
 */
const LEGACY_COLOURS = [
  "background",
  "card",
  "panel",
  "foreground",
  "muted",
  "border",
  "good",
  "warn",
  "bad",
] as const;

/**
 * The utility prefixes a colour can appear under.
 *
 * `divide-` and `ring-offset-` are here because V2-5a rewrote their instances
 * (`divide-border/20`, `ring-offset-card`): a rule that cannot see a spelling
 * cannot hold it. (`ring-offset` must precede `ring` — the alternation stops
 * at the first match that works.)
 */
const PREFIXES = [
  "bg",
  "text",
  "border",
  "ring-offset",
  "ring",
  "divide",
  "from",
  "to",
  "via",
  "fill",
  "stroke",
  "outline",
  "decoration",
  "caret",
  "shadow",
];

// --- OKLCH -> sRGB, with CSS Color 4 gamut mapping -------------------------

type Oklch = { l: number; c: number; h: number };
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
    -0.0041960863 * L - 0.7034186147 * M + 1.7076147010 * S,
  ];
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -EPS && v <= 1 + EPS);

function encode(c: number): number {
  if (c <= 0.0031308) return 12.92 * c;
  return 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
}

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

/**
 * The value of a token, resolved.
 *
 * A token may be a literal `oklch(...)` or a reference to another token
 * (`--focus-ring: var(--accent)`) — a reference is resolved so that the
 * measurement sees the colour the browser paints, not the name of it.
 */
function value(css: string, name: string, seen: string[] = []): Oklch {
  if (seen.includes(name)) throw new Error(`token cycle: ${[...seen, name].join(" -> ")}`);
  const re = new RegExp(`--${name}\\s*:\\s*([^;]+);`);
  const m = css.match(re);
  if (!m) throw new Error(`token --${name} not found`);
  const raw = m[1].trim();

  const ref = raw.match(/^var\(\s*--([\w-]+)/);
  if (ref) return value(css, ref[1], [...seen, name]);

  const ok = raw.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([^)]+)\)/);
  if (!ok) throw new Error(`token --${name} is not an oklch value: ${raw}`);
  const hueRaw = ok[3].trim();
  const hue = hueRaw.startsWith("var(")
    ? parseFloat(hueRaw.slice(hueRaw.indexOf(",") + 1, hueRaw.lastIndexOf(")")))
    : parseFloat(hueRaw);
  return { l: parseFloat(ok[1]), c: parseFloat(ok[2]), h: hue };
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

// --- The audit -------------------------------------------------------------

const SURFACES = ["surface-canvas", "surface-raised", "surface-overlay", "surface-sunken", "surface-inset"] as const;
const INKS = ["ink-primary", "ink-secondary", "ink-muted"] as const;
const STATUS = ["status-good", "status-warn", "status-bad", "status-info"] as const;
/** The borders that carry meaning — the ones WCAG 1.4.11 governs. */
const MEANINGFUL_LINES = ["line-control", "line-strong"] as const;
/** The decorative separators — deliberately recessive (M979). */
const DECORATIVE_LINES = ["line-subtle", "line-default"] as const;

const AA_TEXT = 4.5;
const AA_NONTEXT = 3.0;

/**
 * The V2 layers — the files that must speak the new vocabulary.
 *
 * Two of them: `components/ui/v2/` is the primitive layer (the Radix skins),
 * and `components/v2/` is the shell — the AppShell, the navigation, the
 * command palette and the Talk surfaces that sit on top of them.
 *
 * The walk is RECURSIVE. A gate that reads one directory level finds the
 * files that were there when it was written and silently stops seeing the
 * ones added later — `components/v2/talk/` would have been invisible to it,
 * and a gate that guards nothing is worse than no gate, because it reads as
 * a guarantee.
 */
const V2_LAYERS = [
  join(SRC, "components", "ui", "v2"),
  join(SRC, "components", "v2"),
];

/** Every source file under a layer, at any depth. */
function walkLayer(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walkLayer(p));
    else if (/\.tsx?$/.test(p) && !p.includes(".test.")) out.push(p);
  }
  return out;
}

/**
 * The retained surfaces V2-5a moved off the flat vocabulary.
 *
 * The V2 layers above are the NEW components; these are the surfaces that
 * were already there — the inspector, the run detail, the markdown view,
 * the tone maps, the API-key fields — which still spoke `text-muted`,
 * `bg-panel`, `border-border`. V2-5a rewrote them (and `lib/tone.ts`) onto
 * the semantic tokens, and this list is what holds the rewrite: every file
 * named here is walked by the rule below.
 *
 * The list is a CENSUS, not the destination: V2-5b deletes it and widens
 * the walk to every production source file under src/, so the whole tree —
 * not a hand-maintained list — is what the rule covers. Until then the
 * stale tooth below makes a listed file that disappeared (a rename, a
 * deletion) fail rather than silently widen the gap.
 */
const RETIRED_SURFACES = [
  "components/AccentPicker.tsx",
  "components/AgentAvatar.tsx",
  "components/AgentRepair.tsx",
  "components/AlertBell.tsx",
  "components/AttachPicker.tsx",
  "components/BlobArtifact.tsx",
  "components/ChannelSessions.tsx",
  "components/ConfigInventory.tsx",
  "components/ConnectionChip.tsx",
  "components/ConsoleName.tsx",
  "components/DataView.tsx",
  "components/DoctorIncidentTrees.tsx",
  "components/FileMention.tsx",
  "components/HelpDrawer.tsx",
  "components/IncidentBadges.tsx",
  "components/Inspector.tsx",
  "components/JsonView.tsx",
  "components/Markdown.tsx",
  "components/ModelChip.tsx",
  "components/MonacoView.tsx",
  "components/NotifyToggle.tsx",
  "components/RunDetail.tsx",
  "components/SuggestionsBar.tsx",
  "components/WorldGraph.tsx",
  "components/apikeys/ApiKeyField.tsx",
  "components/apikeys/ChatGPTSignInCard.tsx",
  "components/apikeys/KeyListItem.tsx",
  "components/feedback.tsx",
  "lib/tone.ts",
] as const;

/** Every file the vocabulary rule governs, as { file, path } pairs. */
function walkGuarded(): { file: string; path: string }[] {
  const out: { file: string; path: string }[] = [];
  for (const layer of V2_LAYERS) {
    for (const path of walkLayer(layer)) {
      out.push({ file: relative(SRC, path).replace(/\\/g, "/"), path });
    }
  }
  for (const file of RETIRED_SURFACES) {
    out.push({ file, path: join(SRC, file) });
  }
  return out;
}

/**
 * The source with its comments blanked out.
 *
 * The same rule as the primitive gate: a file that MENTIONS a colour in prose
 * has not put a colour in the code, and a gate that counts prose is a gate
 * that rots the first time someone writes a comment about `bg-panel`.
 *
 * And the same blind spot, closed the same way: string literals are matched
 * FIRST, so a `/*` inside a string — a URL glob, a route family written with a
 * trailing star — no longer opens a block comment that blanks the code up to
 * the next block-comment terminator. A raw `#hex` or a legacy flat colour in
 * such a region was invisible to the two rules below. The fix changes no
 * count in any file.
 */
const STRIP =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm;

function codeOnly(src: string): string {
  return src.replace(STRIP, (m: string, str: string | undefined, pre: string | undefined) => {
    if (str) return m; // a string literal, whole — a `/*` inside it is text
    if (m.startsWith("/*")) return m.replace(/[^\n]/g, " ");
    return pre ?? ""; // a line comment
  });
}

describe("the V2 token scale", () => {
  it("reads both themes out of index.css", () => {
    // If the parser stops finding the blocks, every assertion below would
    // pass vacuously — so assert the blocks were actually read.
    expect(LIGHT).toContain("--surface-canvas");
    expect(DARK).toContain("--surface-canvas");
    expect(COLOUR_TOKENS.length).toBe(18);
    expect(SURFACES.length).toBe(5);
  });

  it("defines every semantic token in BOTH themes, under the same name", () => {
    const problems: string[] = [];
    for (const name of COLOUR_TOKENS) {
      if (!declares(LIGHT, name)) problems.push(`light theme does not define --${name}`);
      if (!declares(DARK, name)) problems.push(`dark theme does not define --${name}`);
    }
    for (const name of SLOT_TOKENS) {
      if (!declares(LIGHT, name)) problems.push(`light theme does not define --${name}`);
    }
    for (const name of SPACING_TOKENS) {
      if (!declares(LIGHT, name)) problems.push(`light theme does not define --${name}`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("maps every colour token into @theme, so it is reachable as a utility", () => {
    const theme = block("@theme inline");
    const problems: string[] = [];
    for (const name of COLOUR_TOKENS) {
      // The accent family is already mapped by the pre-V2 theme block.
      const mapped =
        new RegExp(`--color-${name}\\s*:`).test(theme) ||
        (name === "focus-ring" && new RegExp("--color-focus-ring\\s*:").test(theme));
      if (!mapped) problems.push(`--${name} has no --color-* mapping in @theme inline`);
    }
    for (const name of SPACING_TOKENS) {
      if (!new RegExp(`--spacing-${name.replace(/^space-/, "")}\\s*:`).test(theme)) {
        problems.push(`--${name} has no --spacing-* mapping in @theme inline`);
      }
    }
    for (const name of SLOT_TOKENS) {
      const key = name === "control-height" ? "height" : name === "row-height" ? "height" : "radius";
      const suffix = name === "control-height" ? "control" : name === "row-height" ? "row" : "control";
      if (!new RegExp(`--${key}-${suffix}\\s*:`).test(theme)) {
        problems.push(`--${name} has no --${key}-* mapping in @theme inline`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("clears WCAG AA for every ink and status colour on every surface", () => {
    const problems: string[] = [];
    for (const [theme, css] of [["light", LIGHT], ["dark", DARK]] as const) {
      for (const name of [...INKS, ...STATUS]) {
        const fg = toRgb(value(css, name));
        for (const surface of SURFACES) {
          const bg = toRgb(value(css, surface));
          const r = ratio(fg, bg);
          if (r < AA_TEXT) {
            problems.push(`${theme}: ${name} on ${surface} — ${r.toFixed(2)}:1 (need ${AA_TEXT})`);
          }
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("clears the 3:1 floor for the borders that carry meaning", () => {
    const problems: string[] = [];
    for (const [theme, css] of [["light", LIGHT], ["dark", DARK]] as const) {
      for (const name of MEANINGFUL_LINES) {
        const fg = toRgb(value(css, name));
        for (const surface of ["surface-canvas", "surface-raised"] as const) {
          const bg = toRgb(value(css, surface));
          const r = ratio(fg, bg);
          if (r < AA_NONTEXT) {
            problems.push(`${theme}: ${name} on ${surface} — ${r.toFixed(2)}:1 (need ${AA_NONTEXT})`);
          }
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("keeps the decorative separators recessive (M979) rather than loud", () => {
    // The other half of the border rule: a decorative hairline that suddenly
    // reads at 3:1 would draw a table around every page. The console's
    // decision is that borders recede — so this asserts they STAY recessive.
    const problems: string[] = [];
    for (const [theme, css] of [["light", LIGHT], ["dark", DARK]] as const) {
      for (const name of DECORATIVE_LINES) {
        const fg = toRgb(value(css, name));
        for (const surface of ["surface-canvas", "surface-raised"] as const) {
          const bg = toRgb(value(css, surface));
          const r = ratio(fg, bg);
          if (r >= AA_NONTEXT) {
            problems.push(
              `${theme}: ${name} on ${surface} — ${r.toFixed(2)}:1 is no longer a recessive hairline ` +
                `(it now reads as a meaningful border)`,
            );
          }
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("keeps the focus ring visible against every surface", () => {
    // The ring is the console's "you are here". It follows the operator's
    // accent hue, so it is measured as the accent at the DEFAULT hue (the
    // one an install without a stored preference shows) — and the accent
    // gate in src/contrast.test.ts holds it at all ten selectable hues.
    const problems: string[] = [];
    for (const [theme, css] of [["light", LIGHT], ["dark", DARK]] as const) {
      const fg = toRgb(value(css, "focus-ring"));
      for (const surface of SURFACES) {
        const bg = toRgb(value(css, surface));
        const r = ratio(fg, bg);
        if (r < AA_NONTEXT) {
          problems.push(`${theme}: focus-ring on ${surface} — ${r.toFixed(2)}:1 (need ${AA_NONTEXT})`);
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("speaks only the new vocabulary in the V2 layers", () => {
    // A gate that walks an empty directory passes vacuously — assert the
    // layers it is guarding actually exist, at any depth.
    for (const layer of V2_LAYERS) {
      expect(walkLayer(layer).length).toBeGreaterThan(0);
    }
  });
});

describe("the guarded surfaces speak only the new vocabulary", () => {
  it("lists retired surfaces that exist", () => {
    // The other tooth: a listed file that no longer exists is a rule
    // guarding the void. A rename must move the entry, not silently drop
    // coverage.
    const missing = RETIRED_SURFACES.filter((f) => !existsSync(join(SRC, f)));
    expect(missing, missing.join("\n")).toEqual([]);
    expect(new Set(RETIRED_SURFACES).size, "duplicate entry").toBe(RETIRED_SURFACES.length);
  });

  it("pins the census size", () => {
    // V2-5a retired exactly these 29 files. A list that shrinks quietly is a
    // hole nobody sees: every entry removed from it removes a file from the
    // walk. The number moves when the next slice deletes the list and walks
    // the whole tree, not one entry at a time.
    expect(RETIRED_SURFACES.length).toBe(29);
  });

  it("names no legacy flat colour", () => {
    // The old tokens stay — the strangler moves surfaces one at a time. But
    // a NEW component must not start a third vocabulary: the V2 layers and
    // the surfaces V2-5a retired name no legacy flat colour — as a utility
    // class (`border-border`) or as a CSS variable (`var(--border)` in an
    // inline style). Both are the same declaration by another route.
    const problems: string[] = [];
    for (const name of LEGACY_COLOURS) {
      const re = new RegExp(`\\b(${PREFIXES.join("|")})-${name}\\b|var\\(--${name}\\)`);
      for (const { file, path } of walkGuarded()) {
        const src = codeOnly(readFileSync(path, "utf8"));
        if (re.test(src)) problems.push(`${file}: uses a legacy flat colour (${name})`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("no raw colour literal outside the token file", () => {
  // The last tooth of the token discipline: a raw `oklch()` or `#hex` in a
  // component is a colour that no theme can change and no gate can check.
  // The debt is MEASURED (D10) and listed here; each slice that moves a
  // literal into a token lowers its number, and the number here lowers with
  // it — in the same slice.
  const LEDGER: Record<string, number> = {};
  // V2-4 (the cut) emptied this ledger. The last entry — the old AppNav's 14
  // raw literals — went with the file; the legacy views that carried the rest
  // are gone and every retained surface speaks the semantic tokens. Any raw
  // literal in a production .tsx now fails outright.

  /** Every production `.tsx` under src/ — the surface the rule governs. */
  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) out.push(...walk(p));
      else if (p.endsWith(".tsx") && !p.includes(".test.")) out.push(p);
    }
    return out;
  }

  const literal = /oklch\(|#[0-9a-fA-F]{3,8}\b/g;

  const countLiterals = (src: string) => (codeOnly(src).match(literal) ?? []).length;

  it("does not add a raw colour literal", () => {
    const problems: string[] = [];
    for (const path of walk(SRC)) {
      const r = relative(SRC, path).replace(/\\/g, "/");
      const n = countLiterals(readFileSync(path, "utf8"));
      if (n === 0) continue;
      const allowed = LEDGER[r];
      if (allowed === undefined) {
        problems.push(`${r}: ${n} raw colour literal(s) — not on the ledger`);
      } else if (allowed !== n) {
        problems.push(`${r}: ${n} raw colour literal(s) but the ledger says ${allowed} — update the ledger`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("does not leave a stale entry on the ledger", () => {
    // The other tooth: a listed literal that no longer exists is a lie about
    // the code, and it is how a ledger rots.
    const stale: string[] = [];
    for (const [file, expected] of Object.entries(LEDGER)) {
      const path = join(SRC, file);
      let found = 0;
      try {
        found = countLiterals(readFileSync(path, "utf8"));
      } catch {
        stale.push(`${file}: on the ledger but the file does not exist`);
        continue;
      }
      if (found !== expected) {
        stale.push(
          `${file}: the ledger says ${expected} raw literal(s) but the file has ${found} — ` +
            (found === 0 ? "the debt was paid; remove the entry" : "the count changed; update the entry"),
        );
      }
    }
    expect(stale, stale.join("\n")).toEqual([]);
  });
});
