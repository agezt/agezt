// V2 thread — the messages of a conversation.
//
// WHY THIS EXISTS
//
// The legacy thread (`features/chat/impl/message.tsx`, 575 lines) draws the
// user bubble, the assistant bubble, the reasoning block, the tool chips, the
// working pulse, the error card and the per-turn meta — all on the legacy flat
// palette (`bg-panel`, `text-foreground`, `text-muted`, `border-border`).
//
// V2-3a rewrites the thread on the semantic tokens. The BEHAVIOUR is the
// legacy behaviour, because the behaviour is not what is being redesigned:
// the tool chip still expands to show the arguments and the result, the
// reasoning block is still open while the model thinks and collapsible after,
// and the turn meta still carries the model, the iteration count, the cost and
// the timestamp.
//
// THE TWO GRAFTS
//
// Two pieces of the legacy thread are NOT rewritten here, and both are
// deliberate:
//
//   - `Markdown` renders the answer. Writing a markdown renderer is not a
//     surface migration, it is a new dependency, and the legacy renderer
//     draws on the same palette values (`--foreground` and `--ink-primary`
//     are the same colour), so the graft is invisible.
//   - `ToolOutput` renders a tool's arguments and result. Same argument.
//
// Both are recorded in the V2-3a evidence as debt to be paid when the shared
// components are migrated — not hidden.
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Pencil,
  Sparkles,
  User,
  Wrench,
} from "lucide-react";
import { cn } from "@/app/utils";
import { Markdown } from "@/components/Markdown";
import { ToolOutput } from "@/components/DataView";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Badge } from "@/components/ui/v2/button";
import { turnText, type ChatTool, type ChatTurn, type TimelineItem } from "@/lib/chat";
import type { Msg } from "@/lib/conversations";

/**
 * The thread — the messages, oldest first.
 *
 * The scroll container is the caller's: the page variant and the peek variant
 * have different heights, and both need the "stick to the bottom" behaviour.
 */
export function Thread({
  messages,
  busy,
  agent,
  onRetry,
  onContinue,
  onRegenerate,
  onEdit,
  className,
}: {
  messages: Msg[];
  busy?: boolean;
  agent?: string;
  onRetry?: () => void;
  onContinue?: () => void;
  onRegenerate?: () => void;
  onEdit?: (text: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("space-y-block", className)}>
      {messages.map((m, i) => (
        <MessageRow
          key={i}
          msg={m}
          agent={agent}
          live={!!busy && i === messages.length - 1}
          onRetry={onRetry}
          onContinue={onContinue}
          onRegenerate={onRegenerate}
          onEdit={onEdit}
        />
      ))}
    </div>
  );
}

/** One message: a user bubble or an assistant turn. */
function MessageRow({
  msg,
  agent,
  live,
  onRetry,
  onContinue,
  onRegenerate,
  onEdit,
}: {
  msg: Msg;
  agent?: string;
  live?: boolean;
  onRetry?: () => void;
  onContinue?: () => void;
  onRegenerate?: () => void;
  onEdit?: (text: string) => void;
}) {
  if (msg.role === "user") return <UserBubble text={msg.text} onEdit={onEdit} />;
  return (
    <AssistantBubble
      turn={msg.turn}
      agent={agent}
      live={live}
      onRetry={onRetry}
      onContinue={onContinue}
      onRegenerate={onRegenerate}
    />
  );
}

/**
 * The user's own message, with the inline edit affordance: a pencil switches
 * the bubble to a textarea so the ask can be refined and re-run from that
 * point. Escape restores, Enter saves.
 */
function UserBubble({ text, onEdit }: { text: string; onEdit?: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) {
      const el = ref.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }, [editing]);

  function begin() {
    setDraft(text);
    setEditing(true);
  }
  function cancel() {
    setEditing(false);
    setDraft(text);
  }
  function save() {
    const t = draft.trim();
    if (!t || !onEdit) return cancel();
    setEditing(false);
    if (t !== text) onEdit(t);
  }

  if (editing) {
    return (
      <div className="flex justify-end gap-row-gap">
        <div className="w-full max-w-[85%] rounded-control border border-accent/40 bg-accent/10 p-field-gap">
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
                cancel();
              }
            }}
            aria-label="Edit message"
            className="max-h-60 w-full resize-none bg-transparent text-sm text-ink-primary outline-none"
          />
          <div className="mt-field-gap flex items-center justify-end gap-row-gap">
            <button
              type="button"
              onClick={cancel}
              className="rounded-control px-row-gap py-field-gap text-xs text-ink-muted transition-colors hover:text-ink-primary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              className="rounded-control bg-accent px-row-gap py-field-gap text-xs font-medium text-ink-inverted transition-opacity hover:opacity-90"
            >
              Save &amp; run
            </button>
          </div>
        </div>
        <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-ink-muted">
          <User className="size-4" />
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start justify-end gap-row-gap">
      {onEdit && (
        <button
          type="button"
          onClick={begin}
          title="Edit & re-run"
          aria-label="Edit and re-run this message"
          className="mt-1 shrink-0 self-center text-ink-muted opacity-0 transition-opacity hover:text-ink-primary group-hover:opacity-100"
        >
          <Pencil className="size-3.5" />
        </button>
      )}
      <div className="max-w-[85%] rounded-control rounded-br-sm bg-accent/15 px-block py-row-gap text-sm whitespace-pre-wrap break-words text-ink-primary">
        {text}
      </div>
      <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
        <User className="size-4" />
      </div>
    </div>
  );
}

/**
 * The assistant's turn: who is answering, the reasoning, the chronological
 * timeline of text and tool calls, and — when it went wrong — what to do
 * about it.
 */
function AssistantBubble({
  turn,
  agent,
  live,
  onRetry,
  onContinue,
  onRegenerate,
}: {
  turn: ChatTurn;
  agent?: string;
  live?: boolean;
  onRetry?: () => void;
  onContinue?: () => void;
  onRegenerate?: () => void;
}) {
  const text = turnText(turn);
  const streaming = turn.status === "streaming";
  // Turns restored from older storage have no `timeline` — fall back to the
  // prior shape (tools first, then the final text) so old conversations still
  // render.
  const timeline: TimelineItem[] =
    turn.timeline && turn.timeline.length > 0
      ? turn.timeline
      : [
          ...turn.tools.map((c) => ({ kind: "tool" as const, callId: c.callId })),
          ...(text ? [{ kind: "text" as const, text }] : []),
        ];
  const lastItem = timeline[timeline.length - 1];
  const lastTool =
    lastItem?.kind === "tool" ? turn.tools.find((c) => c.callId === lastItem.callId) : undefined;
  const runningTool =
    lastTool && !lastTool.output && lastTool.allow !== false ? lastTool : undefined;
  const working = streaming && (timeline.length === 0 ? !turn.reasoning : !!runningTool);

  return (
    <div className="flex gap-row-gap">
      {agent ? (
        <AgentAvatar slug={agent} size={28} status={streaming ? "running" : undefined} className="mt-0.5" />
      ) : (
        <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
          <Sparkles className="size-4" />
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-row-gap">
        {turn.reasoning && (
          <ReasoningBlock text={turn.reasoning} live={streaming && timeline.length === 0} />
        )}

        {/* The chronological timeline: each text run and tool call in the order
            it happened, so the conversation reads as "said this → ran that →
            said this". While streaming the text is plain (an unclosed code
            fence would swallow the rest mid-stream); once final it is
            Markdown. */}
        {timeline.map((item, i) => {
          if (item.kind === "tool") {
            const c = turn.tools.find((x) => x.callId === item.callId);
            return c ? <ToolChip key={`tl${i}`} c={c} /> : null;
          }
          const isLast = i === timeline.length - 1;
          return streaming ? (
            <div key={`tl${i}`} className="text-sm leading-relaxed whitespace-pre-wrap break-words text-ink-primary">
              {item.text}
              {isLast && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-accent align-text-bottom" />}
            </div>
          ) : (
            <Markdown key={`tl${i}`} source={item.text} className="text-sm text-ink-primary" />
          );
        })}

        {working && <WorkingIndicator running={runningTool?.tool} />}

        {turn.status === "error" && (
          <div className="space-y-row-gap">
            <div className="flex items-start gap-row-gap rounded-control bg-status-bad/10 px-block py-row-gap text-sm text-status-bad">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span className="break-words">{turn.error || "the run failed"}</span>
            </div>
            <div className="flex items-center gap-row-gap">
              {onContinue && (
                <button
                  type="button"
                  onClick={onContinue}
                  title="Resume from where it stopped, keeping the work so far"
                  className="inline-flex items-center gap-row-gap rounded-control border border-accent/40 px-row-gap py-field-gap text-xs text-accent transition-colors hover:bg-accent/10"
                >
                  Continue
                </button>
              )}
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  title="Start this task over from scratch"
                  className="inline-flex items-center gap-row-gap rounded-control border border-line-default px-row-gap py-field-gap text-xs text-ink-muted transition-colors hover:border-accent hover:text-accent"
                >
                  Retry
                </button>
              )}
            </div>
          </div>
        )}

        {turn.status === "done" && (
          <div className="flex flex-wrap items-center gap-row-gap">
            <TurnMeta turn={turn} />
            {text && <CopyAnswer text={text} />}
            {onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                title="Regenerate this answer"
                className="inline-flex items-center gap-row-gap text-xs text-ink-muted transition-colors hover:text-ink-primary"
              >
                Regenerate
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The live "the agent is working" pulse: what it is doing, and for how long. */
function WorkingIndicator({ running }: { running?: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => setElapsed((Date.now() - start) / 1000), 100);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="flex items-center gap-row-gap text-sm text-ink-muted">
      <span className="work-pulse size-2.5 rounded-full bg-accent" />
      <span>{running ? `running ${running}…` : "thinking…"}</span>
      <span className="tabular-nums text-xs text-ink-muted">{elapsed.toFixed(1)}s</span>
    </div>
  );
}

/** The reasoning model's chain of thought: live while thinking, collapsible after. */
function ReasoningBlock({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const show = live || open;
  return (
    <div className="rounded-control border border-line-subtle bg-surface-sunken text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-row-gap px-row-gap py-field-gap text-left text-ink-muted hover:text-ink-primary"
      >
        {live ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
        ) : show ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" />
        )}
        <Brain className="size-3.5 shrink-0" />
        <span>{live ? "Thinking…" : "Reasoning"}</span>
      </button>
      {show && (
        <div className="max-h-48 overflow-auto whitespace-pre-wrap break-words border-t border-line-subtle px-row-gap py-field-gap font-mono text-[11px] leading-snug text-ink-muted">
          {text}
        </div>
      )}
    </div>
  );
}

/** Copies the agent's full reply. */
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
  return (
    <button
      type="button"
      onClick={copy}
      title={copied ? "Copied" : "Copy answer"}
      className="inline-flex items-center gap-row-gap text-xs text-ink-muted transition-colors hover:text-ink-primary"
    >
      {copied ? <Check className="size-3 text-status-good" /> : <Copy className="size-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/**
 * One tool call: what it was, whether the policy allowed it, and — when it
 * ran — what it was given and what it returned.
 */
function ToolChip({ c }: { c: ChatTool }) {
  const [open, setOpen] = useState(false);
  const denied = c.allow === false;
  const hasDetail = !!c.input || !!c.output;
  return (
    <div className="rounded-control border border-line-subtle bg-surface-sunken text-xs">
      <button
        type="button"
        onClick={() => hasDetail && setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-row-gap px-row-gap py-field-gap text-left",
          !hasDetail && "cursor-default",
        )}
      >
        {hasDetail ? (
          open ? (
            <ChevronDown className="size-3.5 text-ink-muted" />
          ) : (
            <ChevronRight className="size-3.5 text-ink-muted" />
          )
        ) : (
          <Wrench className="size-3.5 text-ink-muted" />
        )}
        <span className="font-medium text-ink-primary">{c.tool || "tool"}</span>
        {c.capability && <Badge tone="accent">{c.capability}</Badge>}
        {denied ? (
          <Badge tone="bad">{c.hardDenied ? "hard-denied" : "denied"}</Badge>
        ) : (
          <Badge tone="good">allowed</Badge>
        )}
        {c.error && <Badge tone="bad">error</Badge>}
      </button>
      {open && hasDetail && (
        <div className="border-t border-line-subtle">
          {c.input && (
            <div>
              <div className="px-row-gap pt-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
                Arguments
              </div>
              <ToolOutput text={c.input} />
            </div>
          )}
          {c.output && (
            <div>
              <div className="px-row-gap pt-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
                {c.error ? "Error" : "Result"}
              </div>
              <ToolOutput text={c.output} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** What the turn cost and who answered it. */
function TurnMeta({ turn }: { turn: ChatTurn }) {
  const parts: string[] = [];
  if (turn.agent) parts.push("as " + turn.agent);
  if (turn.model) parts.push(turn.model);
  if (turn.iters) parts.push(`${turn.iters} iter${turn.iters === 1 ? "" : "s"}`);
  if (turn.costMicrocents) parts.push(formatCost(turn.costMicrocents));
  if (parts.length === 0) return null;
  return <div className="text-xs text-ink-muted">{parts.join(" · ")}</div>;
}

/** The cost, in the console's own units (microcents). */
function formatCost(microcents: number): string {
  const cents = microcents / 100;
  if (cents < 0.01) return `${cents.toFixed(4)}¢`;
  return `${cents.toFixed(2)}¢`;
}
