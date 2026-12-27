import { useEffect, useRef, useState } from "react";
import { buildContext, type AttachRef } from "@/lib/attach";
import { stopSpeech } from "@/lib/tts";
import { MAX_PICTURES, readPicture } from "@/lib/pictures";
import { useUI } from "@/components/feedback";

interface UseComposerParams {
  busy: boolean;
  enqueue: (text: string, images?: string[]) => void;
  send: (intent: string, context?: string, images?: string[]) => void;
  setPinned: (value: boolean) => void;
}

export function useComposer({ busy, enqueue, send, setPinned }: UseComposerParams) {
  const [input, setInput] = useState("");
  // Attachments staged for the next message: existing skills/memories/runs to
  // hand the agent as context. Cleared once the message is sent.
  const [attached, setAttached] = useState<AttachRef[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pictures, setPictures] = useState<string[]>([]);
  const { toast } = useUI();
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Grow the composer with its content (up to max-h-40 = 160px), then scroll.
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  // Submit the composer: pin to bottom, clear the box, hand the intent to the
  // engine with any attached context (skills/memories/runs) prepended. While a
  // run is in flight, Enter instead QUEUES the message (M962) — it auto-sends
  // when the current run finishes; Steer/BTW are the explicit interrupt buttons.
  function doSend() {
    const t = input.trim() || (pictures.length ? "What is in this picture?" : "");
    if (!t) return;
    setPictures([]);
    if (busy) {
      enqueue(t, pictures);
      setInput("");
      return;
    }
    stopSpeech(); // a new turn interrupts server or browser speech
    setPinned(true);
    setInput("");
    const ctx = buildContext(attached);
    setAttached([]);
    send(t, ctx, pictures);
  }

  function addAttachment(ref: AttachRef) {
    setAttached((prev) => (prev.some((r) => r.id === ref.id) ? prev : [...prev, ref]));
  }

  function removeAttachment(id: string) {
    setAttached((prev) => prev.filter((r) => r.id !== id));
  }

  async function addPictures(files: File[]) {
    if (pictures.length + files.length > MAX_PICTURES) toast(`A message takes ${MAX_PICTURES} pictures at most.`, "error");
    for (const file of files.slice(0, MAX_PICTURES)) {
      try {
        const url = await readPicture(file);
        setPictures((prev) => (prev.length < MAX_PICTURES ? [...prev, url] : prev));
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }
  }

  function removePicture(index: number) {
    setPictures((prev) => prev.filter((_, i) => i !== index));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter inserts a newline (ChatGPT/Claude convention).
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      doSend();
    }
  }

  return {
    input,
    setInput,
    attached,
    attachOpen,
    setAttachOpen,
    taRef,
    doSend,
    addAttachment,
    removeAttachment,
    pictures,
    addPictures,
    removePicture,
    onKeyDown,
  };
}
