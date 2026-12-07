// The skills data machine — ONE copy, both shells.
//
// WHY THIS EXISTS
//
// V2-3e-3 shares the rules (`lib/skills.ts`) and shares the author dialog
// (`skills-dialogs.tsx`) between the V2 row and the legacy page. The reading, the
// writes and the busy state are shared for the same reason the previous slice
// shared its own: the legacy page's copy carried two defects that a second copy
// would have carried twice.
//
// THE TWO DEFECTS
//
// **A failed hygiene read rendered "no idle skills".** `reload()` did
// `getJSON("/api/skills/hygiene").catch(() => ({ idle: [] }))`, so a daemon that
// could not answer the hygiene question drew an empty idle panel — the one thing
// a panel about stale skills is not allowed to do. The read now reports its own
// failure, and the panel says so with its own retry.
//
// **Only one action could look busy.** `busy` was a single skill id, so
// starting a second action cleared the first's spinner and the first's finish
// cleared the second's: a skill that was still quarantining could look idle, and
// one that had finished could keep spinning. The busy set is keyed by id, so two
// actions on two skills are two independent spinners.
//
// WHY THIS HOOK OWNS THE CONFIRMATION
//
// The confirmation is part of the ACTION's rule (`skillActionConfirm`), not of
// the surface that draws the button. A hook that only wrote would leave each
// shell to decide when to ask, and the two would drift the first time either was
// fixed. `components/ui/feedback` is the one legacy primitive the V2 layer may
// borrow, and this is what it is borrowed for.
import * as React from "react";
import { getJSON, postAction } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import {
  SKILL_ACTIONS,
  diffSkillAgainstParent,
  scanSkill,
  skillActionConfirm,
  type Skill,
  type SkillAction,
  type SkillDiffReport,
  type SkillScanReport,
} from "@/lib/skills";

export function useSkills() {
  const ui = useUI();
  const [skills, setSkills] = React.useState<Skill[] | null>(null);
  const [idle, setIdle] = React.useState<Skill[]>([]);
  /** The library read's own failure. */
  const [err, setErr] = React.useState<string | null>(null);
  /** The hygiene read's own failure — an empty idle panel must never mean "failed". */
  const [hygieneErr, setHygieneErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<Record<string, boolean>>({});
  const [authoring, setAuthoring] = React.useState<Skill | "new" | null>(null);

  async function reload() {
    setLoading(true);
    const [list, hygiene] = await Promise.allSettled([
      getJSON("/api/skills"),
      getJSON("/api/skills/hygiene"),
    ]);
    if (list.status === "fulfilled") {
      setSkills(list.value.skills || []);
      setErr(null);
    } else {
      setErr((list.reason as Error).message);
    }
    if (hygiene.status === "fulfilled") {
      setIdle(hygiene.value.idle || []);
      setHygieneErr(null);
    } else {
      // The list may be perfectly readable while the hygiene read is not: the
      // library is drawn, and the idle panel says what it could not answer.
      setIdle([]);
      setHygieneErr((hygiene.reason as Error).message);
    }
    setLoading(false);
  }

  /** Whether this skill's action is in flight — per id, so two actions are two spinners. */
  function isBusy(id?: string): boolean {
    return !!id && !!busy[id];
  }

  async function act(skill: Skill, action: SkillAction) {
    const id = skill.id;
    if (!id) return;
    const spec = SKILL_ACTIONS[action];
    const confirm = skillActionConfirm(action, skill);
    if (confirm && !(await ui.confirm(confirm))) return;
    setBusy((m) => ({ ...m, [id]: true }));
    try {
      await postAction(spec.path, { id, ...(spec.params || {}) });
      ui.toast(spec.success, "success");
      await reload();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy((m) => {
        const next = { ...m };
        delete next[id];
        return next;
      });
    }
  }

  /** The author dialog closed with a skill written. */
  function authored(name: string, status: string) {
    const editing = authoring !== "new";
    setAuthoring(null);
    ui.toast(
      editing ? `Saved new version of "${name}" (${status})` : `Skill "${name}" created (${status})`,
      "success",
    );
    void reload();
  }

  /** The author dialog could not write. */
  function authorFailed(message: string) {
    ui.toast(message, "error");
  }

  React.useEffect(() => {
    void reload();
  }, []);

  return {
    skills,
    idle,
    err,
    hygieneErr,
    loading,
    authoring,
    setAuthoring,
    isBusy,
    act,
    authored,
    authorFailed,
    reload,
  };
}

/**
 * The per-skill work that is worth doing ONCE per library, not once per render.
 *
 * THE DEFECT THIS FIXES. The legacy page called `scanSkill` and
 * `diffSkillAgainstParent` inside the card loop — for every visible card, on
 * every render. The diff is a longest-common-subsequence over an (n+1)×(m+1)
 * matrix, so a single keystroke in the filter box re-diffed the whole library
 * against its parents.
 *
 * The scan and the diff depend only on the library itself, so they are computed
 * when the library changes and read from a map afterwards. Both shells use this
 * hook, so the memo is written once.
 */
export function useSkillLibrary(skills: Skill[] | null): {
  scans: Map<string, SkillScanReport>;
  diffs: Map<string, SkillDiffReport | null>;
} {
  return React.useMemo(() => {
    const list = skills || [];
    const scans = new Map<string, SkillScanReport>();
    const diffs = new Map<string, SkillDiffReport | null>();
    for (const skill of list) {
      const key = skill.id || "";
      scans.set(key, scanSkill(skill));
      diffs.set(key, diffSkillAgainstParent(skill, list));
    }
    return { scans, diffs };
  }, [skills]);
}
