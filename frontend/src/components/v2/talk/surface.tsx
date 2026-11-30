// V2 Talk surface — the Chat page and the Chat peek, one component.
//
// WHY THIS EXISTS
//
// The Talk section is the console's busiest surface and the first one the
// strangler moves (docs/CONSOLE-V2-PLAN.md §6, V2-3a). The legacy Chat page
// (`features/chat/impl/Chat.tsx`, 464 lines plus 1,700 lines of sub-modules)
// owns its layout, its thread, its composer, its conversation list and its
// three hand-rolled pickers.
//
// V2-3a writes the FRAME on the semantic tokens and moves the controls onto
// primitives. The behaviour underneath is the legacy behaviour: the same
// store, the same engine, the same queue, the same steering.
//
// THE TWO VARIANTS
//
//   page — the full-page conversation: the conversation list on the left, the
//          thread in the middle, the composer at the bottom.
//   peek — the docked column (O3): the same thread and the same composer in a
//          narrower viewport, without the conversation list.
//
// ONE COMPONENT, TWO WIDTHS
//
// The peek is not a second chat. It is the same component at a narrower
// viewport, which is why the thread, the composer and the engine are shared
// here instead of being written twice.
//
// THE SESSION COMES IN
//
// The surface does not import the chat feature: the shared layer may not
// reach up into a feature (src/boundaries.test.ts, R2). The application hands
// it the session — see `session.ts` for why.
//
// THE MODE SWITCH
//
// Voice is not a rival destination any more: it is a MODE of Chat (§4.2, C2).
// The switch writes the hash, so `#voice` stays a real address and the
// browser's back button walks the modes.
import * as React from "react";
import { ArrowDown, MessageSquare, Mic, Plus, Search, X } from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { filterConversations, sortConversations } from "@/lib/conversations";
import { SuggestionsBar } from "@/components/SuggestionsBar";
import { ChannelSessions } from "@/components/ChannelSessions";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { Thread } from "./thread";
import { Composer } from "./composer";
import type { TalkMode } from "./routing";
import type { TalkSession } from "./session";

export function TalkSurface({
  session,
  variant = "page",
  mode = "text",
  onModeChange,
  voicePane,
}: {
  session: TalkSession;
  variant?: "page" | "peek";
  mode?: TalkMode;
  onModeChange?: (mode: TalkMode) => void;
  /**
   * The voice surface, handed in by the application.
   *
   * The Voice cockpit is a feature (`features/voice`), and the shared layer
   * may not import a feature — so the application passes it as a node.
   */
  voicePane?: React.ReactNode;
}) {
  // The scroll state is LOCAL, not the session's: the page and the peek are
  // two scroll containers over one conversation, and a shared ref would mean
  // one of them scrolls the other.
  const [pinned, setPinned] = React.useState(true);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned) el.scrollTop = el.scrollHeight;
  }, [session.messages, session.busy, pinned]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  }

  function jumpToLatest() {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setPinned(true);
  }

  if (mode === "voice") {
    return (
      <div className="flex h-full min-h-0 flex-col" data-talk-mode="voice">
        {onModeChange && <ModeSwitch mode={mode} onModeChange={onModeChange} />}
        <div className="min-h-0 flex-1 overflow-auto">{voicePane}</div>
      </div>
    );
  }

  const shown = sortConversations(filterConversations(session.store.conversations, session.convFilter));

  return (
    <div className="flex h-full min-h-0" data-talk-variant={variant}>
      {variant === "page" && (
        <aside
          aria-label="Conversations"
          className="hidden w-52 shrink-0 flex-col border-r border-line-subtle pr-row-gap md:flex"
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={session.startNewChat}
            className="mx-row-gap mb-row-gap w-auto self-start"
          >
            <Plus className="size-3.5" /> New chat
          </Button>
          {session.store.conversations.length > 1 && (
            <div className="relative mb-row-gap">
              <Search className="pointer-events-none absolute left-row-gap top-1/2 size-3 -translate-y-1/2 text-ink-muted" />
              <input
                value={session.convFilter}
                onChange={(e) => session.setConvFilter(e.target.value)}
                placeholder="Search chats…"
                aria-label="Search conversations"
                className="h-7 w-full rounded-control border border-line-default bg-surface-sunken pl-block pr-block text-xs text-ink-primary outline-none focus-visible:border-accent"
              />
              {session.convFilter && (
                <button
                  type="button"
                  onClick={() => session.setConvFilter("")}
                  aria-label="Clear conversation search"
                  className="absolute right-field-gap top-1/2 -translate-y-1/2 text-ink-muted transition-colors hover:text-ink-primary"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          )}
          <div className="min-h-0 flex-1 space-y-field-gap overflow-auto">
            {shown.length === 0 ? (
              <p className="px-row-gap py-block text-center text-[11px] text-ink-muted">
                No chats match “{session.convFilter.trim()}”
              </p>
            ) : (
              shown.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => session.selectConversation(c.id)}
                  aria-current={c.id === session.store.activeId ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-row-gap rounded-control px-row-gap py-field-gap text-left text-xs transition-colors",
                    c.id === session.store.activeId
                      ? "bg-accent/10 font-medium text-accent"
                      : "text-ink-muted hover:bg-surface-sunken hover:text-ink-primary",
                  )}
                >
                  <span className="truncate">{c.title || "New chat"}</span>
                  {c.pinned && <span className="ml-auto shrink-0 text-accent">★</span>}
                </button>
              ))
            )}
          </div>
          {/* Channel-originated sessions (Telegram/Slack/…) — follow them live. */}
          <ChannelSessions />
        </aside>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-row-gap px-gutter pt-row-gap">
          <MessageSquare className="size-4 text-ink-muted" />
          <h1 className="font-display text-sm font-semibold text-ink-primary">Chat</h1>
          {onModeChange && <ModeSwitch mode={mode} onModeChange={onModeChange} />}
          {variant === "page" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={session.startNewChat}
              className="ml-auto"
              title="Start a new conversation"
            >
              <Plus className="size-3.5" /> New chat
            </Button>
          )}
        </div>

        <div className="relative min-h-0 flex-1">
          <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-auto px-gutter">
            {session.messages.length === 0 ? (
              <TalkEmptyState onPick={session.setInput} />
            ) : (
              <div className="space-y-block py-row-gap">
                {session.messages.map((m, i) => {
                  const isLast = i === session.messages.length - 1;
                  const canRetry =
                    isLast && !session.busy && m.role === "assistant" && m.turn.status === "error";
                  const canRegenerate =
                    isLast && !session.busy && m.role === "assistant" && m.turn.status === "done";
                  return (
                    <div key={i} className="msg-in">
                      {session.historySummary && session.historySummary.upto === i && i > 0 && (
                        <SummaryDivider summary={session.historySummary} />
                      )}
                      <Thread
                        messages={[m]}
                        busy={session.busy && isLast}
                        agent={session.agent}
                        onRetry={canRetry ? session.retry : undefined}
                        onContinue={canRetry ? session.continueRun : undefined}
                        onRegenerate={canRegenerate ? session.retry : undefined}
                        onEdit={
                          !session.busy && m.role === "user"
                            ? (text) => session.editAndResend(i, text)
                            : undefined
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {!pinned && session.messages.length > 0 && (
            <button
              type="button"
              onClick={jumpToLatest}
              title="Jump to latest"
              className="absolute bottom-row-gap left-1/2 inline-flex -translate-x-1/2 items-center gap-row-gap rounded-control border border-line-default bg-surface-overlay px-row-gap py-field-gap text-xs text-ink-secondary shadow-e2 transition-colors hover:text-ink-primary"
            >
              <ArrowDown className="size-3.5" /> Jump to latest
            </button>
          )}
        </div>

        <div className="px-gutter pb-section pt-row-gap">
          {session.messages.length > 0 && (
            <div className="mb-row-gap">
              <SuggestionsBar
                sessionId={session.store.activeId}
                recentTools={lastAssistantTools(session.messages)}
                busy={session.busy}
                onPick={session.setInput}
              />
            </div>
          )}
          <Composer
            input={session.input}
            setInput={session.setInput}
            onKeyDown={session.onKeyDown}
            doSend={session.doSend}
            busy={session.busy}
            stop={session.stop}
            model={session.model}
            setModel={session.setModel}
            activeModel={session.activeModel}
            agent={session.agent}
            setAgent={session.setAgent}
            executionProfile={session.executionProfile}
            setExecutionProfile={session.setExecutionProfile}
            conversationPersona={session.conversationPersona}
            setConversationPersona={session.setConversationPersona}
            queue={session.queue}
            removeQueued={session.removeQueued}
            reorderQueued={session.reorderQueued}
            clearQueue={session.clearQueue}
            sendQueuedNow={session.sendQueuedNow}
            attached={session.attached}
            attachOpen={session.attachOpen}
            setAttachOpen={session.setAttachOpen}
            addAttachment={session.addAttachment}
            removeAttachment={session.removeAttachment}
            onPickPrompt={session.setInput}
            compact={variant === "peek"}
          />
        </div>
      </div>
    </div>
  );
}

/** The Text/Voice switch — two modes of one surface. */
function ModeSwitch({
  mode,
  onModeChange,
}: {
  mode: TalkMode;
  onModeChange: (mode: TalkMode) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      value={mode}
      onValueChange={(v) => {
        if (v) onModeChange(v as TalkMode);
      }}
      aria-label="Talk mode"
      className=""
    >
      <ToggleGroupItem value="text" aria-label="Text mode">
        <MessageSquare /> Text
      </ToggleGroupItem>
      <ToggleGroupItem value="voice" aria-label="Voice mode">
        <Mic /> Voice
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

/** The empty thread: what to ask first. */
function TalkEmptyState({ onPick }: { onPick: (text: string) => void }) {
  const [chips, setChips] = React.useState<{ title: string; text: string }[]>([]);
  React.useEffect(() => {
    let live = true;
    const examples = DEFAULT_EXAMPLES.map((text) => ({ title: text, text }));
    getJSON("/api/prompts")
      .then((r) => {
        if (!live) return;
        const saved = r.prompts || [];
        if (saved.length > 0) {
          setChips(saved);
          return;
        }
        getJSON("/api/suggestions")
          .then((d) => {
            if (!live) return;
            const mem = (d.suggestions || [])
              .filter((s: { category?: string }) => s.category === "memory")
              .map((s: { label: string; prompt: string }) => ({ title: s.label, text: s.prompt }));
            setChips(mem.length > 0 ? mem : examples);
          })
          .catch(() => setChips(examples));
      })
      .catch(() => setChips(examples));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-block text-center">
      <div className="flex size-12 items-center justify-center rounded-control bg-accent/15 text-accent">
        <MessageSquare className="size-6" />
      </div>
      <div>
        <h2 className="font-display text-lg font-semibold text-ink-primary">Talk to your agent</h2>
        <p className="mt-field-gap text-sm text-ink-muted">
          Type an intent and watch it run — streaming answer, live tool calls, real cost.
        </p>
      </div>
      <div className="flex max-w-2xl flex-wrap justify-center gap-row-gap">
        {chips.map((p, i) => (
          <button
            key={`${p.title}-${i}`}
            type="button"
            onClick={() => onPick(p.text)}
            title={p.text}
            className="rounded-control border border-line-default bg-surface-sunken px-block py-field-gap text-xs text-ink-secondary transition-colors hover:border-accent hover:text-accent"
          >
            {p.title}
          </button>
        ))}
      </div>
    </div>
  );
}

const DEFAULT_EXAMPLES = [
  "What can you do?",
  "Summarize my recent runs",
  "Turn off the living room light",
  "What's the weather in Istanbul?",
];

/** The tool names the last assistant turn used, to tailor the suggestions. */
function lastAssistantTools(messages: { role: string; turn?: { tools: { tool?: string }[] } }[]): string[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "assistant" && m.turn) {
      return m.turn.tools.map((t) => t.tool).filter(Boolean) as string[];
    }
  }
  return [];
}

/** The fold point in a long thread: what the agent now knows about the older half. */
function SummaryDivider({ summary }: { summary: { upto: number; text: string } }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="mb-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Older messages were condensed into a briefing the agent carries — click to read it"
        className="flex w-full items-center gap-row-gap text-[11px] text-ink-muted transition-colors hover:text-ink-primary"
      >
        <span className="h-px flex-1 bg-line-subtle" />
        <span>
          {summary.upto} older message{summary.upto === 1 ? "" : "s"} summarized for the agent
        </span>
        <span className="h-px flex-1 bg-line-subtle" />
      </button>
      {open && (
        <div className="mx-block mt-row-gap whitespace-pre-wrap break-words rounded-control border border-line-subtle bg-surface-sunken px-block py-row-gap text-xs leading-relaxed text-ink-secondary">
          {summary.text}
        </div>
      )}
    </div>
  );
}
