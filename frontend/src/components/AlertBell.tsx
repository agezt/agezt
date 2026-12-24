import { Bell } from "lucide-react";
import { cn } from "@/app/utils";

// AlertBell is in the header of every view and counts the problems the person has
// not looked at yet. It opens the Alerts page, which marks them seen.
export function AlertBell({ unseen }: { unseen: { warning: number; critical: number } }) {
  const { warning, critical } = unseen;
  const total = warning + critical;
  return (
    <button
      type="button"
      onClick={() => {
        location.hash = "alerts";
      }}
      title={total > 0 ? `${critical} critical · ${warning} warning — open Alerts` : "Alerts"}
      aria-label={total > 0 ? `Alerts, ${total} new` : "Alerts"}
      className={cn(
        "relative inline-flex size-8 items-center justify-center rounded-md border border-line-default transition-colors",
        total > 0 ? "text-ink-primary hover:border-accent" : "text-ink-muted hover:text-ink-primary",
      )}
    >
      <Bell
        className={cn("size-4", critical > 0 ? "animate-pulse text-status-bad" : warning > 0 && "text-status-warn")}
      />
      {total > 0 && (
        <span
          className={cn(
            "absolute -right-1.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full px-1 text-xs font-semibold text-white tabular-nums",
            critical > 0 ? "bg-status-bad" : "bg-status-warn",
          )}
        >
          {total > 99 ? "99+" : total}
        </span>
      )}
    </button>
  );
}
