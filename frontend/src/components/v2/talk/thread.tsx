// The messages of a conversation.
//
// An answer is drawn in the order it happened: text, the tools it used, more text. While
// it streams the text is plain, because an unclosed code fence would swallow the rest;
// once it is done it is Markdown.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronRight, Copy, Image as ImageIcon, Pencil, RotateCcw } from "lucide-react";
import { cn, fmtWhen } from "@/app/utils";
import { Markdown } from "@/components/Markdown";
import { ToolOutput } from "@/components/DataView";
import { Face } from "@/components/Face";
import { Badge, Button } from "@/components/ui/v2/button";
import { money } from "@/app/format";
import type { FaceMood } from "@/lib/agent";
import { callPaths } from "@/lib/callpaths";
import { turnText, type ChatTool, type ChatTurn, type TimelineItem } from "@/lib/chat";
import type { Msg } from "@/lib/conversations";
import { HOUSE_FACE } from "./names";

/** The messages, oldest first. The scroll container is the caller's. */
export function Thread({
  messages,
  busy,
  agent,
  nameOf = (slug) => slug || HOUSE_FACE,
  onRetry,
  onContinue,
  onRegenerate,
  onEdit,
  className,
}: {
  messages: Msg[];
  busy?: boolean;
  /** Who the conversation runs as. A turn that says who answered it wins over this. */
  agent?: string;
  nameOf?: (slug?: string) => string;
  onRetry?: () => void;
  onContinue?: () => void;
  onRegenerate?: () => void;
  onEdit?: (text: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("space-y-section", className)}>
      {messages.map((m, i) =>
        m.role === "user" ? (
          <UserMessage key={i} text={m.text} images={m.images} onEdit={onEdit} />
        ) : (
          <Answer
            key={i}
            turn={m.turn}
            slug={m.turn.agent || (busy && i === messages.length - 1 ? agent : "") || ""}
            nameOf={nameOf}
            onRetry={onRetry}
            onContinue={onContinue}
            onRegenerate={onRegenerate}
          />
        ),
      )}
    </div>
  );
}

/** What the person wrote. The pencil turns it into a box, to say it better and run it
 *  again from there. Enter runs it, Escape leaves it as it was. */
function UserMessage({ text, images, onEdit }: { text: string; images?: string[]; onEdit?: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  function begin() {
    setDraft(text);
    setEditing(true);
  }
  function save() {
    const t = draft.trim();
    setEditing(false);
    if (t && t !== text) onEdit?.(t);
  }

  if (editing) {
    return (
      <div className="ml-auto w-full max-w-[85%] rounded-2xl border border-line-control bg-surface-raised p-inline focus-within:ring-2 focus-within:ring-focus-ring">
        <textarea
          ref={ref}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setEditing(false);
            }
          }}
          aria-label="Edit message"
          className="field-sizing-content max-h-60 w-full resize-none bg-transparent text-base text-ink-primary outline-none"
        />
        <div className="mt-field-gap flex justify-end gap-field-gap">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" onClick={save}>
            Ask again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-center justify-end gap-field-gap">
      {onEdit && (
        <button
          type="button"
          onClick={begin}
          title="Edit and ask again"
          aria-label="Edit and re-run this message"
          className="shrink-0 rounded-md p-1.5 text-ink-muted opacity-0 outline-none transition-opacity hover:text-ink-primary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus-ring group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Pencil className="size-4" />
        </button>
      )}
      <div className="flex max-w-[85%] flex-col items-end gap-field-gap">
        {!!images?.length && (
          <div className="flex flex-wrap justify-end gap-field-gap">
            {images.map((src, i) =>
              src ? (
                <img key={i} src={src} alt={`Picture ${i + 1} you sent`} className="max-h-48 max-w-full rounded-xl border border-line-hairline" />
              ) : (
                // This browser keeps the words of a conversation, not its pictures.
                <span key={i} className="inline-flex items-center gap-1 rounded-full bg-surface-inset px-row-gap py-0.5 text-xs text-ink-muted">
                  <ImageIcon className="size-3.5" aria-hidden /> A picture, no longer kept
                </span>
              ),
            )}
          </div>
        )}
        <p className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-surface-inset px-block py-row-gap text-base text-ink-primary">
          {text}
        </p>
      </div>
    </div>
  );
}

const MOOD: Record<ChatTurn["status"], FaceMood> = { streaming: "working", done: "idle", error: "trouble" };

function Answer({
  turn,
  slug,
  nameOf,
  onRetry,
  onContinue,
  onRegenerate,
}: {
  turn: ChatTurn;
  slug: string;
  nameOf: (slug?: string) => string;
  onRetry?: () => void;
  onContinue?: () => void;
  onRegenerate?: () => void;
}) {
  const text = turnText(turn);
  const streaming = turn.status === "streaming";
  // A turn from older storage has no timeline: its tools first, then its text.
  const timeline: TimelineItem[] = turn.timeline?.length
    ? turn.timeline
    : [
        ...turn.tools.map((c) => ({ kind: "tool" as const, callId: c.callId })),
        ...(text ? [{ kind: "text" as const, text }] : []),
      ];
  const last = timeline[timeline.length - 1];
  const lastTool = last?.kind === "tool" ? turn.tools.find((c) => c.callId === last.callId) : undefined;
  const toolRuns = !!lastTool && !lastTool.output && lastTool.allow !== false;
  const working = streaming && (timeline.length === 0 ? !turn.reasoning : toolRuns);

  return (
    <div className="flex gap-inline">
      <Face slug={slug || HOUSE_FACE} mood={MOOD[turn.status]} size={32} />
      <div className="min-w-0 flex-1 space-y-field-gap">
        <p className="pt-1 text-sm font-semibold text-ink-primary">{nameOf(slug)}</p>

        {turn.reasoning && <Thoughts text={turn.reasoning} live={streaming && timeline.length === 0} />}

        {timeline.map((item, i) => {
          if (item.kind === "tool") {
            const c = turn.tools.find((x) => x.callId === item.callId);
            return c ? <ToolLine key={i} c={c} live={streaming && c === lastTool && toolRuns} /> : null;
          }
          return streaming ? (
            <div key={i} className="whitespace-pre-wrap break-words text-base leading-relaxed text-ink-primary">
              {item.text}
              {i === timeline.length - 1 && (
                <span aria-hidden className="ml-0.5 inline-block h-4 w-0.5 bg-ink-primary align-text-bottom motion-safe:animate-pulse" />
              )}
            </div>
          ) : (
            <Markdown key={i} source={item.text} className="text-base text-ink-primary [&>:first-child]:mt-0" />
          );
        })}

        {streaming && turn.away ? (
          <Working label="Interrupted. The answer comes when the work goes on" />
        ) : (
          working && <Working label={toolRuns ? "Working" : "Thinking"} />
        )}

        {turn.status === "error" && (
          <div className="space-y-inline pt-1">
            <p className="flex items-start gap-row-gap rounded-xl bg-status-bad/10 px-inline py-row-gap text-sm text-status-bad">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{turn.error || "The run failed, and did not say why."}</span>
            </p>
            {(onContinue || onRetry) && (
              <div className="flex flex-wrap gap-field-gap">
                {onContinue && (
                  <Button size="sm" onClick={onContinue} title="Goes on from where it stopped">
                    Continue
                  </Button>
                )}
                {onRetry && (
                  <Button size="sm" variant="ghost" onClick={onRetry} title="Starts this from the beginning">
                    Start over
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {turn.status === "done" && (
          <div className="-ml-1.5 flex flex-wrap items-center gap-x-1 text-xs text-ink-muted">
            {text && <CopyAnswer text={text} />}
            {onRegenerate && (
              <Button variant="ghost" size="icon" className="size-8" onClick={onRegenerate} aria-label="Answer again" title="Answer again">
                <RotateCcw />
              </Button>
            )}
            <TurnFacts turn={turn} />
          </div>
        )}
      </div>
    </div>
  );
}

/** What it does right now, and for how long. */
function Working({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <p className="text-sm tabular-nums text-ink-muted">
      {label}
      {seconds > 0 ? `, ${seconds} s` : "…"}
    </p>
  );
}

const LINE =
  "flex max-w-full items-center gap-field-gap rounded-md text-left text-sm text-ink-muted outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

function Turn({ open }: { open: boolean }) {
  return (
    <ChevronRight
      aria-hidden
      className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-90")}
    />
  );
}

/** A reasoning model's own notes: open while it writes them, folded after. */
function Thoughts({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const show = live || open;
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={show} className={cn(LINE, "hover:text-ink-primary")}>
        {live ? "Thinking…" : "Thoughts"}
        <Turn open={show} />
      </button>
      {show && (
        <p className="mt-field-gap max-h-48 overflow-auto whitespace-pre-wrap break-words border-l-2 border-line-default pl-inline text-sm text-ink-muted">
          {text}
        </p>
      )}
    </div>
  );
}

function CopyAnswer({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }
  const label = copied ? "Copied" : "Copy the answer";
  return (
    <Button variant="ghost" size="icon" className="size-8" onClick={copy} aria-label={label} title={label}>
      {copied ? <Check className="text-status-good" /> : <Copy />}
    </Button>
  );
}

/** The one argument that says what a call was about, in the order they tell most. */
const TELLING = ["command", "cmd", "path", "file", "url", "query", "q", "prompt", "task", "op", "name"];

function toolSubject(input?: string): string {
  if (!input) return "";
  try {
    const args = JSON.parse(input) as Record<string, unknown>;
    const files = callPaths(args);
    if (files) return files;
    const key = TELLING.find((k) => typeof args?.[k] === "string" && args[k]);
    return key ? String(args[key]).replace(/\s+/g, " ") : "";
  } catch {
    return "";
  }
}

/** One tool call: one line that opens on what went in and what came out. A badge stands
 *  only where it did not go as it should. */
function ToolLine({ c, live }: { c: ChatTool; live: boolean }) {
  const [open, setOpen] = useState(false);
  const denied = c.allow === false;
  const hasDetail = !!c.input || !!c.output || !!c.capability;
  const subject = toolSubject(c.input);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
        className={cn(LINE, hasDetail && "hover:text-ink-primary")}
      >
        <span className="shrink-0">
          {denied ? "Wanted to use" : live ? "Using" : "Used"}{" "}
          <span className="font-medium text-ink-secondary">{c.tool || "a tool"}</span>
        </span>
        {subject && <span className="min-w-0 truncate font-mono text-xs">{subject}</span>}
        {hasDetail && <Turn open={open} />}
        {denied && <Badge tone="bad">{c.hardDenied ? "Never allowed" : "Not allowed"}</Badge>}
        {c.error && <Badge tone="bad">Failed</Badge>}
      </button>
      {open && hasDetail && (
        <div className="mt-field-gap space-y-field-gap rounded-xl bg-surface-sunken p-inline text-xs">
          {c.capability && <p className="text-ink-muted">Permission it needed: {c.capability}</p>}
          {c.input && (
            <div>
              <p className="font-semibold text-ink-muted">What it was given</p>
              <ToolOutput text={c.input} />
            </div>
          )}
          {c.output && (
            <div>
              <p className="font-semibold text-ink-muted">{c.error ? "What went wrong" : "What came back"}</p>
              <ToolOutput text={c.output} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** When it was answered, by which model, and what it cost. */
function TurnFacts({ turn }: { turn: ChatTurn }) {
  const facts = [
    fmtWhen(turn.ts),
    turn.model,
    turn.iters > 1 && `${turn.iters} steps`,
    turn.costMicrocents > 0 && money(turn.costMicrocents),
  ].filter(Boolean);
  return facts.length > 0 ? <span className="px-1.5">{facts.join(", ")}</span> : null;
}
