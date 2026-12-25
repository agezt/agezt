// The box that narrows the list on a page.
import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/app/utils";
import { Input } from "@/components/ui/v2/input";

export function SearchInput({
  label,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "type"> & {
  /** What it searches, for assistive technology and as the hint in the box. */
  label: string;
}) {
  return (
    <span className={cn("relative block w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      <Input type="search" aria-label={label} placeholder={label} className="pl-9" {...props} />
    </span>
  );
}
