// The mailbox half of the Wiring tab: write to the agent, write as the agent, and what was
// said, with the run each message woke. It makes its own writes because only it knows which
// message is answered; then it asks the shell to read again.
import { useMemo, useState } from "react";
import { ArrowUpRight, Zap } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn, clip } from "@/app/utils";
import { Face } from "@/components/Face";
import { Badge, Button, ButtonLink } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Input } from "@/components/ui/v2/input";
import { LoadingState, Section } from "@/components/ui/v2/page";
import { plain, whenPast } from "@/components/v2/fleet/words";
import { useUI } from "@/components/feedback";
import { openIncident } from "@/lib/incidentnav";
import {
  escalationCausalityLineage,
  mailboxWakeFor,
  type AgentEscalation,
  type EscalationCausalityLineage,
  type MailboxWakeRef,
} from "@/lib/agentdetail";
import { type BoardMessage } from "@/lib/agentdetailshared";
import {
  agentInboxPrioritySummary,
  messageAckedByLabel,
  waitingForAgent,
} from "@/lib/agentdetailcomms";

/** The message list is windowed the same way the memory and skill lists are. */
const MESSAGE_ROW_WINDOW = 60;

/** The two composers' topic falls back to the daemon's own default. */
const DEFAULT_TOPIC = "dm";

/**
 * The causality lineage of one escalation message.
 *
 * It is rendered twice by the list — for a delegated message and for a doctor
 * one — because both are "this message caused a run"; the caller decides which
 * origin it is looking at and this component only draws the chain. Every hop
 * that has an id is a hand-off: the wake run opens in Activity, and the root,
 * parent and current incident open on the Incident page.
 */
function CommsCausalityLineage({
  slug,
  lineage,
  onFocusRun,
}: {
  slug: string;
  lineage: EscalationCausalityLineage;
  onFocusRun: (correlationId: string | undefined) => void;
}) {
  if (!lineage.origin) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-inline gap-y-1 text-xs">
      <span
        className={cn(
          "inline-flex items-center gap-field-gap",
          lineage.origin === "delegated" ? "text-accent" : "text-ink-muted",
        )}
        title={`This escalation message woke ${slug}`}
      >
        <Zap className="size-3" />
        {lineage.label}
      </span>
      {lineage.wakeCorrelationId && (
        <button
          type="button"
          onClick={() => onFocusRun(lineage.wakeCorrelationId)}
          className="font-mono text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          title="Open the run this escalation woke in Activity"
        >
          run {clip(lineage.wakeCorrelationId, 24)}
        </button>
      )}
      {lineage.rootIncidentId && (
        <button
          type="button"
          onClick={() => openIncident(lineage.rootIncidentId!)}
          className="font-mono text-ink-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          title={
            lineage.rootAgent
              ? `Open the root incident (root ${lineage.rootAgent})`
              : "Open the root incident"
          }
        >
          root {clip(lineage.rootIncidentId, 18)}
        </button>
      )}
      {lineage.parentIncidentId &&
        lineage.parentIncidentId !== lineage.rootIncidentId &&
        lineage.parentIncidentId !== lineage.incidentId && (
          <button
            type="button"
            onClick={() => openIncident(lineage.parentIncidentId!)}
            className="font-mono text-ink-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            title="Open the parent (delegation hop) incident"
          >
            parent {clip(lineage.parentIncidentId, 18)}
          </button>
        )}
      {lineage.incidentId && lineage.incidentId !== lineage.rootIncidentId && (
        <button
          type="button"
          onClick={() => openIncident(lineage.incidentId!)}
          className="font-mono text-ink-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          title="Open this agent's incident"
        >
          incident {clip(lineage.incidentId, 18)}
        </button>
      )}
      {lineage.nextOwner && <span className="text-ink-muted">next: {lineage.nextOwner}</span>}
    </span>
  );
}

export function WiringComms({
  slug,
  messages,
  escalations,
  wokeMessages,
  onFocusRun,
  onChanged,
}: {
  slug: string;
  messages: BoardMessage[] | null;
  escalations: AgentEscalation[] | null;
  wokeMessages?: Record<string, MailboxWakeRef>;
  onFocusRun: (correlationId: string | undefined) => void;
  onChanged: () => void;
}) {
  const ui = useUI();
  const [topic, setTopic] = useState(DEFAULT_TOPIC);
  const [text, setText] = useState("");
  const [outTo, setOutTo] = useState("");
  const [outTopic, setOutTopic] = useState(DEFAULT_TOPIC);
  const [outText, setOutText] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);

  const loadedMessages = messages || [];
  const waiting = waitingForAgent(loadedMessages, slug);
  const inboxPriority = agentInboxPrioritySummary(loadedMessages, slug);
  const escalationByMessage = useMemo(
    () =>
      new Map(
        (escalations || [])
          .filter((row) => row.message_id)
          .map((row) => [String(row.message_id), row] as const),
      ),
    [escalations],
  );

  if (!messages) return <LoadingState label="the mailbox" />;

  async function send() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await postJSON("/api/board/send", {
        from: "operator",
        to: slug,
        topic: topic.trim() || DEFAULT_TOPIC,
        text: body,
      });
      setText("");
      ui.toast(`message sent to ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function sendAsAgent() {
    const body = outText.trim();
    const target = outTo.trim();
    if (!body || !target) return;
    setBusy(true);
    try {
      await postJSON("/api/board/send", {
        from: slug,
        to: target,
        topic: outTopic.trim() || DEFAULT_TOPIC,
        text: body,
      });
      setOutText("");
      ui.toast(`message sent from ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function ack(id: string) {
    setBusy(true);
    try {
      await postJSON("/api/board/ack", { id, by: slug });
      ui.toast(`message acknowledged for ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function reply(id: string) {
    const body = replyText.trim();
    if (!body) return;
    setBusy(true);
    try {
      await postJSON("/api/board/send", { from: slug, reply_to: id, text: body });
      setReplyTo("");
      setReplyText("");
      ui.toast(`reply sent as ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  const enter = (run: () => Promise<void>) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) void run();
  };

  return (
    <Section
      title="Messages"
      aside={
        <ButtonLink size="sm" href={`#board?agent=${encodeURIComponent(slug)}`}>
          Open board <ArrowUpRight className="size-3.5" />
        </ButtonLink>
      }
    >
      <p className="-mt-field-gap text-sm text-ink-muted">
        {plain(inboxPriority.label)}
        {inboxPriority.detail && inboxPriority.detail !== inboxPriority.label ? `. ${plain(inboxPriority.detail)}` : ""}
      </p>

      <div className="flex flex-col gap-field-gap sm:flex-row">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={enter(send)}
          aria-label="Mailbox message"
          placeholder="Write to this agent"
          className="min-w-0 sm:flex-1"
        />
        <Input value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Mailbox topic" placeholder="Topic" className="sm:w-32" />
        <Button onClick={send} disabled={busy || !text.trim()}>
          Send
        </Button>
      </div>

      {loadedMessages.length === 0 ? (
        <p className="text-sm text-ink-muted">No messages yet. What it sends and gets is listed here.</p>
      ) : (
        <ul className="divide-y divide-line-subtle">
          {loadedMessages.slice(0, MESSAGE_ROW_WINDOW).map((m, i) => {
            const outbound = m.from === slug;
            const waitingHere = waiting.some((w) => w.id === m.id);
            const escalation = m.id ? escalationByMessage.get(m.id) : undefined;
            const woke = mailboxWakeFor(wokeMessages, m.id);
            const seenBy = messageAckedByLabel(m);
            const other = outbound ? m.to : m.from;
            const facts = [
              m.topic && m.topic !== DEFAULT_TOPIC && `about ${m.topic}`,
              m.reply_to && "an answer",
              seenBy && `seen by ${seenBy}`,
              m.ts_unix_ms && whenPast(m.ts_unix_ms),
            ].filter(Boolean);
            return (
              <li key={m.id || i} className="flex flex-wrap items-start gap-inline py-inline sm:flex-nowrap">
                <Face slug={m.from || "nobody"} muted={!m.from || m.from === "operator"} size={28} />
                <div className="min-w-0 flex-1 basis-3/4 sm:basis-0">
                  <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1 text-sm text-ink-primary">
                    <span className="font-medium">
                      {outbound ? `To ${!other || other === "*" ? "everyone" : other}` : `From ${other === "operator" ? "you" : other || "unknown"}${m.to === "*" ? ", to everyone" : ""}`}
                    </span>
                    {m.help && <Badge tone="warn">Asks for help</Badge>}
                    {waitingHere && <Badge tone="warn">Waiting</Badge>}
                  </p>
                  {m.text && <p className="whitespace-pre-wrap break-words text-sm text-ink-secondary">{clip(m.text, 280)}</p>}
                  <p className="text-xs text-ink-muted">{plain(facts.join(", "))}</p>
                  {woke && (
                    <p className="text-xs text-ink-muted" title={woke.correlation_id ? `Run ${woke.correlation_id}` : undefined}>
                      This message woke the agent
                    </p>
                  )}
                  {(escalation?.origin_kind === "doctor" || escalation?.origin_kind === "delegated") && (
                    <CommsCausalityLineage slug={slug} lineage={escalationCausalityLineage(escalation)} onFocusRun={onFocusRun} />
                  )}
                  {m.id && replyTo === m.id && (
                    <div className="mt-field-gap flex flex-col gap-field-gap sm:flex-row">
                      <Input
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        onKeyDown={enter(() => reply(m.id || ""))}
                        aria-label={`Reply to ${m.id}`}
                        placeholder={`Answer as ${slug}`}
                        className="min-w-0 sm:flex-1"
                      />
                      <Button disabled={busy || !replyText.trim()} onClick={() => reply(m.id || "")}>
                        Send reply
                      </Button>
                    </div>
                  )}
                </div>
                {waitingHere && (
                  <span className="ml-8 flex shrink-0 items-center gap-field-gap sm:ml-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || !m.id}
                      title={`Reply as ${slug}`}
                      onClick={() => {
                        setReplyTo(replyTo === m.id ? "" : m.id || "");
                        setReplyText("");
                      }}
                    >
                      Reply
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || !m.id}
                      title={`Acknowledge for ${slug}`}
                      onClick={() => m.id && ack(m.id)}
                    >
                      Mark as seen
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Disclosure summary="Send a message as this agent" summaryClassName="-ml-1.5 w-fit text-ink-muted">
        <div className="grid gap-field-gap pt-field-gap sm:grid-cols-[10rem_10rem_minmax(0,1fr)_auto]">
          <Input value={outTo} onChange={(e) => setOutTo(e.target.value)} aria-label="Agent outbox recipient" placeholder="To an agent, or *" />
          <Input value={outTopic} onChange={(e) => setOutTopic(e.target.value)} aria-label="Agent outbox topic" placeholder="Topic" />
          <Input
            value={outText}
            onChange={(e) => setOutText(e.target.value)}
            onKeyDown={enter(sendAsAgent)}
            aria-label="Agent outbox message"
            placeholder={`From ${slug}`}
          />
          <Button onClick={sendAsAgent} disabled={busy || !outTo.trim() || !outText.trim()}>
            Send as agent
          </Button>
        </div>
      </Disclosure>
    </Section>
  );
}
