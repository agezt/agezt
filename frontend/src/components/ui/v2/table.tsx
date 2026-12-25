// V2 table — the one table.
//
// WHY THIS EXISTS
//
// The console had NO table at all: every dense list was a stack of styled
// `<div>`s, and the seven native `<table>` elements that existed were each
// hand-styled per surface. A table is a primitive with a hard contract — a
// header row that a screen reader can announce, a caption that names what
// the table IS, column scopes, and a row that a keyboard can walk — and
// hand-rolling it per surface means the contract is re-implemented per
// surface.
//
// The plan's G6 gate says it plainly: no native `<table>` outside the shared
// table primitive. This file is that primitive for the V2 layer.
//
// THE TWO TEETH
//
//   1. A V2 surface may not import the legacy primitive layer — checked by
//      `src/ds.v2.test.ts`. This file is what makes that satisfiable.
//   2. The V2 layer names no legacy flat colour — checked by
//      `src/tokens.v2.test.ts`; every class below is a semantic token.
//
// THE CONTRACT
//
//   - the CAPTION names what the table is, for a reader who never sees the
//     rows (it is visually hidden, but it is the table's name);
//   - the HEADER row carries `<th scope="col">`, so "Runs, Status" is
//     announced as a column header rather than as a floating word;
//   - a row is a `<tr>`, a cell is a `<td>` — no `<div>` pretending.
//
// The column widths are the caller's: the table is `table-fixed` so a long
// intent truncates instead of pushing the columns apart, and each `<th>`
// carries its own width class.
import * as React from "react";
import { cn } from "@/app/utils";

/**
 * The table.
 *
 * `caption` is REQUIRED: a table without a caption is a grid of numbers with
 * no name, and the name is the whole point of a table in a console with
 * twenty of them.
 */
export function Table({
  caption,
  children,
  className,
}: {
  /** What this table IS — the name a screen reader announces. */
  caption: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    // The table scrolls inside its own frame when the viewport is narrower
    // than the sum of its column widths. The frame is `relative` on purpose:
    // a cell's `sr-only` label is `position: absolute`, and without a
    // positioned ancestor it would escape the card's `overflow-hidden` clip and
    // push the DOCUMENT wider than the viewport (the 390px mobile regression
    // guard caught exactly that on Standing orders' Actions column).
    <div className="relative min-w-0 overflow-x-auto">
      <table
        className={cn("w-full table-fixed border-collapse text-left text-sm", className)}
      >
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

/** The header row's group — the `<thead>`. */
export function TableHead({ children }: { children: React.ReactNode }) {
  return <thead className="border-b border-line-subtle text-xs text-ink-muted">{children}</thead>;
}

/** The header row itself. */
export function TableHeaderRow({ children }: { children: React.ReactNode }) {
  return <tr>{children}</tr>;
}

/** A column header. `scope="col"` is what makes it a header. */
export function TableHeaderCell({
  children,
  align = "left",
  className,
}: {
  children?: React.ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-inline pb-field-gap pt-0 font-medium first:pl-0 last:pr-0",
        align === "right" && "text-right",
        className,
      )}
    >
      {children}
    </th>
  );
}

/** The body's group — the `<tbody>`. */
export function TableBody({ children }: { children: React.ReactNode }) {
  return <tbody>{children}</tbody>;
}

/** One row. */
export function TableRow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <tr
      className={cn("border-b border-line-subtle last:border-b-0 hover:bg-surface-sunken/60", className)}
    >
      {children}
    </tr>
  );
}

/** One cell. */
export function TableCell({
  children,
  align = "left",
  mono,
  className,
  colSpan,
}: {
  children?: React.ReactNode;
  align?: "left" | "right";
  /** Print the value in the console's monospace face — for ids and times. */
  mono?: boolean;
  className?: string;
  /**
   * How many columns this cell spans.
   *
   * A row that EXPANDS — a run's own detail under its row, a standing order's
   * life story under its row — is one cell that crosses the whole table, and
   * a `<td>` without `colSpan` would sit in the first column's width only.
   */
  colSpan?: number;
}) {
  return (
    <td
      colSpan={colSpan}
      className={cn(
        "px-inline py-inline align-middle first:pl-0 last:pr-0",
        align === "right" && "text-right",
        mono && "font-mono text-xs text-ink-secondary",
        className,
      )}
    >
      {children}
    </td>
  );
}
