// V2 shell — the layout the console's surfaces will sit on.
//
// WHY THIS EXISTS
//
// The shell is the frame around every view: the header, the navigation, the
// main area, and the overlays that float above them. It was 617 lines inside
// `App.tsx`, and it carried four things the shell should never have carried:
//
//   1. **A hand-rolled modal.** The mobile navigation drawer claimed
//      `role="dialog"` and `aria-modal="true"`, then implemented focus
//      trapping, Escape, background scroll locking and focus restoration by
//      hand — forty lines of code that Radix ships, tested, in one place.
//   2. **The whole layout.** The header, the rail, the item list and the main
//      area were all inlined in the same component that owned the app's
//      state, so the shell could not be rendered, reviewed or tested on its
//      own.
//   3. **The view body.** The keyed remount, the `data-view-root` marker and
//      the Suspense boundary lived beside the chrome.
//   4. **The flag.** It was reached by `?v2=1` while the old shell served by
//      default; V2-4 removed both.
//
// This file is the shell as its own component. It shipped behind the `?v2=1`
// flag while the old shell kept serving; V2-4 (the cut) deleted the old shell and
// the flag, so this is the one shell the console renders.
//
// WHAT IS NOT HERE
//
// The header's existing widgets — the connection chip, the activity chip, the
// notification and approval bells, the accent picker, the advanced toggle and
// the theme toggle — are GRAFTED IN, unchanged. They are the console's
// existing components and they keep their own tokens until their own surface
// migrates (V2-3). This file's own chrome is written on the V2 semantic
// tokens, and the gate in `src/tokens.v2.test.ts` says so.
import * as React from "react";
import { Bug, HelpCircle, Menu, MessageSquare, Pause, Play, Search } from "lucide-react";
import { cn } from "@/app/utils";
import { postAction, type WritePath, type NativeWritePath } from "@/app/api";
import { ConnectionChip } from "@/components/ConnectionChip";
import { AlertBell } from "@/components/AlertBell";
// The approvals bell MIGRATED (V2-3d-1): it is a Radix Popover on the V2 tokens
// now.
import { ApprovalsBellV2 } from "@/components/v2/govern/approvals-bell";
import { NotifyToggle } from "@/components/NotifyToggle";
import { ActivityChip } from "@/components/ActivityChip";
import { AdvancedToggle } from "@/components/AdvancedToggle";
import { AccentPicker } from "@/components/AccentPicker";
import { ConsoleName } from "@/components/ConsoleName";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useUI, type ConfirmOptions } from "@/components/feedback";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/v2/dialog";
import { ItemList, SectionRail } from "@/components/v2/nav";
import { ViewTabs } from "@/components/ui/v2/tabs";
import { NAV_GROUPS, rowForView, sectionForView, groupForView } from "@/nav";
import { Inspector, InspectorClosedBar } from "@/components/Inspector";

/**
 * The shell.
 *
 * The view body arrives as `children` — the shell owns the frame, the app
 * owns the view. That split is what lets the shell be rendered on its own.
 */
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
  build: { version?: string; revision?: string; built?: string; build_modified?: boolean } | null;
  onOpenChat: () => void;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onToggleInspector: () => void;
  /**
   * The docked chat peek (O3).
   *
   * It is a COLUMN, not a layer: the shell's main row holds the content and
   * the peek side by side, so opening the peek makes the content narrower
   * instead of covering it. The shell does not know what the peek holds — the
   * app does — so it is a node.
   */
  peek?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const activeGroupId = groupForView[active] || NAV_GROUPS[0].id;
  const shownGroup = NAV_GROUPS.find((g) => g.id === navSection) || NAV_GROUPS[0];
  const row = rowForView[active];
  const tabs = row ? row.views.map((v) => ({ id: v.id, label: v.label, icon: v.icon })) : [];

  const buildFooter = build ? (
    <span
      title={
        build.revision
          ? `Daemon build ${build.revision}${build.build_modified ? " (modified working tree)" : ""}${build.built ? ` · built ${build.built}` : ""}`
          : build.built
            ? `Daemon built ${build.built}`
            : "Build revision unavailable (binary built without VCS info)"
      }
    >
      v{build.version || "?"}
      {build.revision ? (
        <> · {build.revision.slice(0, 7)}{build.build_modified ? "+" : ""}</>
      ) : null}
    </span>
  ) : null;

  const nav = (
    <>
      <SectionRail
        activeGroupId={activeGroupId}
        navSection={navSection}
        onSectionChange={onNavSectionChange}
        unseenAlerts={unseenAlerts.warning + unseenAlerts.critical}
        activeRunCount={activeRunCount}
      />
      <ItemList
        group={shownGroup}
        active={active}
        onSelect={onSelect}
        unseenAlerts={unseenAlerts.warning + unseenAlerts.critical}
        activeRunCount={activeRunCount}
        footer={buildFooter}
      />
    </>
  );

  return (
    <div className="relative flex h-full flex-col">
      <ShellHeader
        connected={connected}
        chatActive={chatActive}
        activeRunCount={activeRunCount}
        inspectorOpen={inspectorOpen}
        activeLlmCount={activeLlmCount}
        unseenAlerts={unseenAlerts}
        onNavigate={onSelect}
        onOpenNav={() => setDrawerOpen(true)}
        onOpenChat={onOpenChat}
        onOpenPalette={onOpenPalette}
        onOpenHelp={onOpenHelp}
        onToggleInspector={onToggleInspector}
      />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* The two-level nav: a section rail and the section's item list. On
            lg+ it is a fixed sidebar; below lg it is reached through the
            hamburger drawer, which is a Radix dialog (focus trap, Escape,
            scroll lock and focus restore included). */}
        <nav aria-label="Sections" className="hidden shrink-0 lg:flex">
          {nav}
        </nav>
        <main className="flex min-h-0 flex-1 flex-col overflow-auto px-gutter pb-section">
          {tabs.length > 1 && (
            <ViewTabs
              value={active}
              items={tabs}
              onValueChange={onSelect}
              label={`${row?.label ?? "Section"} sections`}
              className="sticky top-0 z-10 bg-surface-canvas pt-inline"
            />
          )}
          {children}
        </main>
        {/* The docked chat peek (O3). It is a sibling of the main area, so the
            content NARROWS when it opens — the operator never loses the page
            they are reading. */}
        {peek}
      </div>

      {/* The mobile drawer. Radix Dialog gives it the dialog semantics, the
          focus trap, the scroll lock and the focus restore — the old shell
          implemented all four by hand. */}
      <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogContent size="sm" hideClose className="left-0 top-0 h-full max-h-none translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 p-0">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <div className="flex h-full flex-col">
            <nav aria-label="Sections" className="flex min-h-0 flex-1">
              <SectionRail
                activeGroupId={activeGroupId}
                navSection={navSection}
                onSectionChange={onNavSectionChange}
                unseenAlerts={unseenAlerts.warning + unseenAlerts.critical}
                activeRunCount={activeRunCount}
              />
              <ItemList
                group={shownGroup}
                active={active}
                onSelect={(id) => {
                  onSelect(id);
                  setDrawerOpen(false);
                }}
                unseenAlerts={unseenAlerts.warning + unseenAlerts.critical}
                activeRunCount={activeRunCount}
                footer={buildFooter}
              />
            </nav>
          </div>
        </DialogContent>
      </Dialog>

      {inspectorOpen ? (
        <div className="absolute bottom-0 left-0 right-0 z-40 flex flex-col">
          <Inspector open onClose={onToggleInspector} />
        </div>
      ) : (
        <div className="absolute bottom-0 left-0 right-0 z-40">
          <InspectorClosedBar onOpen={onToggleInspector} activeLlmCount={activeLlmCount} />
        </div>
      )}
    </div>
  );
}

/**
 * The shell's header.
 *
 * The console's own widgets are grafted in; the chrome around them is written
 * on the V2 tokens.
 */
function ShellHeader({
  connected,
  chatActive,
  activeRunCount,
  inspectorOpen,
  activeLlmCount,
  unseenAlerts,
  onNavigate,
  onOpenNav,
  onOpenChat,
  onOpenPalette,
  onOpenHelp,
  onToggleInspector,
}: {
  connected: boolean;
  chatActive: boolean;
  activeRunCount: number;
  inspectorOpen: boolean;
  activeLlmCount: number;
  unseenAlerts: { warning: number; critical: number };
  onNavigate: (id: string) => void;
  onOpenNav: () => void;
  onOpenChat: () => void;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onToggleInspector: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const ui = useUI();

  async function act(path: WritePath | NativeWritePath, opts?: { confirm?: ConfirmOptions; success?: string }) {
    if (opts?.confirm && !(await ui.confirm(opts.confirm))) return;
    setBusy(true);
    try {
      await postAction(path);
      if (opts?.success) ui.toast(opts.success, "success");
    } catch (e) {
      ui.toast(`${path}: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  const chip = cn(
    "inline-flex h-8 items-center gap-field-gap rounded-control border border-line-default px-inline text-xs transition-colors",
    "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
    "text-ink-muted hover:border-line-control hover:text-ink-primary",
  );

  return (
    <header className="relative z-10 flex flex-wrap items-center gap-row-gap border-b border-line-subtle bg-surface-sunken px-inline py-field-gap">
      <button
        type="button"
        onClick={onOpenNav}
        className={cn(chip, "lg:hidden")}
        title="Menu"
        aria-label="Open navigation menu"
      >
        <Menu className="size-4" />
      </button>
      <ConsoleName />
      <ConnectionChip />
      <ActivityChip count={activeRunCount} onClick={() => onNavigate("overseer")} />

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-row-gap">
        <button
          type="button"
          onClick={onOpenChat}
          // The header's Chat button opens the DOCKED peek (O3) — it is the
          // same affordance the floating launcher was, with the panel beside
          // the content instead of over it. So it is a disclosure, and it says
          // so.
          aria-expanded={chatActive}
          className={cn(
            "inline-flex h-8 items-center gap-field-gap rounded-control px-inline text-sm font-medium transition-colors",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            chatActive
              ? "bg-accent text-ink-inverted"
              : "border border-accent/40 text-accent hover:bg-accent hover:text-ink-inverted",
          )}
          title={chatActive ? "Close the chat peek" : "Open the chat peek"}
        >
          <MessageSquare className="size-4" />
          <span className="hidden sm:inline">Chat</span>
        </button>
        <NotifyToggle />
        <ApprovalsBellV2 />
        <AlertBell unseen={unseenAlerts} />
        <button type="button" onClick={onOpenPalette} className={cn(chip, "hidden sm:inline-flex")} title="Command palette">
          <Search className="size-3.5" />
          <kbd className="rounded-control border border-line-default px-field-gap">⌘K</kbd>
        </button>
        <button type="button" onClick={onOpenHelp} className={chip} title="Help for this page (?)" aria-label="Help for this page">
          <HelpCircle className="size-3.5" />
          <span className="hidden sm:inline">Help</span>
        </button>
        <button
          type="button"
          onClick={() =>
            act("/api/halt", {
              confirm: {
                title: "Freeze all in-flight runs?",
                message: "Every running and queued run is paused until you resume. Use this to stop the daemon fast.",
                confirmLabel: "Halt",
                danger: true,
              },
              success: "All runs halted",
            })
          }
          disabled={busy}
          className={cn(
            "inline-flex h-8 items-center gap-field-gap rounded-control border border-status-bad px-inline text-sm text-status-bad transition-colors",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            "hover:bg-status-bad hover:text-ink-inverted disabled:opacity-50",
          )}
          aria-label="Halt all runs"
        >
          <Pause className="size-4" /> <span className="hidden sm:inline">Halt</span>
        </button>
        <button
          type="button"
          onClick={() => act("/api/resume", { success: "Resumed" })}
          disabled={busy}
          className={cn(chip, "disabled:opacity-50")}
          aria-label="Resume all runs"
        >
          <Play className="size-4" /> <span className="hidden sm:inline">Resume</span>
        </button>
        <button
          type="button"
          onClick={onToggleInspector}
          title={`Debug inspector (Ctrl+Shift+I) — ${inspectorOpen ? "close" : "open"}`}
          className={cn(
            "relative inline-flex h-8 items-center gap-field-gap rounded-control px-inline text-sm transition-colors",
            "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
            inspectorOpen ? "bg-accent/15 text-accent" : "text-ink-muted hover:bg-surface-raised hover:text-ink-primary",
          )}
        >
          <Bug className="size-4" />
          {activeLlmCount > 0 && (
            <span className="absolute -right-1 -top-1 inline-flex min-w-3.5 items-center justify-center rounded-full bg-accent/20 px-0.5 text-[9px] font-bold leading-3.5 text-accent">
              {activeLlmCount > 9 ? "9+" : activeLlmCount}
            </span>
          )}
        </button>
        <AccentPicker />
        <AdvancedToggle />
        <ThemeToggle />
      </div>
    </header>
  );
}
