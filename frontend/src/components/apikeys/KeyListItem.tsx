// One stored key of a provider: its label, its last characters, and which one is in use.
// The value itself never comes back from the daemon.
import type {
  ProviderKeyListResponseKeysItem,
} from "@/app/api/types.generated";

import { Badge, Button } from "@/components/ui/v2/button";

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
    <li className="flex flex-wrap items-center gap-x-inline gap-y-field-gap py-row-gap text-sm">
      <span className="min-w-0 break-words font-medium text-ink-primary">{keyInfo.label}</span>
      <span className="font-mono text-xs text-ink-muted">{keyInfo.last4}</span>
      {keyInfo.active && <Badge tone="good">In use</Badge>}
      <span className="ml-auto flex items-center gap-field-gap">
        {!keyInfo.active && (
          <Button size="sm" onClick={onActivate} disabled={busy || !onActivate} aria-label={`Use ${keyInfo.label}`}>
            Use
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={onRemove}
          disabled={busy || !onRemove}
          aria-label={`Remove ${keyInfo.label}`}
        >
          Remove
        </Button>
      </span>
    </li>
  );
}
