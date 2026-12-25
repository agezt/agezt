import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { getJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import type { ChatSuggestionsResponseSuggestionsItem } from "@/app/api/types.generated";

/** More than this is a list to read, not a hint. */
const SHOWN = 3;

/** What could be asked next, once an answer is there. Choosing one puts it in the box. */
export function SuggestionsBar({
  sessionId,
  recentTools,
  busy,
  onPick,
}: {
  sessionId?: string;
  recentTools?: string[];
  busy: boolean;
  onPick: (prompt: string) => void;
}) {
  const [suggestions, setSuggestions] = useState<ChatSuggestionsResponseSuggestionsItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // By value: the caller makes a new list on every render, and a read on every key typed
  // would make the bar blink.
  const tools = (recentTools ?? []).join(",");
  const fetch_ = useCallback(async () => {
    if (busy || dismissed) return;
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      if (sessionId) params.session_id = sessionId;
      if (tools) params.tools = tools;

      const d = await getJSON("/api/suggestions", params);
      const items = d.suggestions || [];
      setSuggestions(items);
      if (items.length > 0) setDismissed(false);
    } catch {
      // Non-critical: leave suggestions hidden on error.
    } finally {
      setLoading(false);
    }
  }, [busy, dismissed, sessionId, tools]);

  // Fetch when run transitions from busy→idle.
  useEffect(() => {
    if (!busy) fetch_();
  }, [busy, fetch_]);

  if (dismissed || loading || busy || suggestions.length === 0) return null;

  return (
    <div className="mb-field-gap flex items-center gap-field-gap" role="group" aria-label="Suggested next prompts">
      <div className="flex min-w-0 flex-1 gap-field-gap overflow-x-auto [scrollbar-width:none]">
        {suggestions.slice(0, SHOWN).map((s) => (
          <Button
            key={s.id}
            size="sm"
            onClick={() => {
              onPick(s.prompt);
              setDismissed(true);
            }}
            title={s.prompt}
            className="rounded-full font-normal text-ink-secondary focus-visible:ring-inset"
          >
            {s.label}
          </Button>
        ))}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        onClick={() => setDismissed(true)}
        aria-label="Hide the suggestions"
        title="Hide the suggestions"
      >
        <X />
      </Button>
    </div>
  );
}
