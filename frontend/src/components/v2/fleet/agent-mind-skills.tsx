// The skills only this agent uses. The panel owns the write; this draws.
import { useState } from "react";
import { ArrowUpRight, Share2 } from "lucide-react";
import type { NativeWritePath, WritePath } from "@/app/api";
import { clip } from "@/app/utils";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { EmptyState, LoadingState } from "@/components/ui/v2/page";
import { plain } from "@/components/v2/fleet/words";
import { MindLoadMore } from "@/components/v2/fleet/agent-mind-loadmore";
import { type SkillLite } from "@/lib/agentdetail";
import { skillStatusTone } from "@/lib/skills";
import type { Tone } from "@/lib/tone";

// SKILL_ROW_WINDOW is how many private-skill rows render at once — the skills
// prop is filtered per-agent upstream (/api/skills has no cursor); the window
// keeps a prolific author from ballooning the DOM, grown via load-more.
const SKILL_ROW_WINDOW = 60;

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
        title="No private skills"
        description="What this agent learned to do and keeps for itself shows up here. Share one, and every agent can use it."
      />
    );
  const shown = Math.min(win, skills.length);
  return (
    <div className="flex flex-col gap-inline">
      <Button variant="ghost" size="sm" className="self-end" onClick={() => onManage("skills")}>
        Open Skills <ArrowUpRight className="size-3.5" aria-hidden />
      </Button>
      <ul className="divide-y divide-line-subtle">
        {skills.slice(0, win).map((s) => (
          <li key={s.id} className="flex items-start gap-inline py-inline">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
                <span className="min-w-0 break-words text-sm font-medium text-ink-primary">{s.name}</span>
                {s.status && s.status !== "active" && (
                  <Badge tone={BADGE_TONE[skillStatusTone(s.status)]}>{plain(s.status)}</Badge>
                )}
              </p>
              {s.description && <p className="break-words text-sm text-ink-secondary">{clip(s.description, 200)}</p>}
              {(s.triggers || []).length > 0 && (
                <p className="break-words text-xs text-ink-muted">Used for {(s.triggers || []).join(", ")}</p>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              title="Share with the whole fleet"
              onClick={() => s.id && onAction("/api/skill/share", { id: s.id }, `shared ${s.name}`)}
            >
              <Share2 className="size-3.5" aria-hidden /> Share
            </Button>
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
    </div>
  );
}
