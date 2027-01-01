// The frame around every page: the navigation on the left, the page on a sheet beside it.
//
// There is no header bar. What belongs to the whole console (its name, what waits, stop,
// help, how it looks) sits at the head and the foot of the navigation, so a page starts
// with its own title. Below `lg` the navigation moves into a drawer, a Radix dialog, and
// a slim bar carries the menu button and what waits.
//
// The shell owns the frame and the app owns the view, so that it can be rendered and
// tested on its own.
import * as React from "react";
import { Bug, HelpCircle, Menu, MessageCircle, OctagonPause, Play, Search } from "lucide-react";
import { cn } from "@/app/utils";
import { postAction, type WritePath, type NativeWritePath } from "@/app/api";
import { ConnectionChip } from "@/components/ConnectionChip";
import { AlertBell } from "@/components/AlertBell";
import { ApprovalsBellV2 } from "@/components/v2/govern/approvals-bell";
import { NotifyToggle } from "@/components/NotifyToggle";
import { ActivityChip } from "@/components/ActivityChip";
import { AdvancedToggle } from "@/components/AdvancedToggle";
import { AccentPicker } from "@/components/AccentPicker";
import { ConsoleName } from "@/components/ConsoleName";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useUI, type ConfirmOptions } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/v2/dialog";
import { SectionNav } from "@/components/v2/nav";
import { ViewTabs } from "@/components/ui/v2/tabs";
import { rowForView } from "@/nav";
import { v2TabsFor } from "./talk/routing";
import { Inspector, InspectorClosedBar } from "@/components/Inspector";
import { useAdvanced } from "@/lib/advanced";

const WIDE = "(min-width: 1024px)";

/** Whether the navigation has room beside the page. A bell or a chip polls and
 *  subscribes, so only one of the two layouts may be mounted. */
function useWide(): boolean {
  return React.useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia?.(WIDE);
      m?.addEventListener("change", cb);
      return () => m?.removeEventListener("change", cb);
    },
    () => window.matchMedia?.(WIDE).matches ?? true,
  );
}

export function AppShell({
  active,
  onSelect,
  navSection,
  onNavSectionChange,
  connected,
  chatActive,
  activeRunCount,
  unseenAlerts,
  inspectorOpen,
  activeLlmCount,
  build,
  outdated,
  onOpenChat,
  onOpenPalette,
  onOpenHelp,
  onToggleInspector,
  peek,
  children,
}: {
  active: string;
  onSelect: (id: string) => void;
  navSection: string;
  onNavSectionChange: (id: string) => void;
  connected: boolean;
  chatActive: boolean;
  activeRunCount: number;
  unseenAlerts: { warning: number; critical: number };
  inspectorOpen: boolean;
  activeLlmCount: number;
  build: { agezt?: string; revision?: string; built?: string; build_modified?: boolean } | null;
  /** AGEZT was updated while this page was open. */
  outdated?: boolean;
  onOpenChat: () => void;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onToggleInspector: () => void;
  /** The docked chat: a column beside the page, so opening it narrows the page
   *  and covers nothing. */
  peek?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const wide = useWide();
  const { advanced } = useAdvanced();

  const row = rowForView[active];
  const tabs = row ? v2TabsFor(row).map((v) => ({ id: v.id, label: v.label })) : [];

  const waiting = (
    <>
      <ApprovalsBellV2 />
      <AlertBell unseen={unseenAlerts} />
      <Button
        variant="ghost"
        size="icon"
        onClick={onOpenChat}
        aria-expanded={chatActive}
        aria-label={chatActive ? "Close the chat beside the page" : "Open a chat beside the page"}
        title={chatActive ? "Close the chat beside the page" : "Open a chat beside the page"}
        className={cn(chatActive && "bg-surface-inset text-ink-primary")}
      >
        <MessageCircle className="size-[1.125rem]" />
      </Button>
    </>
  );

  const sidebar = (
    <>
      <div className="flex items-center gap-1 pl-inline pr-1">
        <ConsoleName />
        {wide && <div className="ml-auto flex items-center">{waiting}</div>}
      </div>
      <button
        type="button"
        onClick={onOpenPalette}
        title="Command palette"
        className="flex h-control items-center gap-row-gap rounded-lg border border-line-default bg-surface-canvas px-inline text-left text-sm text-ink-muted outline-none transition-colors hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1">Find anything</span>
        <kbd>⌘K</kbd>
      </button>
      <nav aria-label="Sections" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <SectionNav
          active={active}
          openSection={navSection}
          onSectionChange={onNavSectionChange}
          onSelect={(id) => {
            onSelect(id);
            setDrawerOpen(false);
          }}
          unseenAlerts={unseenAlerts.warning + unseenAlerts.critical}
          activeRunCount={activeRunCount}
        />
      </nav>
      <div className="flex flex-col gap-field-gap">
        <div className="flex items-center gap-field-gap px-inline">
          <ConnectionChip />
          <ActivityChip count={activeRunCount} onClick={() => onSelect("overseer")} />
        </div>
        <StopControls />
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="icon" onClick={onOpenHelp} title="Help for this page (?)" aria-label="Help for this page">
            <HelpCircle className="size-4" />
          </Button>
          <ThemeToggle />
          <AccentPicker />
          <NotifyToggle />
          <AdvancedToggle />
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleInspector}
            aria-label="Debug inspector"
            aria-pressed={inspectorOpen}
            title={`${inspectorOpen ? "Close" : "Open"} the debug inspector (Ctrl+Shift+I)`}
            className={cn(inspectorOpen && "text-accent")}
          >
            <Bug className="size-4" />
          </Button>
        </div>
        {outdated && (
          <div className="flex flex-col gap-row-gap px-inline text-xs text-ink-primary" role="status">
            AGEZT was updated. This page is still the old one.
            <Button size="sm" className="self-start" onClick={() => window.location.reload()}>
              Load the new one
            </Button>
          </div>
        )}
        {build && (
          <p
            className="px-inline text-xs text-ink-muted"
            title={
              build.revision
                ? `Daemon build ${build.revision}${build.build_modified ? " (modified working tree)" : ""}${build.built ? `, built ${build.built}` : ""}`
                : build.built
                  ? `Daemon built ${build.built}`
                  : "Build revision unavailable (binary built without VCS info)"
            }
          >
            Version {build.agezt || "unknown"}
            {build.revision ? ` (${build.revision.slice(0, 7)}${build.build_modified ? "+" : ""})` : ""}
          </p>
        )}
      </div>
    </>
  );

  return (
    <div className="flex h-full flex-col bg-surface-frame lg:flex-row">
      {wide ? (
        <aside className="flex w-60 shrink-0 flex-col gap-inline px-inline py-block">{sidebar}</aside>
      ) : (
        <>
          <header className="flex shrink-0 items-center gap-1 px-inline py-field-gap">
            <Button variant="ghost" size="icon" onClick={() => setDrawerOpen(true)} title="Menu" aria-label="Open navigation menu">
              <Menu className="size-5" />
            </Button>
            <div className="ml-auto flex items-center">{waiting}</div>
          </header>
          <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogContent
              size="sm"
              hideClose
              className="left-0 top-0 h-full max-h-none w-72 translate-x-0 translate-y-0 rounded-none border-0 bg-surface-frame p-0"
            >
              <DialogTitle className="sr-only">Navigation</DialogTitle>
              <div className="flex h-full flex-col gap-inline px-inline py-block">{sidebar}</div>
            </DialogContent>
          </Dialog>
        </>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:py-field-gap lg:pr-field-gap">
        <div className="flex min-h-0 flex-1 overflow-hidden rounded-t-2xl bg-surface-canvas shadow-e1 lg:rounded-2xl">
          <main className="flex min-w-0 flex-1 flex-col overflow-auto px-4 pb-section sm:px-section">
            {tabs.length > 1 && (
              <ViewTabs
                value={active}
                items={tabs}
                onValueChange={onSelect}
                label={`${row?.label ?? "Section"} sections`}
                className="sticky top-0 z-10 -mx-1 bg-surface-canvas px-1 pt-inline"
              />
            )}
            {children}
          </main>
          {peek}
        </div>
        {inspectorOpen ? (
          <div className="shrink-0 pt-field-gap">
            <Inspector open onClose={onToggleInspector} />
          </div>
        ) : (
          advanced && <InspectorClosedBar onOpen={onToggleInspector} activeLlmCount={activeLlmCount} />
        )}
      </div>
    </div>
  );
}

/** Stop and go on: the two controls that reach every run at once. */
function StopControls() {
  const [busy, setBusy] = React.useState(false);
  const ui = useUI();

  async function act(path: WritePath | NativeWritePath, opts: { confirm?: ConfirmOptions; success: string; failed: string }) {
    if (opts.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(true);
    try {
      await postAction(path);
      ui.toast(opts.success, "success");
    } catch (e) {
      ui.toast(`${opts.failed}: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex gap-field-gap">
      <Button
        className="flex-1 bg-surface-canvas"
        disabled={busy}
        onClick={() =>
          void act("/api/halt", {
            confirm: {
              title: "Stop everything?",
              message: "Every running and queued run stops where it is and waits until you press Resume.",
              confirmLabel: "Stop everything",
              danger: true,
            },
            success: "Everything is stopped",
            failed: "Could not stop",
          })
        }
      >
        <OctagonPause className="size-4 text-status-bad" aria-hidden /> Stop everything
      </Button>
      <Button
        size="icon"
        className="size-10 bg-surface-canvas"
        disabled={busy}
        onClick={() => void act("/api/resume", { success: "Work goes on", failed: "Could not resume" })}
        aria-label="Resume all runs"
        title="Resume all runs"
      >
        <Play className="size-4" />
      </Button>
    </div>
  );
}
