import { useEffect, useMemo, useState } from "react";
import { ArrowUp } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { cn, fmtWhen } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/v2/dialog";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Markdown } from "@/components/Markdown";
import { useUI } from "@/components/feedback";
import { BlobArtifact } from "@/components/BlobArtifact";
import { type ArtifactEntry } from "@/lib/artifacts";
import {
  sessionsFromInboxThreads,
  lastSnippet,
  type ChannelSession,
  type InboxThread,
} from "@/lib/channelSessions";

// What people wrote on Telegram, Slack and the other channels, one conversation per
// person, under the console's own conversations. Opening one follows it live, and an
// answer written here goes out on that channel.

/** "telegram" as a person writes it. */
const channelName = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);

// MESSAGE_TAIL is how many of a thread's most recent messages render at once.
const MESSAGE_TAIL = 60;

export function ChannelSessions() {
  const { events } = useEvents();
  const [sessions, setSessions] = useState<ChannelSession[]>([]);
  const [imagesByCorr, setImagesByCorr] = useState<Record<string, ArtifactEntry[]>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  async function reload() {
    try {
      const d = await getJSON("/api/inbox", { limit: "100" });
      setSessions(sessionsFromInboxThreads(d.threads?.filter((t) => t != null) ?? []));
    } catch {
      // Non-fatal: the section just stays empty if the inbox isn't reachable.
    }
    try {
      // Inbound images, bucketed by correlation, so a session can show them inline.
      const imgs = await getJSON("/api/artifacts", { kind: "image" });
      const byCorr: Record<string, ArtifactEntry[]> = {};
      for (const e of imgs.entries || []) {
        if (e.corr) (byCorr[e.corr] ||= []).push(e);
      }
      setImagesByCorr(byCorr);
    } catch {
      /* images are a nicety */
    }
  }

  useEffect(() => {
    reload();
  }, []);

  // Live-refresh when channel traffic arrives (same nudge the Inbox uses).
  const head = events[0]?.kind || "";
  useEffect(() => {
    if (head.startsWith("channel.")) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [head, events[0]?.id]);

  const selected = useMemo(
    () => sessions.find((s) => s.key === selectedKey) ?? null,
    [sessions, selectedKey],
  );

  if (sessions.length === 0) return null;

  return (
    <div className="shrink-0">
      <Disclosure
        defaultOpen
        summary="From your channels"
        summaryClassName="px-row-gap text-xs font-normal text-ink-muted"
      >
        <ul className="max-h-44 overflow-auto">
          {sessions.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => setSelectedKey(s.key)}
                className="w-full rounded-lg px-row-gap py-1.5 text-left outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
              >
                <span className="flex items-baseline gap-field-gap">
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-secondary">{s.title}</span>
                  <span className="shrink-0 text-xs text-ink-muted">{channelName(s.channelKind)}</span>
                </span>
                <span className="block truncate text-xs text-ink-muted">{lastSnippet(s)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Disclosure>

      {selected && (
        <SessionPane
          session={selected}
          images={selected.correlationIds.flatMap((c) => imagesByCorr[c] || [])}
          onClose={() => setSelectedKey(null)}
          onSent={reload}
        />
      )}
    </div>
  );
}

function SessionPane({
  session,
  images,
  onClose,
  onSent,
}: {
  session: ChannelSession;
  images: ArtifactEntry[];
  onClose: () => void;
  onSent: () => void;
}) {
  // A channel thread is unbounded — a long-running Telegram chat is thousands of
  // messages, and rendering all of them walls the pane. Show the most recent
  // slice (what a chat is actually read from) and let the operator walk back.
  const [tail, setTail] = useState(MESSAGE_TAIL);
  const shownMessages = session.messages.slice(Math.max(0, session.messages.length - tail));
  const olderCount = session.messages.length - shownMessages.length;
  const ui = useUI();
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  // Reply target: the chat/room id, falling back to the sender for 1:1 channels.
  const to = session.channelId || session.sender;

  async function send() {
    const text = reply.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await postJSON("/api/send", { channel: session.channelKind, to, text });
      setReply("");
      ui.toast(`Sent to ${session.title} on ${channelName(session.channelKind)}`, "success");
      onSent();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSending(false);
    }
  }

  const channel = channelName(session.channelKind);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="min-w-0 pr-8">
            <DialogTitle className="truncate">{session.title}</DialogTitle>
            <DialogDescription>On {channel}. New messages show up here as they come.</DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-row-gap overflow-auto px-gutter py-inline">
          {olderCount > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setTail((t) => t + MESSAGE_TAIL)} className="mx-auto flex">
              Show {Math.min(MESSAGE_TAIL, olderCount)} of {olderCount} earlier messages
            </Button>
          )}
          {shownMessages.map((m, i) => {
            const out = m.direction === "out";
            return (
              <div key={i} className={cn("max-w-[85%]", out && "ml-auto")}>
                <div className={cn("rounded-2xl px-inline py-field-gap", out ? "rounded-br-md bg-accent/10" : "rounded-bl-md bg-surface-inset")}>
                  <Markdown source={m.text || ""} className="text-sm text-ink-primary [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
                </div>
                <p className={cn("mt-0.5 px-1 text-xs text-ink-muted", out && "text-right")}>
                  {!out && m.sender ? `${m.sender}, ` : ""}
                  {fmtWhen(m.ts_unix_ms)}
                </p>
              </div>
            );
          })}
          {images.length > 0 && (
            <div className="flex flex-wrap gap-field-gap pt-field-gap">
              {images.map((e) => (
                <div key={e.id} title={e.caption || e.name || "image"} className="size-16 overflow-hidden rounded-lg bg-surface-sunken">
                  <BlobArtifact entry={e} kind="image" alt={e.caption || "image"} className="size-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-gutter pb-gutter pt-field-gap">
          <div className="flex items-end gap-field-gap rounded-2xl border border-line-control bg-surface-raised p-field-gap focus-within:ring-2 focus-within:ring-focus-ring">
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={1}
              placeholder={`Answer on ${channel}`}
              aria-label="Reply"
              className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent px-field-gap py-1.5 text-base text-ink-primary outline-none placeholder:text-ink-muted"
            />
            <Button
              variant="primary"
              size="icon"
              className="rounded-xl"
              onClick={() => void send()}
              disabled={sending || reply.trim() === ""}
              aria-label="Send"
              title="Send"
            >
              <ArrowUp />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
