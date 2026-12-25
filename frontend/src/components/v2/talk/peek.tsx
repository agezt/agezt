// The chat beside the page: the same conversation as the Chat page, in a narrow column.
//
// It is docked, not laid over: opening it makes the page narrower, and nothing the person
// reads is covered. On a phone there is no room for two, so there it covers the page.
// `DockedDialog` is a dialog that does not hold the focus: Escape closes it, and the focus
// goes back to the button that opened it.
import { Mic, Plus, X } from "lucide-react";
import { Face } from "@/components/Face";
import { Button } from "@/components/ui/v2/button";
import { DialogTitle, DockedDialog, DockedDialogContent } from "@/components/ui/v2/dialog";
import { HOUSE_FACE, useAgentNames } from "./names";
import { TalkSurface } from "./surface";
import type { TalkMode } from "./routing";
import type { TalkSession } from "./session";

export function ChatPeek({
  open,
  onOpenChange,
  session,
  onModeChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: TalkSession;
  /** The page's mode. The peek itself is always text: voice has its own page. */
  mode?: TalkMode;
  onModeChange?: (mode: TalkMode) => void;
}) {
  return (
    <DockedDialog open={open} onOpenChange={onOpenChange}>
      <DockedDialogContent
        className="w-full max-w-sm shrink-0 bg-surface-canvas max-sm:fixed max-sm:inset-0 max-sm:z-40 max-sm:max-w-none max-sm:border-0 lg:w-96"
        data-testid="chat-peek"
      >
        <PeekHeader session={session} onClose={() => onOpenChange(false)} onVoice={onModeChange && (() => onModeChange("voice"))} />
        <div className="min-h-0 flex-1">
          <TalkSurface session={session} variant="peek" />
        </div>
      </DockedDialogContent>
    </DockedDialog>
  );
}

function PeekHeader({
  session,
  onClose,
  onVoice,
}: {
  session: TalkSession;
  onClose: () => void;
  onVoice?: () => void;
}) {
  const nameOf = useAgentNames();
  return (
    <div className="flex items-center gap-1 px-inline py-row-gap">
      <Face slug={session.agent || HOUSE_FACE} mood={session.busy ? "working" : "idle"} size={28} />
      <DialogTitle className="ml-1 min-w-0 flex-1 truncate text-base">
        <span className="sr-only">Chat with </span>
        {nameOf(session.agent)}
      </DialogTitle>
      <Button variant="ghost" size="icon" onClick={session.startNewChat} aria-label="Start a new chat" title="Start a new chat">
        <Plus />
      </Button>
      {onVoice && (
        <Button variant="ghost" size="icon" onClick={onVoice} aria-label="Talk by voice" title="Talk by voice">
          <Mic />
        </Button>
      )}
      <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close the chat" title="Close the chat">
        <X />
      </Button>
    </div>
  );
}
