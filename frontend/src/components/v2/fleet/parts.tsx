// Pieces the agent pages share: what could not be read, the actions menu of one thing,
// and the fold line of a list row.
import * as React from "react";
import { MoreHorizontal, RefreshCw } from "lucide-react";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";

/** Names every read that failed. An empty list after a failed read looks like "none". */
export function Unread({ reads, onRetry }: { reads: { what: string; error?: string | null }[]; onRetry: () => void }) {
  const failed = reads.filter((r) => r.error);
  if (failed.length === 0) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-inline rounded-xl bg-status-bad/10 px-block py-inline text-sm">
      <div className="min-w-0">
        <p className="font-medium text-ink-primary">
          Could not read {failed.map((r) => r.what).join(", ")}. What it feeds below is from the last time it worked, or missing.
        </p>
        <p className="break-words text-ink-secondary">{failed.map((r) => r.error).join(". ")}</p>
      </div>
      <Button size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function ReloadButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" onClick={onClick} disabled={loading} aria-label="Reload" title="Reload">
      <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
    </Button>
  );
}

export type RowAction = {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Why it cannot be used now, or what it does. Shown under the label. */
  why?: string;
};

/** Everything that can be done to one thing, behind one button. */
export function ActionsMenu({ of, actions, className }: { of: string; actions: (RowAction | false | null | undefined)[]; className?: string }) {
  const shown = actions.filter(Boolean) as RowAction[];
  if (shown.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${of}`} title="Actions" className={className}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-72">
        {shown.map(({ label, icon: Icon, onSelect, danger, disabled, why }) => (
          <DropdownMenuItem
            key={label}
            tone={danger ? "danger" : "default"}
            disabled={disabled}
            onSelect={onSelect}
            className="items-start data-[disabled]:cursor-default data-[disabled]:text-ink-muted"
          >
            {Icon && <Icon className="mt-0.5" />}
            <span className="min-w-0">
              {label}
              {why && <span className="block text-xs text-ink-muted">{why}</span>}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The label and value pairs of a detail. An empty value draws nothing; zero is a value. */
export function Facts({ rows, className }: { rows: [string, React.ReactNode][]; className?: string }) {
  const shown = rows.filter(([, v]) => v != null && v !== "" && v !== false);
  if (shown.length === 0) return null;
  return (
    <dl className={cn("grid gap-x-block gap-y-field-gap text-sm sm:grid-cols-[9rem_minmax(0,1fr)]", className)}>
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="mb-field-gap min-w-0 break-words text-ink-primary sm:mb-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Text an agent or a person wrote that must keep its lines: a soul, a skill, a file. */
export function Verbatim({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <pre className={cn("max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-sunken p-inline font-mono text-xs text-ink-secondary", className)}>
      {children}
    </pre>
  );
}
