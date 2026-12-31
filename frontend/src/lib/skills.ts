// The rules and the types of the Skills surface, in ONE home.
//
// WHY THIS EXISTS
//
// The legacy page (`features/skills/components/page.tsx`) owned every rule it
// drew: the lifecycle census, every tone, the filter, the scanner, the line
// diff, the lineage read, the confirm sentences, the import payload and the
// window sizes — in one 992-line component, exactly the shape the V2 layer
// cannot migrate (`src/boundaries.test.ts`, R2: `components/` and `lib/` may not
// import a feature). A V2 Skills row could not have reused a single one of them.
//
// So they live here, and BOTH shells read them: the V2 row
// (`components/v2/fleet/skills.tsx`) and the legacy page.
//
// WHAT THIS FILE IS NOT
//
// It is not a transport. The reads, the writes and the busy state are in
// `components/v2/fleet/use-skills.ts`, which both shells use; this file is the
// pure part — what a skill IS, what its status means, what the scanner found,
// and which words a confirmation uses.
import { fmtAgo } from "@/app/utils";
import type { NativeWritePath, WritePath } from "@/app/api";
import type { SkillImportRequest, SkillListResponseSkillsItem } from "@/app/api/types.generated";
import type { Tone } from "@/lib/tone";

/**
 * A skill, as the browser reads it.
 *
 * Every field the daemon declares required is optional here: the browser may be
 * handed a row from a cache, from a stream frame or from an older daemon, and a
 * panel that refuses to render because a field did not arrive is a panel that
 * shows nothing. The narrowing is deliberate and the shapes come from the
 * daemon's own row, so a renamed field is a compile error and not a blank card.
 */
export type Skill = {
  id?: SkillListResponseSkillsItem["id"];
  name?: SkillListResponseSkillsItem["name"];
  description?: SkillListResponseSkillsItem["description"];
  body?: SkillListResponseSkillsItem["body"];
  status?: SkillListResponseSkillsItem["status"];
  version?: SkillListResponseSkillsItem["version"];
  lineage?: SkillListResponseSkillsItem["lineage"];
  resources?: SkillListResponseSkillsItem["resources"];
  source_event?: SkillListResponseSkillsItem["source_event"];
  agent?: SkillListResponseSkillsItem["agent"];
  triggers?: SkillListResponseSkillsItem["triggers"];
  tools_required?: SkillListResponseSkillsItem["tools_required"];
  created_ms?: SkillListResponseSkillsItem["created_ms"];
  metrics?: SkillListResponseSkillsItem["metrics"];
};

/** One thing the Forge Workshop scanner found in a skill's body. */
export interface SkillScanFinding {
  severity: "high" | "medium" | "low";
  code: string;
  message: string;
  evidence?: string;
}

/** What the scanner found in one skill, and the worst of it. */
export interface SkillScanReport {
  findings: SkillScanFinding[];
  count: number;
  maxSeverity: "high" | "medium" | "low" | "none";
}

/** One line of a body diff. */
export interface SkillDiffLine {
  sign: " " | "+" | "-";
  text: string;
}

/** A skill's body against the version it was revised from. */
export interface SkillDiffReport {
  parentID: string;
  parentName?: string;
  added: number;
  removed: number;
  lines: SkillDiffLine[];
}

/**
 * The form's own draft of a skill.
 *
 * This is the BROWSER's shape and the daemon never sends it: the three lists are
 * comma-separated text the operator types, not arrays. It is on the payload
 * ledger as the browser's own (`@own` in `payloadtypes.ratchet.test.ts`) rather
 * than pinned to a daemon row, because there is no row to pin it to.
 */
export type SkillDraft = {
  name: string;
  description: string;
  body: string;
  triggers: string;
  tools: string;
  agent: string;
};

/** What one confirmation asks, in the words the shared feedback layer takes. */
export interface SkillConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}

// ── the lifecycle ──────────────────────────────────────────────────────────

/**
 * The order skills flow through, and the only statuses this console knows.
 *
 * `archived` is off to the side: a rejected proposal is kept in history, so it
 * is a state a skill can be in, but nothing promotes INTO it.
 */
export const SKILL_STATUS_ORDER = ["active", "shadow", "draft", "quarantined", "archived"] as const;

export type SkillStatus = (typeof SKILL_STATUS_ORDER)[number];

/** How a status reads at a glance. An unknown status is muted, never good. */
export function skillStatusTone(status?: string): Tone {
  switch (status) {
    case "active":
      return "good";
    case "shadow":
      return "accent";
    case "quarantined":
      return "bad";
    case "draft":
    case "archived":
    default:
      return "muted";
  }
}

/**
 * The library's lifecycle census — every status, counted.
 *
 * THE DEFECT THIS FIXES. The legacy census counted into `counts[s.status ||
 * "draft"]` and then drew only the statuses in `SKILL_STATUS_ORDER`. Two things
 * went wrong and neither was visible:
 *
 *   - a skill with NO status was counted as a **draft**. It is not a draft; the
 *     daemon simply did not say, and a census that invents a status is a census
 *     that lies about the library;
 *   - a status this console does not know was counted and then **dropped**, so
 *     the stacked bar's segments did not add up to the total and the chip row
 *     said nothing about the skills it was hiding.
 *
 * So an unknown status — and a missing one — go to `unknown`, and the caller is
 * expected to SAY so. `unknownTotal` is the number the surface must not swallow.
 */
export function skillStatusCensus(skills: Skill[]): {
  total: number;
  counts: Record<SkillStatus, number>;
  unknown: Record<string, number>;
  unknownTotal: number;
} {
  const counts = {
    active: 0,
    shadow: 0,
    draft: 0,
    quarantined: 0,
    archived: 0,
  } as Record<SkillStatus, number>;
  const unknown: Record<string, number> = Object.create(null);
  for (const skill of skills) {
    const status = skill.status;
    if (status && (SKILL_STATUS_ORDER as readonly string[]).includes(status)) {
      counts[status as SkillStatus] += 1;
    } else {
      const key = status || "(none)";
      unknown[key] = (unknown[key] || 0) + 1;
    }
  }
  const unknownTotal = Object.values(unknown).reduce((sum, n) => sum + n, 0);
  return { total: skills.length, counts, unknown, unknownTotal };
}

/** The sentence that names the statuses this console does not know. */
export function skillUnknownStatusSentence(unknown: Record<string, number>): string | null {
  const entries = Object.entries(unknown);
  if (!entries.length) return null;
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  const names = entries.map(([status, n]) => `${n} ${status}`).join(", ");
  // The verb is inflected with the count: a census that says "1 skill carry a
  // status" is a sentence nobody would write, and the operator reads this one
  // when something in the library is not what this console expected.
  const verb = total === 1 ? "carries" : "carry";
  return `${total} skill${total === 1 ? "" : "s"} ${verb} a status this console does not know: ${names}.`;
}

// ── the filter ─────────────────────────────────────────────────────────────

/**
 * A skill matches a lowercased query over its name, description, status,
 * owning agent, triggers and required tools — so a growing library stays
 * findable by what a skill does, when it fires, what it needs, its lifecycle
 * state, or whose private skill it is.
 */
export function skillMatches(skill: Skill, query: string): boolean {
  if (!query) return true;
  const hay = [
    skill.name,
    skill.description,
    skill.status,
    skill.agent,
    ...(skill.triggers || []),
    ...(skill.tools_required || []),
  ]
    .filter((x): x is string => typeof x === "string")
    .join(" ")
    .toLowerCase();
  return hay.includes(query);
}

/**
 * Whether a library of this size is worth a filter box.
 *
 * One rule, both shells: a filter over three rows is noise, and a filter that
 * appears at a different threshold on the two surfaces is two rules.
 */
export function skillFilterOffered(count: number): boolean {
  return count > 4;
}

// ── the Forge Workshop ─────────────────────────────────────────────────────

/** A proposal is a skill that has not proved itself yet. */
function isWorkshopProposal(skill: Skill): boolean {
  return skill.status === "draft" || skill.status === "shadow";
}

/** The proposals waiting for a gate, in the order the daemon sent them. */
export function skillProposals(skills: Skill[]): Skill[] {
  return skills.filter((s) => s.id && isWorkshopProposal(s));
}

/** How many proposals the workshop panel draws before it says what it hid. */
export const SKILL_PROPOSAL_WINDOW = 5;

/**
 * The proposals to draw, and how many are behind them.
 *
 * THE DEFECT THIS FIXES. The legacy panel drew `proposals.slice(0, 5)` beside
 * a status that said `${proposals.length} pending`. A workshop holding nine
 * proposals said "9 pending" and drew five, and the operator had no way to
 * learn that four were waiting — the panel that exists to surface work was
 * hiding it.
 */
export function skillProposalWindow(proposals: Skill[]): { shown: Skill[]; hidden: number } {
  return {
    shown: proposals.slice(0, SKILL_PROPOSAL_WINDOW),
    hidden: Math.max(0, proposals.length - SKILL_PROPOSAL_WINDOW),
  };
}

// ── the scanner ────────────────────────────────────────────────────────────

/** The worst severity a report can carry, ranked. */
function severityRank(severity: SkillScanReport["maxSeverity"]): number {
  if (severity === "high") return 3;
  if (severity === "medium") return 2;
  if (severity === "low") return 1;
  return 0;
}

/**
 * Whether a body installs a dependency without an obvious pin.
 *
 * The line the marker sits on is read, not the whole body: `pip install
 * requests==2.31.0` is pinned and `pip install requests` is not, and a rule that
 * cannot tell them apart flags every install.
 */
function hasUnpinnedInstall(lower: string): boolean {
  for (const marker of ["pip install ", "npm install ", "pnpm add ", "yarn add "]) {
    const idx = lower.indexOf(marker);
    if (idx < 0) continue;
    const line = lower.slice(idx).split("\n")[0];
    if (line.includes("==") || line.includes("@") || line.includes("-r ") || line.includes("package-lock")) continue;
    return true;
  }
  return false;
}

/**
 * What the Forge Workshop scanner found in a skill's body.
 *
 * It is a HEURISTIC over text, and it says so in its own words: every finding
 * carries a `code` and a `message`, and the caller decides what to do with them.
 * A skill that trips it is not a malicious skill; it is a skill whose body
 * mentions something that is worth a human read before it goes active.
 */
export function scanSkill(skill: Pick<Skill, "body" | "tools_required">): SkillScanReport {
  const body = skill.body || "";
  const lower = body.toLowerCase();
  const findings: SkillScanFinding[] = [];
  // One finding per RULE, and every rule has a code of its own — so the report
  // carries one finding per code by construction. A second rule that reused a
  // code would break that, and `reports one finding per code` is the test that
  // would say so.
  const add = (severity: SkillScanFinding["severity"], code: string, message: string, evidence?: string) => {
    findings.push({ severity, code, message, evidence });
  };

  if (["ignore previous", "ignore all previous", "system prompt", "developer message", "jailbreak", "prompt injection"].some((p) => lower.includes(p))) {
    add("high", "prompt-injection", "override language", "instruction override");
  }
  if ((skill.tools_required || []).some((t) => ["shell", "code_exec", "codeexec"].includes(t.toLowerCase()) || t.toLowerCase().includes("browser"))) {
    add("medium", "effectful-tool", "effectful tool required", (skill.tools_required || []).join(", "));
  }
  if (["rm -rf", "sudo ", "chmod 777", "powershell -enc", "invoke-webrequest", "curl ", "wget ", "ssh "].some((p) => lower.includes(p))) {
    add("medium", "shell-network-effect", "shell/network operation", "command text");
  }
  if ([".env", "api_key", "apikey", "secret", "token", "password", "credential"].some((p) => lower.includes(p))) {
    add("high", "secret-handling", "secret or credential reference", "sensitive text");
  }
  if (["exfiltrate", "pastebin", "webhook", "upload ", "send to http"].some((p) => lower.includes(p))) {
    add("high", "exfiltration-hint", "external sink wording", "data transfer");
  }
  if (lower.includes("curl") && lower.includes("| sh")) {
    add("high", "curl-pipe-shell", "remote code execution pattern", "curl ... | sh");
  }
  if (hasUnpinnedInstall(lower)) {
    add("medium", "unpinned-install", "dependency install without obvious pin", "install");
  }
  const url = body.match(/https?:\/\/[^\s)'"]+/)?.[0];
  if (url) {
    add(url.toLowerCase().startsWith("http://") ? "high" : "medium", "external-url", "external URL", url);
  }
  if (["../", "~/.ssh", "$home", "%userprofile%", "c:\\", "/etc/", "/var/", "/usr/bin"].some((p) => lower.includes(p))) {
    add("medium", "cross-workspace-path", "path may escape workspace", "path text");
  }

  const maxSeverity = findings.reduce<SkillScanReport["maxSeverity"]>(
    (max, f) => (severityRank(f.severity) > severityRank(max) ? f.severity : max),
    "none",
  );
  return { findings, count: findings.length, maxSeverity };
}

/** How a scan's worst severity reads. */
export function skillScanTone(maxSeverity: SkillScanReport["maxSeverity"]): Tone {
  switch (maxSeverity) {
    case "high":
      return "bad";
    case "medium":
      return "warn";
    case "low":
      return "accent";
    default:
      return "muted";
  }
}

/** The words a scan's worst severity is called. */
export function skillScanLabel(maxSeverity: SkillScanReport["maxSeverity"]): string {
  return maxSeverity === "none" ? "clean" : `${maxSeverity} risk`;
}

/** How many finding codes a summary draws before it says what it hid. */
export const SKILL_SCAN_FINDING_WINDOW = 4;

/**
 * The findings to draw, and how many are behind them.
 *
 * The same lesson as the workshop panel: the legacy summary drew the first four
 * codes and said `${count} scanner findings`, so a skill with nine findings
 * looked like a skill with four.
 */
export function skillScanFindingWindow(report: SkillScanReport): {
  shown: SkillScanFinding[];
  hidden: number;
} {
  return {
    shown: report.findings.slice(0, SKILL_SCAN_FINDING_WINDOW),
    hidden: Math.max(0, report.findings.length - SKILL_SCAN_FINDING_WINDOW),
  };
}

// ── lineage and diffs ──────────────────────────────────────────────────────

/** A body as lines, whatever line ending it arrived with. */
function splitSkillLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

/**
 * A line diff by longest common subsequence.
 *
 * The matrix is (n+1)×(m+1), so a long body costs real memory — which is why
 * the surfaces that draw it MEMOIZE: the legacy page called this once per
 * visible card on every render, so a filter keystroke re-diffed the whole
 * library.
 */
function lineDiff(a: string[], b: string[]): SkillDiffLine[] {
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: SkillDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ sign: " ", text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ sign: "-", text: a[i] });
      i++;
    } else {
      out.push({ sign: "+", text: b[j] });
      j++;
    }
  }
  for (; i < n; i++) out.push({ sign: "-", text: a[i] });
  for (; j < m; j++) out.push({ sign: "+", text: b[j] });
  return out;
}

/** How many diff lines a preview draws, and how many lines of context lead it. */
export const SKILL_DIFF_WINDOW = 80;
const SKILL_DIFF_CONTEXT = 8;

/**
 * The diff lines a preview draws, and how many it left out.
 *
 * The window is centred on the FIRST change rather than on the top of the file:
 * a preview that shows the first eighty lines of a body whose only change is on
 * line 400 is a preview that shows nothing.
 */
export function skillDiffWindow(lines: SkillDiffLine[]): { shown: SkillDiffLine[]; hidden: number } {
  const changed = lines.findIndex((l) => l.sign !== " ");
  if (changed < 0 || lines.length <= SKILL_DIFF_WINDOW) return { shown: lines, hidden: 0 };
  const start = Math.max(0, changed - SKILL_DIFF_CONTEXT);
  const shown = lines.slice(start, start + SKILL_DIFF_WINDOW);
  return { shown, hidden: lines.length - shown.length };
}

/**
 * A skill's body against the version it was revised from.
 *
 * The parent is the LAST entry of the lineage, and a parent that is not in the
 * current list is not an error: the diff comes back with no lines and the caller
 * says the parent is not available, which is the truth.
 */
export function diffSkillAgainstParent(skill: Skill, all: Skill[]): SkillDiffReport | null {
  const parentID = skill.lineage?.[skill.lineage.length - 1];
  if (!parentID || !skill.body) return null;
  const parent = all.find((x) => x.id === parentID);
  if (!parent?.body) return { parentID, parentName: parent?.name, added: 0, removed: 0, lines: [] };
  const lines = lineDiff(splitSkillLines(parent.body), splitSkillLines(skill.body));
  const added = lines.filter((l) => l.sign === "+").length;
  const removed = lines.filter((l) => l.sign === "-").length;
  return { parentID, parentName: parent.name, added, removed, lines };
}

/** A content hash, short enough to read in a row and long enough to tell apart. */
export function shortRef(id?: string, n = 10): string {
  if (!id) return "";
  return id.length > n ? id.slice(0, n) : id;
}

// ── what a row says about a skill's use ────────────────────────────────────

/** How many triggers a row names before it says what it hid. */
export const SKILL_TRIGGER_WINDOW = 3;

/** The triggers a row draws, and how many are behind them. */
export function skillTriggerWindow(triggers?: string[]): { shown: string[]; hidden: number } {
  const all = triggers || [];
  return {
    shown: all.slice(0, SKILL_TRIGGER_WINDOW),
    hidden: Math.max(0, all.length - SKILL_TRIGGER_WINDOW),
  };
}

/**
 * What a skill's metrics say, in one line — or nothing at all.
 *
 * A skill that has never been used and is not active says nothing: "idle" is a
 * fact about an active skill nobody has reached for, not a fact about a draft.
 */
export function skillUsageSentence(metrics: Skill["metrics"], status?: string): string | null {
  const m: Partial<NonNullable<Skill["metrics"]>> = metrics || {};
  const parts: string[] = [];
  if ((m.shadow_evals || 0) > 0) parts.push(`shadow ${m.shadow_wins || 0}/${m.shadow_evals}`);
  if ((m.uses || 0) > 0) {
    let used = `used ${m.uses}×`;
    if (m.successes != null) used += ` · ${m.successes} ok`;
    if (m.last_used_ms) used += ` · last ${fmtAgo(m.last_used_ms)}`;
    parts.push(used);
  } else if (status === "active") {
    parts.push("idle · never used");
  }
  return parts.length ? parts.join(" · ") : null;
}

/** How an idle skill's use reads in the hygiene panel. */
export function skillIdleUses(metrics: Skill["metrics"]): string {
  const uses = metrics?.uses ?? 0;
  return uses === 0 ? "never used" : uses === 1 ? "1 use" : `${uses} uses`;
}

// ── the actions ────────────────────────────────────────────────────────────

/** What an operator can do to a skill from this console. */
export type SkillAction = "promote" | "reject" | "quarantine" | "revert" | "share" | "retire";

/**
 * The one table of what each action writes and what it says it did.
 *
 * Both shells read it, so a path fixed in one is a path fixed in both, and the
 * success toast cannot drift from the action it reports.
 */
export const SKILL_ACTIONS: Record<
  SkillAction,
  { path: WritePath | NativeWritePath; success: string; params?: Record<string, string> }
> = {
  promote: { path: "/api/skill/promote", success: "Skill approved" },
  reject: {
    path: "/api/skill/archive",
    success: "Skill rejected",
    params: { reason: "workshop reject" },
  },
  quarantine: { path: "/api/skill/quarantine", success: "Skill quarantined" },
  revert: { path: "/api/skill/revert", success: "Skill reverted" },
  share: { path: "/api/skill/share", success: "Skill shared with every agent" },
  retire: { path: "/api/skill/quarantine", success: "Skill retired" },
};

/**
 * What an action asks before it runs — or `null` when it asks nothing.
 *
 * `promote` is the one action that needs no confirmation: it advances a gate
 * the daemon owns, and a dialog in front of it would be a dialog about work the
 * operator already decided to do. Every other action takes something away or
 * moves a skill into a pool every agent retrieves, so it says what happens.
 */
export function skillActionConfirm(action: SkillAction, skill: Skill): SkillConfirm | null {
  const name = skill.name ? `"${skill.name}"` : "This skill";
  switch (action) {
    case "promote":
      return null;
    case "reject":
      return {
        title: `Reject ${name}?`,
        message: "It will be archived and kept in history.",
        confirmLabel: "Reject",
        danger: true,
      };
    case "quarantine":
      return {
        title: `Quarantine ${name}?`,
        message: `${name} will stop being used until you reinstate it.`,
        confirmLabel: "Quarantine",
        danger: true,
      };
    case "revert":
      return {
        title: `Revert ${name}?`,
        message: "The most recent change to this skill will be rolled back.",
        confirmLabel: "Revert",
        danger: true,
      };
    case "share":
      return {
        title: "Share this skill with every agent?",
        message: skill.agent
          ? `${name} is private to "${skill.agent}". Sharing lets every agent use it.`
          : `${name} can then be used by every agent.`,
        confirmLabel: "Share",
      };
    case "retire":
      return {
        title: `Retire ${name}?`,
        message: "No agent will use it any more. You can approve it again later.",
        confirmLabel: "Retire",
        danger: true,
      };
  }
}

// ── the author form ────────────────────────────────────────────────────────

/** An empty draft — what "Author skill" opens. */
export function skillEmptyDraft(): SkillDraft {
  return { name: "", description: "", body: "", triggers: "", tools: "", agent: "" };
}

/** A draft prefilled from a skill — what "Revise" opens. */
export function skillDraftFrom(skill: Skill): SkillDraft {
  return {
    name: skill.name || "",
    description: skill.description || "",
    body: skill.body || "",
    triggers: (skill.triggers || []).join(", "),
    tools: (skill.tools_required || []).join(", "),
    agent: skill.agent || "",
  };
}

/** A comma list, split, trimmed, and emptied of the commas an operator typed twice. */
function splitList(text: string): string[] {
  return text
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Whether a draft may be submitted: a name and a body are the whole contract. */
export function skillImportValid(draft: SkillDraft): boolean {
  return draft.name.trim() !== "" && draft.body.trim() !== "";
}

/**
 * What the author form posts.
 *
 * An empty optional field is OMITTED rather than sent as an empty string: the
 * daemon treats a present `triggers: []` and an absent `triggers` differently,
 * and a form that always sends every key turns "I left it blank" into "I asked
 * for nothing".
 */
export function skillImportPayload(draft: SkillDraft): SkillImportRequest {
  const args: SkillImportRequest = { name: draft.name.trim(), body: draft.body.trim() };
  if (draft.description.trim()) args.description = draft.description.trim();
  const triggers = splitList(draft.triggers);
  if (triggers.length) args.triggers = triggers;
  const tools = splitList(draft.tools);
  if (tools.length) args.tools_required = tools;
  if (draft.agent.trim()) args.agent = draft.agent.trim();
  return args;
}

/** Whether a draft configures matching or ownership, or is a plain shared skill. */
export function skillDraftMatched(draft: SkillDraft): boolean {
  return Boolean(splitList(draft.triggers).length || splitList(draft.tools).length || draft.agent.trim());
}

// ── the render window ──────────────────────────────────────────────────────

/**
 * A stable, COLLISION-FREE key per row.
 *
 * THE DEFECT THIS FIXES. The legacy page kept one `open: string | null` and
 * opened a card by `s.id || String(i)` — so two skills without an id resolved to
 * "0" and "1" by position, and re-opening after a filter change could open the
 * row that had moved into that position. A key derived from the row's own
 * identity, disambiguated when two rows would still collide, cannot do that.
 */
export function skillRowKeys(skills: Skill[]): string[] {
  const reserved = new Set(skills.map((skill, i) => skill.id || `unidentified:${skill.name || i}`));
  const seen = new Map<string, number>();
  return skills.map((skill, i) => {
    const base = skill.id || `unidentified:${skill.name || i}`;
    let n = seen.get(base) || 0;
    while (n && reserved.has(`${base}#${n}`)) n++;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}

/**
 * How many skill rows render at once.
 *
 * `/api/skills` has no cursor, so the whole library arrives in one fetch — the
 * window keeps a big library from ballooning the DOM, and a Load-more footer
 * grows it client-side.
 */
export const SKILL_CARD_WINDOW = 60;
