// The conversation: the Chat page, and the same thing in a narrow column (the peek).
//
//   page: the conversation list, the thread in a readable column, the composer.
//   peek: the thread and the composer. No list and no heading: the page beside it has
//         its own.
//
// The session comes in from the application, because the shared layer may not import a
// feature (src/boundaries.test.ts); see session.ts. Voice is a mode of Chat with its own
// address (#voice), and its pane comes in the same way.
import * as React from "react";
import { ArrowDown, Mic, MessageSquare, MoreHorizontal, PanelLeft, Pin, Plus } from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { filterConversations, sortConversations, type Conversation } from "@/lib/conversations";
import { useUI } from "@/components/feedback";
import { Face } from "@/components/Face";
import { SuggestionsBar } from "@/components/SuggestionsBar";
import { ChannelSessions } from "@/components/ChannelSessions";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/v2/dialog";
import { Disclosure } from "@/components/ui/v2/disclosure";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { SearchInput } from "@/components/ui/v2/search";
import { Thread } from "./thread";
import { Composer } from "./composer";
import { HOUSE_FACE, useAgentNames } from "./names";
import type { TalkMode } from "./routing";
import type { TalkSession } from "./session";

/** The width a line of an answer is comfortable to read at, with room for the face. */
const COLUMN = "mx-auto w-full max-w-[40rem]";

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
  /** The voice pane, handed in by the application. */
  voicePane?: React.ReactNode;
}) {
  // Local, not the session's: the page and the peek are two scroll containers over one
  // conversation, and with a shared state one would scroll the other.
  const [pinned, setPinned] = React.useState(true);
  const [listOpen, setListOpen] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const nameOf = useAgentNames();
  const empty = session.messages.length === 0;

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned) el.scrollTop = el.scrollHeight;
  }, [session.messages, session.busy, pinned]);

  // The room changes without a new message too: suggestions come in under the thread, or
  // the box grows with what is typed. The end stays in view then as well.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el || !pinned || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(() => {
      el.scrollTop = el.scrollHeight;
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [pinned, empty]);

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
        {onModeChange && (
          <div className="flex justify-end pt-inline">
            <ModeSwitch mode={mode} onModeChange={onModeChange} />
          </div>
        )}
        <div className="min-h-0 flex-1">{voicePane}</div>
      </div>
    );
  }

  const list = (
    <ConversationList session={session} onOpened={() => setListOpen(false)} />
  );

  return (
    <div className="flex h-full min-h-0" data-talk-variant={variant}>
      {variant === "page" && (
        <>
          <aside aria-label="Conversations" className="hidden w-60 shrink-0 flex-col pr-block pt-inline md:flex">
            {list}
          </aside>
          <Dialog open={listOpen} onOpenChange={setListOpen}>
            <DialogContent
              size="sm"
              hideClose
              className="left-0 top-0 h-full max-h-none w-72 translate-x-0 translate-y-0 rounded-none border-0 bg-surface-canvas p-inline"
            >
              <DialogTitle className="sr-only">Your conversations</DialogTitle>
              {list}
            </DialogContent>
          </Dialog>
        </>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {variant === "page" && (
          <header className="flex items-center gap-row-gap py-inline">
            <Button
              variant="ghost"
              size="icon"
              className="-ml-2 md:hidden"
              onClick={() => setListOpen(true)}
              aria-label="Show conversations"
              title="Show conversations"
            >
              <PanelLeft />
            </Button>
            <h1 className="text-lg font-semibold text-ink-primary">Chat</h1>
            <div className="ml-auto flex items-center gap-field-gap">
              {onModeChange && <ModeSwitch mode={mode} onModeChange={onModeChange} />}
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                onClick={session.startNewChat}
                aria-label="Start a new chat"
                title="Start a new chat"
              >
                <Plus />
              </Button>
            </div>
          </header>
        )}

        {/* An empty chat holds the greeting and the composer together in the middle; the
            first message moves the composer down. It is the same element in both, so what
            is typed and the focus stay. */}
        <div className={cn("flex min-h-0 flex-1 flex-col", empty && "justify-center")}>
          <div className={cn("relative min-h-0", !empty && "flex-1")}>
            <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto overflow-x-hidden">
              {empty ? (
                <div className={cn(COLUMN, variant === "peek" && "px-inline")}>
                  <Greeting agent={session.agent} name={nameOf(session.agent)} onPick={session.setInput} small={variant === "peek"} />
                </div>
              ) : (
                <div className={cn(COLUMN, "space-y-section py-block", variant === "peek" && "px-inline")}>
                  {session.messages.map((m, i) => {
                    const isLast = i === session.messages.length - 1;
                    const settled = isLast && !session.busy && m.role === "assistant";
                    const canRetry = settled && m.turn.status === "error";
                    const canRegenerate = settled && m.turn.status === "done";
                    return (
                      <div key={i} className="msg-in">
                        {session.historySummary && session.historySummary.upto === i && i > 0 && (
                          <SummaryDivider summary={session.historySummary} />
                        )}
                        <Thread
                          messages={[m]}
                          busy={session.busy && isLast}
                          agent={session.agent}
                          nameOf={nameOf}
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
            {!pinned && !empty && (
              <Button
                size="sm"
                onClick={jumpToLatest}
                className="absolute bottom-field-gap left-1/2 -translate-x-1/2 rounded-full shadow-e2"
              >
                <ArrowDown className="size-3.5" /> Jump to latest
              </Button>
            )}
          </div>

          <div className={cn(COLUMN, "shrink-0 pt-field-gap", variant === "peek" && "px-inline pb-inline")}>
            {!empty && (
              <SuggestionsBar
                sessionId={session.store.activeId}
                recentTools={lastAssistantTools(session.messages)}
                busy={session.busy}
                onPick={session.setInput}
              />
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
              agentName={nameOf(session.agent)}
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
              pictures={session.pictures}
              addPictures={session.addPictures}
              removePicture={session.removePicture}
              onPickPrompt={session.setInput}
              compact={variant === "peek"}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Text or voice: two modes of one surface. */
function ModeSwitch({ mode, onModeChange }: { mode: TalkMode; onModeChange: (mode: TalkMode) => void }) {
  return (
    <ToggleGroup
      type="single"
      value={mode}
      onValueChange={(v) => {
        if (v) onModeChange(v as TalkMode);
      }}
      aria-label="Talk mode"
      className="rounded-xl bg-surface-sunken p-0.5"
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

/** Pinned first, then by the day they were last used. */
function grouped(conversations: Conversation[], now: number): [string, Conversation[]][] {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const groups = new Map<string, Conversation[]>();
  for (const c of conversations) {
    const at = c.updatedAt;
    const group = c.pinned
      ? "Pinned"
      : at >= today
        ? "Today"
        : at >= today - 6 * 86_400_000
          ? "This week"
          : "Earlier";
    groups.set(group, [...(groups.get(group) ?? []), c]);
  }
  return [...groups.entries()];
}

function ConversationList({ session, onOpened }: { session: TalkSession; onOpened: () => void }) {
  const all = session.store.conversations;
  const shown = sortConversations(filterConversations(all, session.convFilter));
  const query = session.convFilter.trim();
  return (
    <div className="flex h-full min-h-0 flex-col gap-inline">
      <Button
        onClick={() => {
          session.startNewChat();
          onOpened();
        }}
        className="w-full justify-start"
      >
        <Plus className="size-4" /> New chat
      </Button>
      {all.length > 1 && (
        <SearchInput
          label="Search conversations"
          value={session.convFilter}
          onChange={(e) => session.setConvFilter(e.target.value)}
          className="sm:w-full"
        />
      )}
      <div className="min-h-0 flex-1 space-y-inline overflow-y-auto">
        {shown.length === 0 && query && (
          <p className="px-row-gap text-sm text-ink-muted">No conversation has “{query}” in it.</p>
        )}
        {grouped(shown, Date.now()).map(([group, rows]) => (
          <section key={group} aria-label={group}>
            <p aria-hidden className="px-row-gap pb-1 text-xs text-ink-muted">{group}</p>
            <ul>
              {rows.map((c) => (
                <ConversationRow
                  key={c.id}
                  conversation={c}
                  active={c.id === session.store.activeId}
                  session={session}
                  onOpened={onOpened}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {/* What people wrote on Telegram, Slack and the rest. */}
      <ChannelSessions />
    </div>
  );
}

function ConversationRow({
  conversation: c,
  active,
  session,
  onOpened,
}: {
  conversation: Conversation;
  active: boolean;
  session: TalkSession;
  onOpened: () => void;
}) {
  const title = c.title || "New chat";
  const { renameConversation, togglePin, removeConversation } = session;
  return (
    <li
      className={cn(
        "group flex items-center rounded-lg transition-colors",
        active ? "bg-surface-inset" : "hover:bg-surface-sunken",
      )}
    >
      <button
        type="button"
        onClick={() => {
          session.selectConversation(c.id);
          onOpened();
        }}
        aria-current={active ? "page" : undefined}
        title={title}
        className={cn(
          "min-w-0 flex-1 truncate rounded-lg px-row-gap py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring",
          active ? "font-medium text-ink-primary" : "text-ink-secondary",
        )}
      >
        {title}
      </button>
      {renameConversation && togglePin && removeConversation && (
        <RowMenu
          title={title}
          pinned={!!c.pinned}
          onPin={() => togglePin(c.id)}
          onRename={(next) => renameConversation(c.id, next)}
          onRemove={() => removeConversation(c.id)}
        />
      )}
    </li>
  );
}

function RowMenu({
  title,
  pinned,
  onPin,
  onRename,
  onRemove,
}: {
  title: string;
  pinned: boolean;
  onPin: () => void;
  onRename: (title: string) => void;
  onRemove: () => void;
}) {
  const ui = useUI();
  async function rename() {
    const next = await ui.prompt({ title: "Rename this conversation", initial: title, confirmLabel: "Rename" });
    if (next !== null) onRename(next);
  }
  async function remove() {
    const ok = await ui.confirm({
      title: "Delete this conversation?",
      target: title,
      impact: "Its messages are removed from this browser. The runs it started stay under Runs.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (ok) onRemove();
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`More for ${title}`}
          className="mr-1 shrink-0 rounded-md p-1 text-ink-muted opacity-0 outline-none transition-opacity hover:text-ink-primary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus-ring group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
        >
          {pinned ? <Pin className="size-4" /> : <MoreHorizontal className="size-4" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onPin}>{pinned ? "Unpin" : "Pin to the top"}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void rename()}>Rename</DropdownMenuItem>
        <DropdownMenuItem className="text-status-bad" onSelect={() => void remove()}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const STARTERS = [
  "What can you help me with?",
  "What did my agents do today?",
  "Send me a short news summary every morning at 8",
].map((text) => ({ title: text, text }));

function partOfDay(hour: number): string {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The empty chat: who answers, and three ways to begin. The person's own saved prompts
 *  come first, then what the daemon remembers, then the general ones. */
function Greeting({
  agent,
  name,
  small,
  onPick,
}: {
  agent: string;
  name: string;
  small: boolean;
  onPick: (text: string) => void;
}) {
  const [starters, setStarters] = React.useState<{ title: string; text: string }[]>([]);
  React.useEffect(() => {
    let live = true;
    async function load() {
      const saved = (await getJSON("/api/prompts")).prompts ?? [];
      if (saved.length > 0) return saved;
      const known = (await getJSON("/api/suggestions")).suggestions ?? [];
      const remembered = known
        .filter((s) => s.category === "memory")
        .map((s) => ({ title: s.label, text: s.prompt }));
      return remembered.length > 0 ? remembered : STARTERS;
    }
    load()
      .catch(() => STARTERS)
      .then((found) => {
        if (live) setStarters(found.slice(0, 3));
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="pb-inline">
      <Face slug={agent || HOUSE_FACE} size={small ? 48 : 72} label={name} />
      <h2 className={cn("mt-inline font-semibold text-ink-primary", small ? "text-xl" : "text-2xl")}>
        {partOfDay(new Date().getHours())}. What can I do for you?
      </h2>
      {/* The room is held while the starters load, so the composer does not jump. */}
      <ul className="-mx-row-gap mt-inline min-h-28">
        {starters.map((p, i) => (
          <li key={`${p.title}-${i}`}>
            <button
              type="button"
              onClick={() => onPick(p.text)}
              title={p.text}
              className="max-w-full truncate rounded-lg px-row-gap py-1.5 text-left text-base text-accent outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
            >
              {p.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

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

/** Where a long thread was folded: what the agent now carries of the older half. */
function SummaryDivider({ summary }: { summary: { upto: number; text: string } }) {
  return (
    <Disclosure
      className="mb-block border-t border-line-subtle pt-field-gap"
      summary={
        <span className="font-normal text-ink-muted">
          The agent remembers the {summary.upto} older message{summary.upto === 1 ? "" : "s"} as a summary
        </span>
      }
    >
      <p className="whitespace-pre-wrap break-words px-field-gap pb-field-gap text-sm text-ink-secondary">
        {summary.text}
      </p>
    </Disclosure>
  );
}
