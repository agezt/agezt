// Primitive discipline — the console may not hand-roll an interactive
// primitive.
//
// WHY THIS EXISTS
//
// The console had **two** Radix packages in use (tabs, tooltip) against
// **25** hand-written `role="dialog"` sites across 23 files, **32**
// hand-positioned dropdown panels in 22 files, **7** native `<select>`s,
// **108** hand-written inputs and **7** separate native tables.
//
// That is not a style problem. Every one of those is a place where focus
// management, keyboard navigation, ARIA wiring and screen-reader announcements
// were re-implemented by hand, per surface. A bug fixed in the shared Modal
// did not reach the other 23 dialogs. The V2 redesign
// (docs/CONSOLE-V2-PLAN.md §3.2) replaces that substrate with Radix
// primitives; this gate is what keeps the replacement from eroding.
//
// TWO TEETH
//
// Like every ratchet in this repo, it has two:
//
//   1. A hand-rolled primitive that is NOT on the ledger below FAILS here —
//      new debt cannot land.
//   2. A ledger entry that no longer happens FAILS too — the debt was paid
//      and the ledger was not updated, which makes the ledger a lie about
//      the code.
//
// So the ledger shrinks as surfaces migrate (V2-3a..h) and it can never
// silently go stale.
//
// The ledger counts OCCURRENCES per file, not files, because a file with two
// hand-rolled dialogs carries two debts and must be migrated twice.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL("./", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/** Every source file under src/: the module graph is the graph. */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(p) && !p.endsWith(".d.ts") && !p.includes(".test.")) out.push(p);
  }
  return out;
}

const FILES = walk(SRC);

/**
 * The hand-rolled dialog debt, file → occurrence count.
 *
 * `components/ui/**` is exempt: the shared primitives are where a hand-rolled
 * dialog legitimately lives until it is replaced by its Radix counterpart
 * (the V2 layer under `components/ui/v2/` is exempt by construction — it IS
 * the replacement).
 *
 * The counts are occurrences of `role="dialog"` in CODE. Comments are
 * stripped first: a file that merely *mentions* the attribute in prose has
 * not hand-rolled a dialog, and a gate that counts prose is a gate that
 * rots the first time someone writes a comment.
 */
const LEDGER: Record<string, number> = {
  "App.tsx": 1,
  "components/AccentPicker.tsx": 1,
  "components/AttachPicker.tsx": 1,
  "components/HelpDrawer.tsx": 1,
  "components/ModelPicker.tsx": 1,
  "components/configcenter/page.tsx": 1,
  "features/agents/components/Roster.tsx": 2,
  "features/autonomy/components/Autonomy.tsx": 1,
  "features/channels/components/page.tsx": 1,
  "features/chat/impl/context.tsx": 1,
  "features/council/components/Council.tsx": 1,
  "features/data/components/page.tsx": 1,
  "features/incidents/components/IncidentPage.tsx": 1,
  "features/market/components/page.tsx": 1,
  "features/mcp/components/page.tsx": 1,
  "features/memory/components/page.tsx": 1,
  "features/policy/components/page.tsx": 1,
  "features/schedules/components/page.tsx": 1,
  "features/skills/components/page.tsx": 1,
  "features/standing/components/page.tsx": 1,
  "features/world/components/page.tsx": 1,
};

/** The V2 primitive layer — the replacement, so it is exempt. */
const V2_LAYER = "components/ui/v2/";

/** Files that may hand-roll a dialog: the shared primitives. */
const EXEMPT = "components/ui/";

function rel(path: string): string {
  return relative(SRC, path).replace(/\\/g, "/");
}

/**
 * The source with comments blanked out.
 *
 * Block comments are replaced by spaces (newlines kept) so line numbers stay
 * meaningful, and line comments are dropped from the `//` to the end of the
 * line. A `//` preceded by `:` is kept, because that is a URL inside a
 * string, not a comment.
 */
function codeOnly(src: string): string {
  const noBlocks = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  return noBlocks.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** The occurrences of a pattern in a file's code. */
function count(src: string, re: RegExp): number {
  return (codeOnly(src).match(re) ?? []).length;
}

describe("primitive discipline", () => {
  it("has files to check", () => {
    expect(FILES.length).toBeGreaterThan(100);
  });

  it("does not hand-roll a dialog outside the shared primitives", () => {
    const offenders: string[] = [];
    const actual: Record<string, number> = {};

    for (const path of FILES) {
      const r = rel(path);
      if (r.startsWith(V2_LAYER) || r.startsWith(EXEMPT)) continue;
      const n = count(readFileSync(path, "utf8"), /role="dialog"/g);
      if (n > 0) {
        actual[r] = n;
        const allowed = LEDGER[r];
        if (allowed === undefined) {
          offenders.push(`${r}: ${n} hand-rolled dialog(s) — not on the ledger`);
        } else if (allowed !== n) {
          offenders.push(
            `${r}: ${n} hand-rolled dialog(s) but the ledger says ${allowed} — update the ledger`,
          );
        }
      }
    }

    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("does not leave a stale entry on the ledger", () => {
    // The other tooth: a listed debt that no longer exists is a lie about the
    // code, and it is how a ledger rots. When a surface migrates, its entry
    // is removed HERE — in the same slice that migrated it.
    const stale: string[] = [];

    for (const [file, expected] of Object.entries(LEDGER)) {
      const path = join(SRC, file);
      let found = 0;
      try {
        found = count(readFileSync(path, "utf8"), /role="dialog"/g);
      } catch {
        stale.push(`${file}: on the ledger but the file does not exist`);
        continue;
      }
      if (found !== expected) {
        stale.push(
          `${file}: the ledger says ${expected} hand-rolled dialog(s) but the file has ${found} — ` +
            (found === 0
              ? "the debt was paid; remove the entry"
              : "the count changed; update the entry"),
        );
      }
    }

    expect(stale, stale.join("\n")).toEqual([]);
  });

  it("does not hand-roll a native select outside the shared primitives", () => {
    // The other half of the same story: a native `<select>` cannot show a
    // validation message beside the field it belongs to, so the app layer's
    // field contract needs a real listbox.
    const offenders: string[] = [];
    let total = 0;
    for (const path of FILES) {
      const r = rel(path);
      if (r.includes(V2_LAYER) || r.includes(EXEMPT)) continue;
      const n = count(readFileSync(path, "utf8"), /<select[\s>]/g);
      if (n > 0) {
        total += n;
        offenders.push(`${r}: ${n} native <select>(s)`);
      }
    }
    // The current debt is 7 native selects. This assertion records the
    // MEASURED number so it cannot silently grow; each V2-3 slice that
    // migrates a form lowers it, and the number here is lowered with it.
    expect(total, offenders.join("\n")).toBeLessThanOrEqual(7);
  });
});
