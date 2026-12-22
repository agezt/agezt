import { useEffect, useMemo, useState } from "react";
import { Radio, ChevronDown, ChevronRight, X, MessageCircle, Send } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { cn, fmtTime } from "@/app/utils";
import { Badge } from "@/components/ui/v2/button";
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

// ChannelSessions (M841): a "Channels" section for the Chat sidebar. Each inbound
// channel message (Telegram/Slack/…) is grouped into a per-user SESSION the owner
// can open and FOLLOW LIVE from the chat surface — the incoming messages and the
// agent's replies, updating as new traffic arrives. Read-only here (replies happen
// on the channel itself); a fully self-contained widget so the Chat view only has
// to drop it into the sidebar.
// MESSAGE_TAIL is how many of a thread's most recent messages render at once.
const MESSAGE_TAIL = 60;

export function ChannelSessions() {
  const { events } = useEvents();
  const [sessions, setSessions] = useState<ChannelSession[]>([]);
  const [imagesByCorr, setImagesByCorr] = useState<Record<string, ArtifactEntry[]>>({});
  const [open, setOpen] = useState(true);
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
    <div className="mt-2 shrink-0 border-t border-line-default pt-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-normal text-ink-muted hover:text-ink-primary"
      >
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        <Radio className="size-3" /> Channels
        <span className="ml-auto rounded-full bg-surface-sunken px-1.5 text-xs">{sessions.length}</span>
      </button>
      {open && (
        <div className="mt-1 max-h-44 space-y-0.5 overflow-auto">
          {sessions.map((s) => (
            <button
              key={s.key}
              onClick={() => setSelectedKey(s.key)}
              className="flex w-full flex-col items-start gap-0.5 rounded-md border border-transparent px-2 py-1 text-left hover:border-line-default hover:bg-surface-sunken/60"
              title={`${s.channelKind} · ${s.sender || s.channelId}`}
            >
              <span className="flex w-full items-center gap-1.5">
                <MessageCircle className="size-3 shrink-0 text-accent" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{s.title}</span>
                <span className="shrink-0 text-[9px] uppercase text-ink-muted">{s.channelKind}</span>
              </span>
              <span className="w-full truncate pl-4 text-xs text-ink-muted">{lastSnippet(s)}</span>
            </button>
          ))}
        </div>
      )}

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
      ui.toast(`Sent to ${session.title} on ${session.channelKind}`, "success");
      onSent();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-default bg-surface-raised shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line-default px-4 py-2.5">
          <Radio className="size-4 text-accent" />
          <span className="text-sm font-semibold">{session.title}</span>
          <Badge tone="neutral">{session.channelKind}</Badge>
          <span className="inline-flex items-center gap-1 text-[11px] text-status-good">
            <span className="size-1.5 animate-pulse rounded-full bg-status-good" /> following live
          </span>
          <button onClick={onClose} className="ml-auto text-ink-muted hover:text-ink-primary" aria-label="Close session">
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-auto bg-surface-sunken/30 p-3">
          {olderCount > 0 && (
            <button
              onClick={() => setTail((t) => t + MESSAGE_TAIL)}
              className="mx-auto block rounded-full border border-line-default px-3 py-1 text-xs text-ink-muted transition-colors hover:border-accent hover:text-ink-primary"
            >
              Load {Math.min(MESSAGE_TAIL, olderCount)} earlier message{Math.min(MESSAGE_TAIL, olderCount) === 1 ? "" : "s"} ({olderCount} older)
            </button>
          )}
          {shownMessages.map((m, i) => {
            const out = m.direction === "out";
            return (
              <div key={i} className={cn("flex", out ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[80%] rounded-xl px-3 py-1.5 text-sm",
                    out ? "bg-accent/15 text-ink-primary" : "bg-surface-raised border border-line-default",
                  )}
                >
                  {!out && m.sender && <div className="mb-0.5 text-xs font-semibold text-ink-muted">{m.sender}</div>}
                  <Markdown source={m.text || ""} className="text-sm" />
                  <div className="mt-0.5 text-right text-[9px] text-ink-muted opacity-70">{fmtTime(m.ts_unix_ms)}</div>
                </div>
              </div>
            );
          })}
          {images.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-line-default/60 pt-2">
              {images.map((e) => (
                <div key={e.id} title={e.caption || e.name || "image"} className="block size-16 overflow-hidden rounded-md border border-line-default bg-surface-sunken">
                  <BlobArtifact entry={e} kind="image" alt={e.caption || "image"} className="size-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-end gap-2 border-t border-line-default px-3 py-2">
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
            placeholder={`Reply on ${session.channelKind} to ${to}…`}
            aria-label="Reply"
            className="min-h-8 flex-1 resize-none rounded-md border border-line-default bg-surface-sunken px-2 py-1.5 text-sm outline-none focus-visible:border-accent"
          />
          <button
            onClick={() => void send()}
            disabled={sending || reply.trim() === ""}
            className="inline-flex h-8 items-center gap-1 rounded-md bg-accent px-3 text-sm text-ink-inverted disabled:opacity-50"
          >
            <Send className="size-3.5" /> Send
          </button>
        </div>
      </div>
    </div>
  );
}
