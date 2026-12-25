// Voice: talk instead of writing. It listens until you pause, runs the agent, and says the
// answer as it comes; it stops the moment you talk over it. The loop itself is in
// lib/voiceSession. Here are its face, what was said, and the few things to choose.
import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { Page } from "@/components/ui/v2/page";
import { Button } from "@/components/ui/v2/button";
import { Label, Switch } from "@/components/ui/v2/controls";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/v2/dialog";
import { Face } from "@/components/Face";
import { useUI } from "@/components/feedback";
import { getJSON } from "@/app/api";
import { cn } from "@/app/utils";
import type { FaceMood } from "@/lib/agent";
import { useConsoleName } from "@/lib/brand";
import { VoiceSession, createBrowserVoiceIO, type VoiceState } from "@/features/voice/lib/voiceSession";
import { getVoiceReadiness, type VoiceReadiness } from "@/features/voice/lib/voiceStatus";
import { VoiceSetup } from "@/features/voice/components/VoiceSetup";

const WAKE_KEY = "agezt.voice.wake";
const AGENT_KEY = "agezt.voice.agent";
const WAKE_WORDS = ["agezt", "jarvis"];
/** The console's own assistant has no agent record; this is what its face is drawn from. */
const HOUSE_FACE = "agezt";

type Line = { role: "you" | "agezt"; text: string };

const STATE: Record<VoiceState, { label: string; mood: FaceMood }> = {
  idle: { label: "Idle", mood: "idle" },
  waking: { label: `Listening for "${WAKE_WORDS[0]}"…`, mood: "asleep" },
  listening: { label: "Listening…", mood: "asking" },
  thinking: { label: "Thinking…", mood: "working" },
  speaking: { label: "Speaking…", mood: "idle" },
};

/** What stands in the way of being heard, or nothing. `undefined` is "not read yet" and
 *  `null` is "could not be read". */
function hearing(r: VoiceReadiness | null | undefined): string {
  if (r === undefined) return "Checking whether I can hear you…";
  if (r === null) return "Could not read whether voice is ready.";
  if (!r.browserInput) return "This browser cannot use the microphone.";
  return r.serverSTT ? "" : "Hearing is not set up yet.";
}

function speaking(r: VoiceReadiness | null | undefined): string {
  if (!r) return "";
  if (r.serverTTS) return "Answers come in a natural voice.";
  return r.browserTTS ? "Answers come in the browser's own voice." : "Answers come in writing only.";
}

export function Voice() {
  const ui = useUI();
  const { name: house } = useConsoleName();
  const [on, setOn] = useState(false);
  const [state, setState] = useState<VoiceState>("idle");
  const [level, setLevel] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [wake, setWake] = useState<boolean>(() => localStorage.getItem(WAKE_KEY) === "1");
  const [agents, setAgents] = useState<{ slug: string; name?: string }[]>([]);
  const [agent, setAgent] = useState<string>(() => localStorage.getItem(AGENT_KEY) || "");
  const [setupOpen, setSetupOpen] = useState(false);
  const [readiness, setReadiness] = useState<VoiceReadiness | null>();
  const sessionRef = useRef<VoiceSession | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    getJSON("/api/agents")
      .then((r) => setAgents((r.profiles ?? []).filter((p) => p.enabled !== false).map((p) => ({ slug: p.slug, name: p.name }))))
      .catch(() => {});
    getVoiceReadiness().then(setReadiness).catch(() => setReadiness(null));
  }, []);

  useEffect(() => localStorage.setItem(WAKE_KEY, wake ? "1" : "0"), [wake]);
  useEffect(() => localStorage.setItem(AGENT_KEY, agent), [agent]);

  // Auto-scroll the transcript as it grows.
  useEffect(() => {
    const el = scrollRef.current;
    el?.scrollTo?.({ top: el.scrollHeight, behavior: "smooth" });
  }, [lines]);

  // Tear the session down on unmount so the mic is released.
  useEffect(() => () => sessionRef.current?.stop(), []);

  function startSession() {
    if (!readiness?.canListen) {
      setSetupOpen(true);
      ui.toast(
        readiness && !readiness.browserInput
          ? "This browser cannot use the microphone"
          : "To be heard, choose who turns your speech into text first",
        "info",
      );
      return;
    }
    const io = createBrowserVoiceIO({ agent: agent || undefined });
    const session = new VoiceSession(
      io,
      {
        onState: setState,
        onLevel: setLevel,
        onUserText: (text) => setLines((ls) => [...ls, { role: "you", text }]),
        onAnswerDelta: (text) =>
          setLines((ls) => {
            const last = ls[ls.length - 1];
            if (last && last.role === "agezt") return [...ls.slice(0, -1), { ...last, text: last.text + text }];
            return [...ls, { role: "agezt", text }];
          }),
        onError: (msg) => {
          ui.toast(msg, "error");
          stopSession();
        },
      },
      { wakeWords: wake ? WAKE_WORDS : [], agent: agent || undefined },
    );
    sessionRef.current = session;
    session.start();
    setOn(true);
  }

  function stopSession() {
    sessionRef.current?.stop();
    sessionRef.current = null;
    setOn(false);
    setState("idle");
    setLevel(0);
  }

  const now = STATE[state];
  // The face leans in with the voice it hears.
  const scale = on ? 1 + Math.min(level * 1.2, 0.25) : 1;
  const face = agent || HOUSE_FACE;
  const answers = [{ slug: "", name: house }, ...agents];

  return (
    <Page
      title="Voice"
      description="A hands-free conversation. Talk over it at any time, and it listens."
      actions={
        <Button variant="ghost" onClick={() => setSetupOpen(true)}>
          Voice setup
        </Button>
      }
      className="gap-section"
    >
      <section aria-label="Conversation by voice" className="flex flex-col items-center gap-inline pt-block text-center">
        <span className="transition-transform duration-100 ease-out motion-reduce:transform-none" style={{ transform: `scale(${scale})` }}>
          <Face slug={face} mood={now.mood} size={168} />
        </span>
        <p role="status" className="mt-field-gap font-display text-xl font-semibold text-ink-primary">
          {on ? now.label : "Talk with me"}
        </p>
        {on ? (
          <Button variant="danger" onClick={stopSession}>
            <Square className="size-4" /> Stop
          </Button>
        ) : (
          <Button variant="primary" onClick={startSession} disabled={readiness === undefined}>
            <Mic className="size-4" />
            {readiness === undefined ? "Checking voice…" : readiness?.canListen ? "Start talking" : "Set up hearing"}
          </Button>
        )}
        <p className="text-sm text-ink-muted">
          {hearing(readiness)} {speaking(readiness)}
        </p>
      </section>

      {lines.length > 0 && (
        <div ref={scrollRef} className="mx-auto max-h-96 w-full max-w-[40rem] space-y-block overflow-y-auto">
          {lines.map((l, i) =>
            l.role === "you" ? (
              <p key={i} className="ml-auto w-fit max-w-[85%] break-words rounded-2xl rounded-br-md bg-surface-inset px-block py-row-gap text-base text-ink-primary">
                {l.text}
              </p>
            ) : (
              <div key={i} className="flex gap-inline">
                <Face slug={face} size={32} />
                <p className="min-w-0 flex-1 break-words pt-1 text-base text-ink-primary">{l.text}</p>
              </div>
            ),
          )}
        </div>
      )}

      <section aria-label="Choices" className="mx-auto grid w-full max-w-[40rem] gap-block">
        <div>
          <p className="text-sm font-semibold text-ink-primary">Who answers</p>
          <div className="mt-field-gap flex flex-wrap gap-field-gap" role="group" aria-label="Voice agent">
            {answers.map((a) => (
              <button
                key={a.slug}
                type="button"
                aria-pressed={agent === a.slug}
                disabled={on}
                onClick={() => setAgent(a.slug)}
                className={cn(
                  "inline-flex h-9 max-w-full items-center gap-field-gap rounded-full border pl-1 pr-inline text-sm outline-none transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-focus-ring",
                  agent === a.slug
                    ? "border-accent bg-accent/10 font-medium text-ink-primary"
                    : "border-line-default text-ink-secondary hover:bg-surface-sunken",
                )}
              >
                <Face slug={a.slug || HOUSE_FACE} size={26} />
                <span className="truncate">{a.name || a.slug}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-block">
          <Label htmlFor="voice-wake" className="text-sm">
            Wait for its name
            <span className="block font-normal text-ink-muted">Each turn starts when you say “{WAKE_WORDS[0]}” or “{WAKE_WORDS[1]}”.</span>
          </Label>
          <Switch id="voice-wake" checked={wake} onCheckedChange={setWake} />
        </div>
      </section>

      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent size="lg" hideClose aria-describedby={undefined}>
          <DialogHeader className="items-center">
            <DialogTitle className="flex-1">Voice setup</DialogTitle>
            <Button size="icon" variant="ghost" onClick={() => setSetupOpen(false)} aria-label="Close Voice setup">
              <X />
            </Button>
          </DialogHeader>
          <DialogBody>
            <VoiceSetup />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
