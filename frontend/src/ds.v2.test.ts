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
  // `components/configcenter/page.tsx` used to carry 1: its hand-rolled
  // `ConfigModal`, wrapping the quick-config card and the agent runtime key
  // form. V2-3h deleted it and moved both forms to
  // `components/v2/admin/configcenter-dialogs.tsx` — one Radix implementation
  // the legacy page and the V2 surface both open — so the entry went to zero
  // and left the ledger in the same slice. The setting row itself moved to the
  // shared `components/v2/admin/configcenter-field.tsx` Radix dialog; the
  // legacy `components/configcenter/types.ts` is gone (the view types live in
  // `lib/configcenter.ts`).
  // `features/agents/components/Roster.tsx` used to carry 2: its retirement and
  // removal confirmations, drawn inline in the page body with no focus trap, no
  // Escape handling and no portal. V2-3e-6a deleted both and moved them to
  // `components/v2/fleet/roster-dialogs.tsx` — one Radix implementation the
  // legacy page and the V2 row both open — so the entry went to zero and left
  // the ledger in the same slice.
  // `features/channels/components/page.tsx` used to carry 1: its hand-rolled
  // `ChannelModal`, wrapping the inline `ConnectForm`. V2-3g-3 deleted it and
  // moved the form to `components/v2/connect/channels-dialogs.tsx` — one Radix
  // implementation the legacy page and the V2 surface both open — so the entry
  // went to zero and left the ledger in the same slice.
  "features/chat/impl/context.tsx": 1,
  // `features/data/components/page.tsx` used to carry 1: its hand-rolled
  // `RecordEditor`, the one write form (add/edit a record). V2-3f-3 deleted it
  // and moved the form to `components/v2/knowledge/data-dialogs.tsx` — one
  // Radix implementation the legacy page and the V2 row both open — so the
  // entry went to zero and left the ledger in the same slice.
  "features/incidents/components/IncidentPage.tsx": 1,
  // `features/market/components/page.tsx` used to carry 1: its hand-rolled
  // `MarketModal`, drawn twice (the sources panel and the pack page). V2-3e-2a
  // deleted it and moved both dialogs to `components/v2/fleet/market-dialogs.tsx`
  // — one Radix implementation the legacy page and the V2 row both render — so
  // the entry went to zero and left the ledger in the same slice.
  // `features/mcp/components/page.tsx` used to carry 1: its hand-rolled
  // `McpModal`, wrapping the inline `NewServerForm`. V2-3g-4 deleted it and
  // moved the form to `components/v2/connect/mcp-dialogs.tsx` — one Radix
  // implementation the legacy page and the V2 surface both open — so the entry
  // went to zero and left the ledger in the same slice.
  // `features/memory/components/page.tsx` used to carry 1: its hand-rolled
  // `MemoryModal`, wrapping the teach/revise forms. V2-3f-5 deleted it and
  // moved the two forms to `components/v2/knowledge/memory-dialogs.tsx` — one
  // Radix implementation the legacy page and the V2 row both open — so the
  // entry went to zero and left the ledger in the same slice.
  // `features/skills/components/page.tsx` used to carry 1: its hand-rolled
  // `SkillModal`, wrapping the author form in four disclosures. V2-3e-3 deleted
  // it and moved the form to `components/v2/fleet/skills-dialogs.tsx` — one
  // Radix implementation the legacy page and the V2 row both open — so the entry
  // went to zero and left the ledger in the same slice.
  // `features/world/components/page.tsx` used to carry 1: its hand-rolled
  // `WorldModal`, drawn three times (add, relate, edit). V2-3f-2 deleted it and
  // moved the three forms to `components/v2/knowledge/world-dialogs.tsx` — one
  // Radix implementation the legacy page and the V2 row both open — so the entry
  // went to zero and left the ledger in the same slice.
};

/** The V2 primitive layer — the replacement, so it is exempt. */
const V2_LAYER = "components/ui/v2/";

/** Files that may hand-roll a dialog: the shared primitives. */
const EXEMPT = "components/ui/";

/**
 * The V2 layers — the primitive layer and the surface layer.
 *
 * `components/ui/v2/` is the Radix skins; `components/v2/` is what sits on top
 * of them (the shell, the navigation, the command palette, the Talk
 * surfaces). Both are walked RECURSIVELY: a gate that reads one directory
 * level stops seeing the files added after it was written, and a gate that
 * guards nothing reads as a guarantee.
 */
const V2_LAYERS = ["components/ui/v2/", "components/v2/"];

/**
 * The legacy primitive imports the V2 layers may still make.
 *
 * `feedback` is the toast/confirm PROVIDER — application state that every
 * surface needs, not a primitive component. Everything else under
 * `components/ui/` is a primitive: a V2 component that imports one is
 * borrowing the old vocabulary, which is the thing this gate exists to stop.
 *
 * The list is a ledger with two teeth: an import that is NOT on it fails,
 * and an entry that is no longer imported fails too.
 */
const LEGACY_PRIMITIVE_ALLOWANCE: Record<string, number> = {
  // components/ui/feedback.tsx — the toast + confirm provider.
  "components/ui/feedback": 1,
};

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
 *
 * STRING LITERALS ARE MATCHED FIRST, IN THE SAME PASS. Without that, a `/*`
 * that sits inside a string — a URL glob, a route family written with a
 * trailing star — opened a block comment that ran to the next block-comment
 * terminator and blanked the code in between. One V2 surface carried exactly
 * that in its header comment, and every `count()`-based rule below was blind
 * to the region it erased, the whole import block among them: the mutation
 * harness added a hand-rolled `role="listbox"` inside it and the
 * interactive-role gate did not see it. (The header has since named the real
 * routes instead — `tools/openapi` holds that no frontend file may write down
 * a path the console does not answer, and a glob is not one — so the region is
 * gone from that file; thirteen files carried one, and they still do.)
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
    // The current debt is 5 native selects. This assertion records the
    // MEASURED number so it cannot silently grow; each V2-3 slice that
    // migrates a form lowers it, and the number here is lowered with it.
    // V2-3e-2b took it from 7 to 6: the execution-profiles page's three choice
    // controls were one `BackendSelect` component holding one `<select>`, and
    // they are now the shared dialog's Radix Selects.
    // V2-3e-7e took it from 6 to 5: `agentdetail/MindTab.tsx` held the last
    // native select in the AgentDetail surface — the execution-isolation
    // control — and the V2 Mind panel draws it with the shared Radix Select.
    // The number is measured with `codeOnly`, so the sentence above does not
    // count itself.
    expect(total, offenders.join("\n")).toBeLessThanOrEqual(5);
  });
});

describe("the V2 layers", () => {
  /** Every file under the V2 layers, at any depth. */
  function walkV2(): string[] {
    const out: string[] = [];
    for (const layer of V2_LAYERS) {
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir)) {
          const p = join(dir, entry);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.tsx?$/.test(p) && !p.includes(".test.")) out.push(p);
        }
      };
      walk(join(SRC, layer));
    }
    return out;
  }

  /** The import specifiers of one file, in source order. */
  function importsOf(src: string): string[] {
    const out: string[] = [];
    const re = /(?:\bfrom\s*|\bimport\s*|\bimport\(\s*|\brequire\(\s*)["']([^"']+)["']/g;
    for (const m of src.matchAll(re)) out.push(m[1]);
    return out;
  }

  it("borrows no primitive from the legacy layer", () => {
    // The strangler moves surfaces one at a time, and a V2 surface that
    // imports the legacy primitive layer is a surface that was NOT moved — it
    // only LOOKS moved. This is the tooth that makes the move real.
    const problems: string[] = [];
    for (const path of walkV2()) {
      const r = rel(path);
      for (const spec of importsOf(readFileSync(path, "utf8"))) {
        if (!spec.startsWith("@/components/ui/")) continue;
        const target = spec.slice("@/".length);
        if (target.startsWith("components/ui/v2/")) continue; // the V2 primitives
        const allowed = LEGACY_PRIMITIVE_ALLOWANCE[target];
        if (allowed === undefined) {
          problems.push(`${r}: imports the legacy primitive ${spec} — use components/ui/v2/`);
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("does not leave a stale entry on the legacy-primitive allowance", () => {
    // The other tooth: an allowance that no longer applies is a lie about the
    // code. When the last V2 file stops importing the toast provider, the
    // entry goes — in this slice.
    const imported = new Set<string>();
    for (const path of walkV2()) {
      for (const spec of importsOf(readFileSync(path, "utf8"))) {
        if (spec.startsWith("@/components/ui/")) imported.add(spec.slice("@/".length));
      }
    }
    const stale = Object.keys(LEGACY_PRIMITIVE_ALLOWANCE).filter((t) => !imported.has(t));
    expect(stale, stale.join("\n")).toEqual([]);
  });

  it("does not hand-roll an interactive role in the migrated surfaces", () => {
    // The migrated surfaces are written on the V2 primitives: their threads,
    // composers, pickers, filters and payloads are real controls, not styled
    // divs. A hand-rolled `role="listbox"` or `role="switch"` in them is
    // exactly the debt the migration is paying — a listbox that owns its own
    // focus management.
    //
    // The rule is per MIGRATED SURFACE, and it grows as surfaces migrate:
    // the Talk surfaces (V2-3a), the Observe surfaces (V2-3b), the
    // Automate surfaces (V2-3c) and the Govern surfaces (V2-3d) are all
    // written on the V2 primitives, so all of them are held to it.
    //
    // The command palette is not in scope: it is where the combobox pattern
    // was BORN, and the primitive in `components/ui/v2/combobox.tsx` was
    // extracted from it. It keeps its markup until it is refactored onto the
    // primitive it became.
    //
    // `components/v2/model-picker` joined in V2-3d-4: it is not a surface of its
    // own, but it is the picker every migrated surface that chooses a model
    // renders, so it is held to the same rule as the surfaces that use it.
    // `components/v2/fleet/` joined in V2-3e-1, with the Sandbox row.
    //
    // `button` joined the list in V2-3e-7d. The legacy Overview panel drew its
    // escalation and repair strips as a `<button>` with a `role="button"`
    // `<span>` INSIDE it — two controls, one inside the other, and the inner one
    // unreachable once the outer took the activation. That panel moved up in
    // 7d and its strips are containers with sibling buttons, so the debt is paid
    // across the whole layer: the migrated surfaces hand-roll no button role.
    // `components/v2/knowledge/` joined in V2-3f-1, with the three Thinking
    // Partners; V2-3f-2 added the World row and its shared dialogs under the
    // same directory, so the rule already covers them.
    // `components/v2/connect/` joined in V2-3g-1, with the Models & Keys row
    // and its shared add-key dialog; V2-3g-2 added the Routing row (`chains`)
    // and its shared rename/delete dialogs under the same directory, so the
    // rule already covers them.
    const MIGRATED = [
      "components/v2/talk/",
      "components/v2/observe/",
      "components/v2/automate/",
      "components/v2/govern/",
      "components/v2/fleet/",
      "components/v2/knowledge/",
      "components/v2/connect/",
      "components/v2/admin/",
      "components/v2/model-picker",
    ];
    const offenders: string[] = [];
    for (const path of walkV2()) {
      const r = rel(path);
      if (!MIGRATED.some((dir) => r.startsWith(dir))) continue;
      const n = count(readFileSync(path, "utf8"), /role="(menu|listbox|switch|combobox|button)"/g);
      if (n > 0) offenders.push(`${r}: ${n} hand-rolled interactive role(s)`);
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("does not put a modal panel under its own overlay", () => {
    // A real defect, found by the browser e2e and not by jsdom: the V2
    // dialog's PANEL carried no z-index, while its OVERLAY is
    // `fixed inset-0 z-50`. The overlay therefore painted ON TOP of the
    // panel and swallowed every click inside it — the panel was a picture
    // you could look at and not touch.
    //
    // jsdom cannot see this (it has no layout and no hit testing), so the
    // rule is kept here, on the source: the panel must sit on the overlay's
    // layer or above it.
    const src = readFileSync(join(SRC, "components/ui/v2/dialog.tsx"), "utf8");

    /** The z-index a component's own className carries, or null when it carries none. */
    function zIndexOf(marker: string): number | null {
      const at = src.indexOf(marker);
      if (at < 0) return null;
      const rest = src.slice(at);
      // Only the component's OWN block counts — the next declaration ends it.
      const next = rest.indexOf("\nconst ");
      const block = next > 0 ? rest.slice(0, next) : rest;
      // And only the class STRINGS count: a comment that mentions `z-50` is
      // prose about the rule, not the rule.
      const classes = [...block.matchAll(/(["'])([^"']*)\1/g)].map((m) => m[2]).join(" ");
      const m = /\bz-(\d+)\b/.exec(classes);
      return m ? Number(m[1]) : null;
    }

    const overlay = zIndexOf("const DialogOverlay");
    const panel = zIndexOf("const DialogContent");
    expect(overlay, "the dialog overlay must declare a z-index").not.toBeNull();
    expect(panel, "the dialog panel must declare a z-index").not.toBeNull();
    expect(
      panel!,
      `the dialog panel (z-${panel}) must not sit under its own overlay (z-${overlay})`,
    ).toBeGreaterThanOrEqual(overlay!);
  });
});

describe("one implementation, two shells", () => {
  it("has exactly one approvals bell, and both shells render it", () => {
    // The bell is a widget BOTH shells render, so it is written ONCE (V2-3d-1).
    // A second bell would be a second implementation of the decision rules —
    // and the hand-positioned panel it replaced would come back with it.
    const bell = "components/v2/govern/approvals-bell";

    const implementations = FILES.filter((p) => /approvals-bell\.tsx$/.test(p)).map(rel);
    expect(implementations, `the bell must exist exactly once, at ${bell}.tsx`).toEqual([
      `${bell}.tsx`,
    ]);

    const importers = FILES.filter((p) =>
      new RegExp(`from "@/${bell}"`).test(readFileSync(p, "utf8")),
    )
      .map(rel)
      .sort();
    expect(importers, "the legacy header and the V2 shell must render the SAME bell").toEqual([
      "components/AppNav.tsx",
      "components/v2/shell.tsx",
    ]);
  });

  it("has exactly one trigger chip, and every surface that draws one renders that one", () => {
    // The chip answers "what makes this run" on the fleet card, on the agent's
    // Wiring tab and — since V2-3e-7d — on the V2 Overview panel. It was one
    // component inside `features/agents/components/Fleet.tsx`, which R2 forbids
    // a `components/` surface from importing, so it moved WHOLE in 7d: the chip
    // and the map of seven icons it switches on. Three surfaces, one
    // implementation — a second one would be a second answer to what a `cadence`
    // looks like.
    const chip = "components/ui/v2/trigger-chip";

    const implementations = FILES.filter((p) => /trigger-chip\.tsx$/.test(p)).map(rel);
    expect(implementations, `the chip must exist exactly once, at ${chip}.tsx`).toEqual([
      `${chip}.tsx`,
    ]);

    const importers = FILES.filter((p) =>
      new RegExp(`from "@/${chip}"`).test(readFileSync(p, "utf8")),
    )
      .map(rel)
      .sort();
    expect(importers, "the card, the Wiring panel and the Overview panel draw the SAME chip").toEqual([
      "components/v2/fleet/agent-overview-panel.tsx",
      "components/v2/fleet/agent-wiring-panel.tsx",
      "features/agents/components/Fleet.tsx",
    ]);
  });
});
