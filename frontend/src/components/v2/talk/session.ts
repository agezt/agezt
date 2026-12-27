// What the Talk surface needs from the chat engine.
//
// The surface lives in the shared layer, which may not import a feature
// (src/boundaries.test.ts). So it declares the shape here, and the application hands in
// the session that `useChatSession` makes.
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
  /** The row's menu. It is drawn only where all three are given. */
  renameConversation?: (id: string, title: string) => void;
  togglePin?: (id: string) => void;
  removeConversation?: (id: string) => void;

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

  // The pictures staged for the next message, as data URLs.
  pictures: string[];
  addPictures: (files: File[]) => void;
  removePicture: (index: number) => void;

  /** The briefing that replaced the older half of a long thread. */
  historySummary?: { upto: number; text: string };
}
