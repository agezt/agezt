import { X, type LucideIcon } from "lucide-react";
import { helpTopicFor } from "@/app/help";
import { Button } from "@/components/ui/v2/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/v2/dialog";

// The guide to the page that is open, in a sheet over its right side. The words are in
// app/help, by view id; how they look is here.

export interface HelpDrawerProps {
  open: boolean;
  /** Active view id — selects the topic from lib/help. */
  viewId: string;
  /** Sidebar breadcrumb chip ("Watch", "Watch · Health", …). */
  group?: string;
  /**
   * Heading override. The drawer titles itself after the NAV label the operator
   * actually clicked, so a renamed or re-parented view can never show a header
   * for a page that no longer goes by that name. Falls back to the topic title.
   */
  title?: string;
  /** Accepted for the call site and not drawn: the navigation already shows it. */
  icon?: LucideIcon;
  onClose: () => void;
  /** Navigate to a related view (drawer stays open and re-renders its topic). */
  onNavigate?: (viewId: string) => void;
}

export function HelpDrawer({ open, viewId, group, title, onClose, onNavigate }: HelpDrawerProps) {
  if (!open) return null;
  const topic = helpTopicFor(viewId);

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent
        size="full"
        hideClose
        aria-label={`Help: ${topic.title}`}
        className="help-drawer help-drawer-in fixed inset-y-0 right-0 left-auto top-0 h-full max-h-none w-full max-w-full translate-x-0 translate-y-0 flex-col rounded-none border-y-0 border-r-0 p-0 sm:w-[30rem] xl:w-[34rem]"
      >
        <header className="flex shrink-0 items-start gap-inline px-gutter pt-gutter">
          <div className="min-w-0 flex-1">
            {group && group !== (title || topic.title) && <p className="text-sm text-ink-muted">{group}</p>}
            <DialogTitle className="text-xl">{title || topic.title}</DialogTitle>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close help" title="Close (Esc)">
            <X />
          </Button>
        </header>

        {/* Keyed on the view, so that another page's guide starts at its top. */}
        <div key={viewId} className="view-enter min-h-0 flex-1 space-y-section overflow-y-auto px-gutter pb-section pt-inline">
          <p className="max-w-prose text-base leading-relaxed text-ink-secondary">{topic.intro}</p>

          {topic.sections.map((s) => (
            <section key={s.heading}>
              <h3 className="text-lg font-semibold text-ink-primary">{s.heading}</h3>
              {s.paragraphs?.map((p) => (
                <p key={p.slice(0, 32)} className="mt-field-gap text-sm leading-relaxed text-ink-secondary">
                  {p}
                </p>
              ))}
              {s.items && (
                <dl className="mt-row-gap space-y-inline">
                  {s.items.map((it) => (
                    <div key={it.term}>
                      <dt className="text-sm font-semibold text-ink-primary">{it.term}</dt>
                      <dd className="text-sm leading-relaxed text-ink-muted">{it.desc}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          ))}

          {topic.tips && topic.tips.length > 0 && (
            <section>
              <h3 className="text-lg font-semibold text-ink-primary">Good to know</h3>
              <ul className="mt-row-gap list-disc space-y-field-gap pl-block text-sm leading-relaxed text-ink-secondary marker:text-ink-muted">
                {topic.tips.map((tip) => (
                  <li key={tip.slice(0, 32)}>{tip}</li>
                ))}
              </ul>
            </section>
          )}

          {topic.related && topic.related.length > 0 && (
            <section>
              <h3 className="text-lg font-semibold text-ink-primary">See also</h3>
              <div className="mt-row-gap flex flex-wrap gap-field-gap">
                {topic.related.map((r) => (
                  <Button key={r.id} size="sm" onClick={() => onNavigate?.(r.id)}>
                    {r.label}
                  </Button>
                ))}
              </div>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
