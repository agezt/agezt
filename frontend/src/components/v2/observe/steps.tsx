// The steps of a story, as the Timeline and a run's own page draw them.
import { cn, clip, fmtClock } from "@/app/utils";
import type { Step } from "./story";

export function Steps({ steps, className }: { steps: Step[]; className?: string }) {
  return (
    <ol className={cn("flex flex-col", className)}>
      {steps.map((s, i) => (
        <li key={s.key} className="relative flex gap-inline pb-row-gap last:pb-0">
          {i < steps.length - 1 && <span className="absolute bottom-0 left-[3px] top-3 w-px bg-line-default" aria-hidden />}
          <span className={cn("mt-1.5 size-[7px] shrink-0 rounded-full", s.bad ? "bg-status-bad" : "bg-line-control")} aria-hidden />
          <div className="min-w-0 flex-1">
            <p className={cn("break-words text-sm", s.bad ? "text-status-bad" : "text-ink-primary")}>{s.text}</p>
            {s.detail && (
              <p className="line-clamp-2 break-words text-sm text-ink-muted" title={clip(s.detail, 1000)}>
                {clip(s.detail, 300)}
              </p>
            )}
          </div>
          <time className="shrink-0 pt-0.5 text-xs tabular-nums text-ink-muted">{fmtClock(s.ts)}</time>
        </li>
      ))}
    </ol>
  );
}
