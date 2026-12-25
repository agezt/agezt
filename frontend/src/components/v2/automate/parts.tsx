// What the rows of the automation pages share.
import * as React from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/v2/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/v2/dropdown-menu";

/** The actions of a row that are not on it. */
export function RowMenu({ label, disabled, children }: { label: string; disabled?: boolean; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon" variant="ghost" className="size-8" disabled={disabled} aria-label={label} title="More">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Stands where a face would, for work that no agent does. */
export function Machine({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center text-ink-muted" aria-hidden>
      <Icon className="size-5" />
    </span>
  );
}

/** One option of a small set, where all of them are worth seeing at once. */
export const CHOICE =
  "h-8 rounded-full border-0 bg-surface-inset px-inline text-ink-secondary data-[state=on]:bg-ink-primary data-[state=on]:font-medium data-[state=on]:text-ink-inverted";
