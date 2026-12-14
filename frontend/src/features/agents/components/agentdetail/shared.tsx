import { type ReactNode } from "react";
import { Bot } from "lucide-react";
import { cn } from "@/app/utils";
import { Badge } from "@/components/ui/badge";

// The row mirrors, the tab model, the `/api/agents/edit` payload and the tab
// badge moved to `lib/agentdetailshared.ts` in V2-3e-7a (R2). What is left here
// is the presentation the surface draws with — and V2-3e-7b took the shell's
// share of it: the tab strip (its label/icon table and its button), the state
// pill and the Now panel moved to `components/v2/fleet/agent-detail.tsx` with
// the shell that draws them. V2-3e-7e took the last two: `LifecycleConfigEditor`
// and `ConfigOverrideBox` had exactly one caller — the Mind tab — so they moved
// up into the panel that draws them. What stays is what `DiagTab`,
// `CapabilityPanel` and `comms.tsx` still import.

export function DetailOptionPicker<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = "sm:grid-cols-2",
}: {
  label: string;
  value: T;
  options: { value: T; label: string; detail?: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  columns?: string;
}) {
  return (
    <div className="flex flex-col gap-1 text-[11px] text-muted">
      <span>{label}</span>
      <div className={cn("grid gap-1.5", columns)} role="group" aria-label={label}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                "flex min-h-9 items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition",
                selected
                  ? "border-accent bg-accent/10 text-foreground"
                  : "border-border bg-card/45 text-muted hover:border-accent/40 hover:text-foreground",
              )}
            >
              {option.icon && <span className="mt-0.5 shrink-0 text-accent">{option.icon}</span>}
              <span className="min-w-0">
                <span className="block truncate font-semibold">{option.label}</span>
                {option.detail && <span className="mt-0.5 block truncate text-xs text-muted">{option.detail}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}


// ───────────────────────────── sub-views ─────────────────────────────

export function MiniPolicy({ label, allowed, note }: { label: string; allowed: boolean; note?: string }) {
  return (
    <div className="rounded-md border border-border bg-card/55 px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <Badge variant={allowed ? "good" : "bad"}>{allowed ? "allowed" : "blocked"}</Badge>
        <span className="text-xs font-semibold uppercase tracking-normal text-muted">{label}</span>
      </div>
      {note && <div className="mt-1 truncate text-xs text-muted" title={note}>{note}</div>}
    </div>
  );
}

export function RepairCommandCell({
  label,
  value,
  tone = "muted",
}: {
  label: string;
  value: string;
  tone?: "good" | "bad" | "warn" | "muted" | "accent";
}) {
  return (
    <div
      title={value}
      className={cn(
        "min-w-0 rounded-md border border-border bg-card/55 px-2 py-1.5",
        tone === "good" && "border-good/30 bg-good/5",
        tone === "bad" && "border-bad/30 bg-bad/5",
        tone === "warn" && "border-warn/40 bg-warn/10",
        tone === "accent" && "border-accent/40 bg-accent/5",
      )}
    >
      <div className="text-xs font-semibold uppercase tracking-normal text-muted">{label}</div>
      <div
        className={cn(
          "mt-0.5 truncate text-[11px] text-foreground/85",
          tone === "good" && "text-good",
          tone === "bad" && "text-bad",
          tone === "warn" && "text-warn",
          tone === "accent" && "text-accent",
        )}
      >
        {value}
      </div>
    </div>
  );
}

// VisualStat - larger, more prominent stat display with icon emphasis
export function Stat({
  icon: Icon,
  label,
  value,
  detail,
  accent,
  tone,
}: {
  icon: typeof Bot;
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  accent?: boolean;
  tone?: "good" | "warn" | "bad" | "accent" | "muted";
}) {
  const iconColor = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : tone === "accent" ? "text-accent" : "text-muted/60";
  const borderColor = tone === "good" ? "border-good/40 bg-good/10" : tone === "warn" ? "border-warn/40 bg-warn/15" : tone === "bad" ? "border-bad/40 bg-bad/10" : tone === "accent" ? "border-accent/40 bg-accent/15" : accent ? "border-accent/40" : "border-border/50 bg-panel/30";
  const valueColor = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : tone === "accent" ? "text-accent" : "text-foreground";

  return (
    <div
      className={cn(
        "rounded-xl border p-3 shadow-sm",
        borderColor,
      )}
    >
      <div className="flex items-center gap-2">
        <div className={cn(
          "flex h-9 w-9 items-center justify-center rounded-lg bg-panel/50",
          tone === "good" && "bg-good/10",
          tone === "warn" && "bg-warn/15",
          tone === "bad" && "bg-bad/10",
          tone === "accent" && "bg-accent/15",
        )}>
          <Icon className={cn("size-5", iconColor)} />
        </div>
        <span className="text-xs font-semibold uppercase tracking-normal text-muted">{label}</span>
      </div>
      <div className={cn("mt-2 text-xl font-bold tabular-nums tracking-normal", valueColor)}>
        {value}
      </div>
      {detail ? (
        <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted/80">
          {detail}
        </div>
      ) : null}
    </div>
  );
}

// `BudgetBar` used to live here: two provable corrections ago it was the only
// spend-against-ceiling meter on the surface. V2-3e-7d moved the Overview panel
// (its only caller) up into `components/v2/fleet/`, and the rule went with the
// panel — written once, in the V2 vocabulary, on the V2 tokens. A second copy
// left behind here would be a second answer to "is this agent over budget", and
// `src/agentdetailrules.test.ts` holds the counting rules to one home.
