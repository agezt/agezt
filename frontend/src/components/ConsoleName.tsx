import { useEffect, useRef, useState } from "react";
import { useConsoleName } from "@/lib/brand";

// ConsoleName is the console's name at the head of the navigation. Press it to give
// the console another one.
export function ConsoleName() {
  const { name, setName } = useConsoleName();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      const el = ref.current;
      el?.focus();
      el?.select();
    }
  }, [editing]);

  function begin() {
    setDraft(name);
    setEditing(true);
  }
  function commit() {
    setEditing(false);
    if (draft.trim() && draft.trim() !== name) setName(draft);
  }
  function cancel() {
    setEditing(false);
    setDraft(name);
  }

  return (
    <div className="min-w-0 truncate font-display text-xl font-bold">
      {editing ? (
        <input
          ref={ref}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            else if (e.key === "Escape") cancel();
          }}
          aria-label="Console name"
          className="w-28 rounded-md border border-line-control bg-surface-raised px-1 outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
      ) : (
        <button
          onClick={begin}
          title="Rename your console"
          aria-label="Rename console"
          className="text-gradient transition-opacity hover:opacity-80"
        >
          {name}
        </button>
      )}
    </div>
  );
}
