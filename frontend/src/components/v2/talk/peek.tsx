// V2 chat peek — the docked companion column.
//
// WHY THIS EXISTS
//
// The console had a floating chat launcher: a round button in the bottom-right
// corner that expanded into a 22rem panel ON TOP of the page. Whatever the
// operator was reading got covered, and the panel had no place in the layout
// — it was a `position: fixed` box with a z-index.
//
// O3 settled it: the peek is DOCKED. It is a column beside the content, so
// opening it makes the content NARROWER instead of covering it, and the
// operator never loses the page they are in.
//
// THE SAME COMPONENT, A NARROWER VIEWPORT
//
// The peek is not a second chat. It is the Chat surface at a narrower width
// (`variant="peek"`): the same thread, the same composer, the same store, the
// same conversation. One capability, one surface, one entry point.
//
// THE DIALOG THAT DOES NOT BLOCK
//
// The panel is a Radix Dialog with `modal={false}`: Escape closes it, the
// focus returns to the opener, and it announces itself as a dialog — but it
// does not trap the focus and does not dim the console. That is the whole
// difference between a peek and a modal, and it is why the primitive is
// `DockedDialog` rather than `Dialog`.
import * as React from "react";
import { MessageSquare, X } from "lucide-react";
import { DockedDialog, DockedDialogContent } from "@/components/ui/v2/dialog";
import { DialogTitle } from "@/components/ui/v2/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { TalkSurface } from "./surface";
import type { TalkMode } from "./routing";
import type { TalkSession } from "./session";

export function ChatPeek({
  open,
  onOpenChange,
  session,
  mode = "text",
  onModeChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: TalkSession;
  mode?: TalkMode;
  onModeChange?: (mode: TalkMode) => void;
}) {
  return (
    <DockedDialog open={open} onOpenChange={onOpenChange}>
      <DockedDialogContent
        aria-label="Chat peek"
        className="w-full max-w-sm shrink-0 lg:w-96"
        data-testid="chat-peek"
      >
        <VisuallyHidden>
          <DialogTitle>Chat peek</DialogTitle>
        </VisuallyHidden>

        <div className="flex items-center gap-row-gap border-b border-line-subtle px-inline py-field-gap">
          <MessageSquare className="size-4 shrink-0 text-ink-muted" />
          <span className="font-display text-sm font-semibold text-ink-primary">Agent</span>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close the chat peek"
            title="Close the chat peek"
            className="ml-auto rounded-control p-field-gap text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink-primary"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1">
          <TalkSurface session={session} variant="peek" mode={mode} onModeChange={onModeChange} />
        </div>
      </DockedDialogContent>
    </DockedDialog>
  );
}
