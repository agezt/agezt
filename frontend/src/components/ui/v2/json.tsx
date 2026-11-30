// V2 JSON view — a payload, printed.
//
// WHY THIS EXISTS
//
// Every event in this console carries a payload, and every operator who opens
// one wants to see it. The console had exactly one JSON printer
// (`components/JsonView.tsx`) and the Live Stream used it — which is why the
// payload pane is the one part of the old stream that does not look like the
// rest of the V2 shell.
//
// This is the V2 printer: a payload becomes a tree of rows, one per key, with
// the value on the right. It is deliberately NOT a code editor and NOT a
// collapsible tree — a payload is a fact about one event, and the operator
// wants to read all of it, not fold it away.
//
// Long values are clipped with a "…" and the full text is the row's title,
// so nothing is lost and nothing is silently truncated on screen.
import * as React from "react";
import { cn } from "@/app/utils";

/** The largest value printed in full before it is clipped. */
const MAX_INLINE = 160;

/** A primitive, as the text it prints. */
function primitiveText(v: unknown): string {
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (typeof v === "string") return v;
  return String(v);
}

/** Whether a value is a leaf (not an object or an array). */
function isLeaf(v: unknown): boolean {
  return v === null || typeof v !== "object";
}

/**
 * The tree.
 *
 * The depth is bounded: a payload that nests deeper than four levels is
 * printed as JSON text rather than as a tree, because a tree that deep is
 * unreadable anyway and the text is honest about the shape.
 */
export function JsonView({ data, className }: { data: unknown; className?: string }) {
  if (data === undefined || data === null) {
    return (
      <p className={cn("text-xs text-ink-muted", className)}>no payload</p>
    );
  }
  return (
    <dl className={cn("grid gap-px font-mono text-[11px]", className)}>
      <JsonRows data={data} depth={0} />
    </dl>
  );
}

/** The rows of one object/array level. */
function JsonRows({ data, depth }: { data: unknown; depth: number }) {
  if (depth >= 4) {
    // Too deep to keep folding — print the raw JSON.
    let text: string;
    try {
      text = JSON.stringify(data, null, 2) ?? String(data);
    } catch {
      text = String(data);
    }
    return (
      <div className="col-span-2 whitespace-pre-wrap break-words text-ink-secondary">
        {text.length > MAX_INLINE * 4 ? `${text.slice(0, MAX_INLINE * 4)}…` : text}
      </div>
    );
  }

  if (Array.isArray(data)) {
    if (data.length === 0) {
      return <div className="col-span-2 text-ink-muted">[]</div>;
    }
    return (
      <>
        {data.map((item, i) => (
          <React.Fragment key={i}>
            <dt className="text-ink-muted">{`[${i}]`}</dt>
            <dd className="min-w-0 break-words text-ink-secondary">
              {isLeaf(item) ? (
                <Leaf value={item} />
              ) : (
                <dl className="grid gap-px">
                  <JsonRows data={item} depth={depth + 1} />
                </dl>
              )}
            </dd>
          </React.Fragment>
        ))}
      </>
    );
  }

  const entries = Object.entries(data as Record<string, unknown>);
  if (entries.length === 0) {
    return <div className="col-span-2 text-ink-muted">{"{}"}</div>;
  }
  return (
    <>
      {entries.map(([key, value]) => (
        <React.Fragment key={key}>
          <dt className="truncate text-ink-muted">{key}</dt>
          <dd className="min-w-0 break-words text-ink-secondary">
            {isLeaf(value) ? (
              <Leaf value={value} />
            ) : (
              <dl className="grid gap-px">
                <JsonRows data={value} depth={depth + 1} />
              </dl>
            )}
          </dd>
        </React.Fragment>
      ))}
    </>
  );
}

/** One primitive value, clipped with the full text in the title. */
function Leaf({ value }: { value: unknown }) {
  const text = primitiveText(value);
  const clipped = text.length > MAX_INLINE ? `${text.slice(0, MAX_INLINE - 1)}…` : text;
  return (
    <span title={text} className={cn(typeof value === "string" && "text-ink-primary")}>
      {clipped}
    </span>
  );
}
