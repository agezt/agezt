import { useState } from "react";
import { Palette, Check } from "lucide-react";
import { Button } from "@/components/ui/v2/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/v2/controls";
import { ACCENTS, swatchColor, useAccent } from "@/lib/accent";

// AccentPicker is the appearance knob in the header: a palette button that opens a
// popover of accent-colour swatches. Picking one recolours the whole UI instantly
// (it only shifts the accent hue; light/dark lightness is preserved) and persists.
//
// V2-4: the popover is a real Radix Popover now. The hand-rolled panel used to
// claim a dialog role while implementing its own outside-click and Escape
// handling; the primitive ships both, plus focus management and collision
// handling. (Radix gives the popover content its dialog role.)
export function AccentPicker() {
  const { hue, setHue } = useAccent();
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          title="Accent colour"
          aria-label="Accent colour"
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Palette />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-44 p-2" aria-label="Accent colour">
        <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-normal text-ink-muted">Accent</div>
        <div className="grid grid-cols-5 gap-1.5">
          {ACCENTS.map((a) => {
            const active = a.hue === hue;
            return (
              <button
                key={a.name}
                onClick={() => setHue(a.hue)}
                title={a.name}
                aria-label={a.name}
                aria-pressed={active}
                className="flex size-6 items-center justify-center rounded-full ring-offset-1 ring-offset-surface-raised transition-transform hover:scale-110"
                style={{ backgroundColor: swatchColor(a.hue), boxShadow: active ? "0 0 0 2px var(--accent)" : undefined }}
              >
                {active && <Check className="size-3.5 text-white" />}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
