// Asking for something from another page: it gets a conversation of its own.
import { useCallback, useEffect, useState } from "react";
import { useChat } from "@/lib/chatStore";
import { goToView } from "@/lib/nav";

/** Opens a new chat with this as its first message and goes there. While an answer is
 *  being written a new chat would stop it, so the message waits in line instead. */
export function useAskAfresh(): (text: string) => void {
  const chat = useChat();
  const [starting, setStarting] = useState("");
  // `send` carries the messages of the render it belongs to, so the new chat has to be on
  // screen first: sent at once, the old conversation would go along with it.
  const fresh = chat.messages.length === 0;
  useEffect(() => {
    if (!starting || !fresh) return;
    setStarting("");
    chat.send(starting);
    goToView("chat");
  }, [starting, fresh, chat]);
  return useCallback(
    (text: string) => {
      if (chat.busy) {
        chat.enqueue(text);
        goToView("chat");
        return;
      }
      chat.newChat();
      setStarting(text);
    },
    [chat],
  );
}
