// The Talk session — the shape the V2 Talk surface consumes.
//
// WHY THIS EXISTS
//
// The frontend has TWO boundary rules (src/boundaries.test.ts):
//
//   R1  a feature does not reach into another feature;
//   R2  the shared layer does not reach up into a feature — `components/` and
//       `lib/` must not import `features/`.
//
// The V2 Talk surface lives in the shared layer (`components/v2/talk/`), so it
// may NOT import the chat feature's session hook. If it did, the design
// system would know about a feature — and the rule exists precisely because
// that is how a design system turns into a dependency graph.
//
// So the surface declares the shape it needs, and the application supplies it.
// This file is that declaration: a structural interface, not a re-export.
//
// The chat engine itself is unchanged — the same store, the same queue, the
// same steering. Only the WIRING moved.
import type { Conversation, Msg } from "@/lib/conversations";
import type { QueuedMsg } from "@/lib/queue";
import type { AttachRef } from "@/lib/attach";

/** The conversation list the surface draws, and the active one. */
interface TalkStore {
  conversations: Conversation[];
  activeId: string;
}

/** Everything the Talk surface needs from the chat engine. */
export interface TalkSession {
  // The store: the conversations and which one is active.
  store: TalkStore;
  messages: Msg[];
  busy: boolean;

  // The three per-conversation overrides.
  model: string;
  setModel: (v: string) => void;
  agent: string;
  setAgent: (v: string) => void;
  executionProfile: string;
  setExecutionProfile: (v: string) => void;
  /** The daemon's default model — what the model picker shows when unset. */
  activeModel?: string;
  /** The per-thread identity override. */
  conversationPersona: string;
  setConversationPersona: (v: string) => void;

  // The turn controls.
  retry: () => void;
  continueRun: () => void;
  editAndResend: (index: number, text: string) => void;
  stop: () => void;

  // The composer.
  input: string;
  setInput: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  doSend: () => void;

  // The conversation list.
  convFilter: string;
  setConvFilter: (v: string) => void;
  startNewChat: () => void;
  selectConversation: (id: string) => void;

  // The pending follow-ups.
  queue: QueuedMsg[];
  removeQueued: (id: string) => void;
  reorderQueued: (id: string, dir: -1 | 1) => void;
  clearQueue: () => void;
  sendQueuedNow: () => void;

  // The attachments staged for the next message.
  attached: AttachRef[];
  attachOpen: boolean;
  setAttachOpen: (v: boolean) => void;
  addAttachment: (ref: AttachRef) => void;
  removeAttachment: (id: string) => void;

  /** The briefing that replaced the older half of a long thread. */
  historySummary?: { upto: number; text: string };
}
