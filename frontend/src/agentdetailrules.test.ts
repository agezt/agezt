// The AgentDetail rules that moved up are written once.
//
// V2-3e-7a moved the AgentDetail surface's pure rules out of
// `features/agents/components/agentdetail/` into `lib/`, because R2 forbids
// `components/` and `lib/` from importing a feature and a V2 AgentDetail must
// draw with the same rules the legacy surface draws with. A rule that moved is
// only MOVED while nothing writes the second copy again, so this gate counts the
// DEFINITIONS of each rule across `src/` and holds them to one home:
//
//   lib/agentdetaillifecycle.ts   the twelve lifecycle/repair rules
//   lib/agentdetailcapability.ts  the twenty capability/text rules
//   lib/agentdetailcomms.ts       the nine mailbox rules
//   lib/agentdetailshared.ts      the two payload/count rules
//
// Two teeth, like every ratchet in this repo: a second definition fails, and a
// rule that is no longer defined where the ledger says fails too — a stale
// allowance is a lie about the code. The file the rules moved out of is held to
// being gone, because a file that comes back is a file that can define them
// again.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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
  // V2-3e-7a moved `features/agents/components/agentdetail/lifecycle.tsx` WHOLE.
  agentDetailRemovalCascadePreset: "lib/agentdetaillifecycle.ts",
  agentRemovalRiskLabel: "lib/agentdetaillifecycle.ts",
  agentLifecycleActionResultSummary: "lib/agentdetaillifecycle.ts",
  agentLifecycleInterventionSummary: "lib/agentdetaillifecycle.ts",
  agentLifecycleDecisionLedger: "lib/agentdetaillifecycle.ts",
  agentScheduleBindingTitle: "lib/agentdetaillifecycle.ts",
  agentRemovalPlanFromImpact: "lib/agentdetaillifecycle.ts",
  agentLifecycleDetail: "lib/agentdetaillifecycle.ts",
  agentRetryPolicyDetail: "lib/agentdetaillifecycle.ts",
  agentRepairCommandSummary: "lib/agentdetaillifecycle.ts",
  agentRepairOperationsSummary: "lib/agentdetaillifecycle.ts",
  agentRepairDecisionSummary: "lib/agentdetaillifecycle.ts",
  // The pure half of `agentdetail/capability.tsx`; the card stayed behind.
  workflowToolAccessSummary: "lib/agentdetailcapability.ts",
  summarizeWakeAccess: "lib/agentdetailcapability.ts",
  agentManagedSubagent: "lib/agentdetailcapability.ts",
  effectiveToolPermissions: "lib/agentdetailcapability.ts",
  permissionRowFromSnapshot: "lib/agentdetailcapability.ts",
  configAccessLabel: "lib/agentdetailcapability.ts",
  configAccessDetail: "lib/agentdetailcapability.ts",
  normalizeNoiseToolPolicy: "lib/agentdetailcapability.ts",
  mcToUsdInput: "lib/agentdetailcapability.ts",
  usdToMcInput: "lib/agentdetailcapability.ts",
  toolPolicyOverlap: "lib/agentdetailcapability.ts",
  addCsvItem: "lib/agentdetailcapability.ts",
  removeCsvItem: "lib/agentdetailcapability.ts",
  addCsvItems: "lib/agentdetailcapability.ts",
  removeCsvItems: "lib/agentdetailcapability.ts",
  addListItem: "lib/agentdetailcapability.ts",
  removeListItem: "lib/agentdetailcapability.ts",
  configOverridesText: "lib/agentdetailcapability.ts",
  parseConfigOverridesText: "lib/agentdetailcapability.ts",
  // The nine helpers above `CommsTab`; the tab stayed behind.
  agentMailboxSubjects: "lib/agentdetailcomms.ts",
  mailboxSubjectBinding: "lib/agentdetailcomms.ts",
  mailboxWakeArmIssue: "lib/agentdetailcomms.ts",
  operatorWakeIssue: "lib/agentdetailcomms.ts",
  agentBoardMessages: "lib/agentdetailcomms.ts",
  messageAckedBy: "lib/agentdetailcomms.ts",
  messageAckedByLabel: "lib/agentdetailcomms.ts",
  waitingForAgent: "lib/agentdetailcomms.ts",
  agentInboxPrioritySummary: "lib/agentdetailcomms.ts",
  // The two rules the whole surface writes through.
  editableAgentProfile: "lib/agentdetailshared.ts",
  tabCount: "lib/agentdetailshared.ts",
  // V2-3e-7d moved the task-list rules out of
  // `features/agents/components/agentdetail/tasks.tsx`: the V2 Overview panel
  // prints the same summary line and the same status tones, and R2 forbids
  // `components/` from importing a feature. A tone is a NAME now, not a class
  // string, and each layer maps it to its own vocabulary beside its own markup.
  taskGroupSummary: "lib/agentdetailtasks.ts",
  taskStatusTone: "lib/agentdetailtasks.ts",
};

/** The file the rules moved out of. */
const MOVED_OUT_OF = "features/agents/components/agentdetail/lifecycle.tsx";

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

describe("the AgentDetail rules that moved up", () => {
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
    expect(violations, "a rule that moved up is written down twice again").toEqual([]);
  });

  it("did not leave the file they moved out of behind", () => {
    expect(existsSync(join(SRC, MOVED_OUT_OF)), "the file the rules moved out of came back").toBe(false);
  });
});
