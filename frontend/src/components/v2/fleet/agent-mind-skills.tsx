// The Mind tab's skills list — the bundles this agent authored for itself.
//
// WHY THIS EXISTS
//
// V2-3e-7e moves the AgentDetail Mind tab up into the V2 layer, one list at a
// time. This is the second: what `features/agents/components/agentdetail/
// SkillsTab.tsx` drew. Same rules as the memory list — the 60-row window, the
// share write, the 200-character clip on a description — and the same reason it
// moves as its own file rather than as a fold in the panel.
//
// WHAT DID NOT CHANGE
//
// Every word, the share payload (`/api/skill/share` with `{ id }`) and the
// sentence a successful share reports, the trigger chips, the window and its
// load-more row, and the "Open Skills" hand-off. The panel still owns the busy
// flag, the write and the navigation.
//
// WHAT DID CHANGE
//
// The vocabulary, and one defect it exposed: the legacy row coloured a skill's
// status with the RUN-status rule, which knows nothing about skills — so
// `quarantined` and `active` were the same grey word.
import { useState } from "react";
import { ArrowUpRight, Share2, Sparkles } from "lucide-react";
import type { NativeWritePath, WritePath } from "@/app/api";
import { clip } from "@/app/utils";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { EmptyState, LoadingState } from "@/components/ui/v2/page";
import { MindLoadMore } from "@/components/v2/fleet/agent-mind-loadmore";
import { type SkillLite } from "@/lib/agentdetail";
import { skillStatusTone } from "@/lib/skills";
import type { Tone } from "@/lib/tone";

// SKILL_ROW_WINDOW is how many private-skill rows render at once — the skills
// prop is filtered per-agent upstream (/api/skills has no cursor); the window
// keeps a prolific author from ballooning the DOM, grown via load-more.
const SKILL_ROW_WINDOW = 60;

/**
 * How a skill's status reads in the badge.
 *
 * A skill's status already means one thing in this console — `skillStatusTone`
 * in `lib/skills`, the rule the Skills page counts and colours its own rows
 * with. This map is only the translation into the V2 badge's vocabulary, so the
 * two surfaces cannot colour `quarantined` differently.
 */
const BADGE_TONE: Record<Tone, BadgeTone> = {
  muted: "neutral",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

export function MindSkills({
  skills,
  busy,
  onAction,
  onManage,
}: {
  skills: SkillLite[] | null;
  busy: boolean;
  onAction: (
    path: WritePath | NativeWritePath,
    params: Record<string, string>,
    success: string,
  ) => void;
  onManage: (view: string) => void;
}) {
  const [win, setWin] = useState(SKILL_ROW_WINDOW);
  if (!skills) return <LoadingState label="skills" />;
  if (skills.length === 0)
    return (
      <EmptyState
        icon={Sparkles}
        title="No private skills"
        description="Skills authored privately for this agent appear here. Share one to make it available fleet-wide."
      />
    );
  const shown = Math.min(win, skills.length);
  return (
    <div className="flex flex-col gap-field-gap">
      <ul className="flex flex-col gap-row-gap">
        {skills.slice(0, win).map((s) => (
          <li
            key={s.id}
            className="rounded-control border border-line-subtle bg-surface-raised p-inline"
          >
            <div className="flex flex-wrap items-center gap-field-gap">
              {s.status && <Badge tone={BADGE_TONE[skillStatusTone(s.status)]}>{s.status}</Badge>}
              <span className="text-xs font-medium text-ink-primary">{s.name}</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                className="ml-auto"
                title="Share with the whole fleet"
                onClick={() =>
                  s.id && onAction("/api/skill/share", { id: s.id }, `shared ${s.name}`)
                }
              >
                <Share2 className="size-3.5" aria-hidden /> Share
              </Button>
            </div>
            {s.description && (
              <div className="mt-field-gap text-[11px] text-ink-muted">
                {clip(s.description, 200)}
              </div>
            )}
            {(s.triggers || []).length > 0 && (
              <div className="mt-field-gap flex flex-wrap gap-field-gap">
                {(s.triggers || []).map((t, i) => (
                  <span
                    key={i}
                    className="rounded-control bg-surface-inset px-field-gap py-0.5 font-mono text-xs text-ink-muted"
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {skills.length > SKILL_ROW_WINDOW && (
        <MindLoadMore
          shown={shown}
          total={skills.length}
          page={SKILL_ROW_WINDOW}
          label="skills"
          onLoadMore={() => setWin((w) => w + SKILL_ROW_WINDOW)}
        />
      )}
      <div className="flex flex-wrap gap-row-gap">
        <Button variant="ghost" size="sm" onClick={() => onManage("skills")}>
          Open Skills <ArrowUpRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
