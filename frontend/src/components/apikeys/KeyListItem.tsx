// KeyListItem.tsx — the per-key row used inside Models & Keys (and re-usable
// wherever a provider env has "store many keys, pick active"). Shows label +
// fingerprint, an "active" badge (or "activate" button when not), and a delete
// affordance. Values are write-only — only the fingerprint is shown.

import type {
  ProviderKeyListResponseKeysItem,
} from "@/app/api/types.generated";

import { Check, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/v2/button";
import { Button } from "@/components/ui/v2/button";

export type KeyInfo = {
  label: ProviderKeyListResponseKeysItem["label"];
  active: ProviderKeyListResponseKeysItem["active"];
  last4: ProviderKeyListResponseKeysItem["last4"];};

export interface KeyListItemProps {
  keyInfo: KeyInfo;
  busy?: boolean;
  onActivate?: () => void;
  onRemove?: () => void;
}

export function KeyListItem({ keyInfo, busy = false, onActivate, onRemove }: KeyListItemProps) {
  return (
    <li className="flex items-center gap-2 rounded-md border border-line-default/60 bg-surface-sunken/40 px-2 py-1 text-xs">
      {keyInfo.active ? (
        <Badge tone="good">
          <Check className="size-2.5 mr-1" /> active
        </Badge>
      ) : (
        <button
          type="button"
          onClick={onActivate}
          disabled={busy || !onActivate}
          className="rounded border border-line-default px-1.5 py-0.5 text-[9px] font-medium text-ink-muted transition-colors hover:text-ink-primary disabled:opacity-50"
          title="Make this the active key"
          aria-label={`Activate ${keyInfo.label}`}
        >
          activate
        </button>
      )}
      <span className="font-medium text-ink-primary">{keyInfo.label}</span>
      <span className="font-mono text-xs text-ink-muted">{keyInfo.last4}</span>
      <Button
        variant="ghost"
        size="icon"
        className="ml-auto size-6"
        onClick={onRemove}
        disabled={busy || !onRemove}
        title="Remove this key"
        aria-label={`Remove ${keyInfo.label}`}
      >
        <Trash2 className="size-3.5 text-ink-muted hover:text-status-bad" />
      </Button>
    </li>
  );
}
