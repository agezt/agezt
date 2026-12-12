// The Fleet rules that used to be written twice are written once.
//
// V2-3e-4 moved six pure modules up into `lib/` and resolved three copy-pairs
// whose behaviour was identical. A resolved pair only STAYS resolved while
// nothing writes the second copy again, so this gate counts the DEFINITIONS of
// each rule across `src/` and holds them to one home:
//
//   agentNeedsRepair    lib/fleet.ts          (was also in roster/filters.ts)
//   agentRemovalPlan    lib/rosterremoval.ts  (was also in agentdetail/lifecycle.tsx)
//   splitCsv            lib/agentshared.ts    (was also in agentdetail/capability.tsx,
//                                              and as `csvList` in roster/form.tsx)
//   profileFields       lib/rosterform.ts     (was in roster/form.tsx, a feature;
//                                              V2-3e-6b moved it up so both
//                                              shells can save through it)
//
// and the two names the deleted copies carried must not come back.
//
// Two teeth, like every ratchet in this repo: a second definition fails, and a
// rule that is no longer defined where the ledger says fails too — a stale
// allowance is a lie about the code.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL("./", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/** Every source file under src/, tests included: the module graph is the graph. */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(entry) && !entry.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

/** rule → the ONE file that may define it. */
const ONE_HOME: Record<string, string> = {
  agentNeedsRepair: "lib/fleet.ts",
  agentRemovalPlan: "lib/rosterremoval.ts",
  splitCsv: "lib/agentshared.ts",
  // V2-3e-6b moved the roster form's wire shape up out of the feature it was
  // written in, so both shells can save through it. It was defined once before
  // and is defined once now; the entry is what keeps a second copy — in a
  // feature, or a second V2 form — from being written again.
  profileFields: "lib/rosterform.ts",
};

/** The names the deleted second copies carried. */
const GONE = ["agentRemovalImpactPlan", "csvList"];

const FILES = walk(SRC);
const SOURCES = FILES.map((path) => ({
  file: path.slice(SRC.length).replace(/\\/g, "/"),
  src: readFileSync(path, "utf8"),
}));

/** The files that define a function of this name, once per definition. */
function definedIn(name: string): string[] {
  const re = new RegExp(`(?:export\\s+)?function\\s+${name}\\s*\\(`, "g");
  const out: string[] = [];
  for (const { file, src } of SOURCES) {
    const hits = src.match(re);
    for (let i = 0; i < (hits ? hits.length : 0); i++) out.push(file);
  }
  return out;
}

describe("the Fleet rules that were written twice", () => {
  it("has files to check", () => {
    expect(FILES.length).toBeGreaterThan(200);
  });

  it("are defined once, in the home the ledger names", () => {
    const violations: string[] = [];
    for (const [name, home] of Object.entries(ONE_HOME)) {
      const where = definedIn(name);
      if (where.length !== 1 || where[0] !== home) {
        violations.push(`${name} is defined in [${where.join(", ")}], not once in ${home}`);
      }
    }
    expect(violations, "a rule that was resolved to one copy is written down twice again").toEqual([]);
  });

  it("do not bring a deleted copy back", () => {
    const violations: string[] = [];
    for (const name of GONE) {
      const where = definedIn(name);
      if (where.length > 0) violations.push(`${name} is defined again in [${where.join(", ")}]`);
    }
    expect(violations, "the second copy of a resolved pair came back").toEqual([]);
  });
});
