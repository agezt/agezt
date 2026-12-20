// @vitest-environment jsdom
// The V2 dialog's own Escape rule.
//
// WHAT THIS FILE IS
//
// `components/ui/v2/dialog.tsx` is the skin every V2 surface opens its dialogs
// through, so the rule this file pins is not one surface's: a stacked dialog —
// a model picker opened from an editor — must lose only the layer on top when
// Escape is pressed, and the layer under it must be a normal, findable dialog
// again.
//
// WHY THE RULE NEEDED WRITING
//
// Radix answers "am I the highest layer?" while RENDERING and joins the layer
// stack in an EFFECT, so an Escape that lands between the two is answered by
// BOTH dialogs: the operator closes the picker they meant to close and loses
// the editor underneath it. CI's `webui-e2e` saw that on
// `v2-council.spec.ts:199` — three attempts out of three, `getByRole('dialog',
// { name: 'Council seats' })` finding nothing for the whole ten-second wait —
// and this machine never reproduced it, not even under a 20× CPU throttle.
//
// So the panel no longer takes Radix's word for it: it reads the document, and
// a modal that is not the last open modal refuses the dismissal.
//
// WHAT THIS FILE CANNOT DO, AND SAYS SO
//
// jsdom flushes effects before a keypress is delivered, so the window itself is
// not reachable by waiting. It is reached on purpose instead: `renderStale`
// below swallows the event Radix uses to tell every layer to re-read the stack,
// which leaves each panel holding the answer it computed while rendering — the
// state CI failed in. What that cannot reproduce is CI's own timing; the
// window's other witness is CI's `webui-e2e`.
//
// The second assertion in the stacked test is deliberately written the way the
// failing e2e assertion is written — a plain `getByRole`, which will not see a
// panel that is still `aria-hidden`. Radix hides everything outside the top
// layer while it is open, so a test that queried with `{ hidden: true }` would
// pass while the editor was still invisible to the very locator the e2e spec
// uses.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/v2/dialog";

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
});

/**
 * An editor with a picker opened on top of it — the shape CI failed on.
 *
 * Both roots are CONTROLLED, because a Radix root that is handed a constant
 * `open` never closes: Escape reaches `onOpenChange` and nothing answers it.
 */
function Stack({ picker: startWithPicker }: { picker: boolean }) {
  const [editor, setEditor] = React.useState(true);
  const [picker, setPicker] = React.useState(startWithPicker);
  return (
    <Dialog open={editor} onOpenChange={setEditor}>
      <DialogContent>
        <DialogTitle>Council seats</DialogTitle>
        <DialogDescription>The seats that deliberate as a panel.</DialogDescription>
        <Dialog open={picker} onOpenChange={setPicker}>
          <DialogContent size="sm">
            <DialogTitle>Choose the model</DialogTitle>
            <DialogDescription>No provider has a key, so none is offered.</DialogDescription>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mount with the layer stack left STALE.
 *
 * Radix joins a layer to the stack in an effect and then asks every layer to
 * re-read it by dispatching `dismissableLayer.update` on the document. Swallow
 * that one event while the tree mounts and each panel keeps the answer it
 * computed while rendering: the editor — the only layer in the stack at the
 * moment it rendered — still believes it is the highest one.
 */
function renderStale(ui: React.ReactElement) {
  const real = document.dispatchEvent.bind(document);
  document.dispatchEvent = ((event: Event) =>
    event.type === "dismissableLayer.update" ? true : real(event)) as typeof document.dispatchEvent;
  try {
    render(ui);
  } finally {
    document.dispatchEvent = real;
  }
}

/** The editor as the e2e spec asks for it: a plain role query. */
const editor = () => screen.queryByRole("dialog", { name: "Council seats" });

/**
 * A dialog by its title, whether or not the accessibility tree can see it.
 *
 * `getByRole` will not do this job with a `name`: an accessible name is not
 * computed for an element that is `aria-hidden`, so `{ hidden: true, name }`
 * matches nothing while the layer above is open — which is exactly when these
 * queries are needed. The title element is read instead.
 */
function dialogTitled(title: string): HTMLElement | null {
  return (
    screen
      .queryAllByRole("dialog", { hidden: true })
      .find((d) => d.querySelector("h2")?.textContent === title) ?? null
  );
}

/** The editor even while the picker has hidden it from the accessibility tree. */
const editorAnywhere = () => dialogTitled("Council seats");
/**
 * The picker, wherever it is in the accessibility tree.
 *
 * A plain role query cannot be used to wait for the picker's DISAPPEARANCE:
 * the editor's own `hideOthers` marks it `aria-hidden`, so a plain query answers
 * "not there" while it is still open, and a wait built on it passes before
 * Escape has had any effect at all.
 */
const picker = () => dialogTitled("Choose the model");

describe("the V2 dialog and Escape", () => {
  it("closes a single open dialog", async () => {
    render(<Stack picker={false} />);
    expect(editor()).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(editor()).toBeNull());
  });

  it("closes only the layer on top, and the editor under it is a dialog again", async () => {
    render(<Stack picker />);
    expect(editorAnywhere()).not.toBeNull();
    expect(picker()).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(picker()).toBeNull());
    // THE LINE CI FAILED ON, written the way CI writes it: the editor must be
    // findable by a plain role query, which means it is in the document AND no
    // longer hidden by the layer that was on top of it.
    await waitFor(() => expect(editor()).not.toBeNull());
  });

  it("an Escape while the layer stack is stale closes the panel on top and leaves the editor standing", async () => {
    renderStale(<Stack picker />);
    expect(editorAnywhere()).not.toBeNull();
    expect(picker()).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });

    // While the stack is stale the editor still believes it is the only layer
    // in it. The guard reads the document instead: the picker closes (it is
    // the panel named on top) and the editor the operator was working in
    // stays open — nothing is swallowed and nothing underneath is taken.
    await waitFor(() => expect(picker()).toBeNull());
    await waitFor(() => expect(editorAnywhere()).not.toBeNull());
    expect(editorAnywhere()?.getAttribute("data-state")).toBe("open");
  });

  it("closes the editor on the next Escape, once nothing is stacked on it", async () => {
    render(<Stack picker />);

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(picker()).toBeNull());

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(editor()).toBeNull());
  });

  it("a closed dialog mounted beside an open one does not swallow Escape", async () => {
    function Pair() {
      const [closed] = React.useState(false);
      const [open, setOpen] = React.useState(true);
      return (
        <>
          <Dialog open={closed} onOpenChange={() => {}}>
            <DialogContent>
              <DialogTitle>Closed</DialogTitle>
              <DialogDescription>Not on screen.</DialogDescription>
            </DialogContent>
          </Dialog>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogTitle>Open</DialogTitle>
              <DialogDescription>On screen.</DialogDescription>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Pair />);
    expect(dialogTitled("Closed")).toBeNull();
    expect(dialogTitled("Open")).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(dialogTitled("Open")).toBeNull());
  });

  it("still runs a panel's own onEscapeKeyDown", async () => {
    const seen = vi.fn();
    function Single() {
      const [open, setOpen] = React.useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent onEscapeKeyDown={seen}>
            <DialogTitle>Council seats</DialogTitle>
            <DialogDescription>The seats that deliberate as a panel.</DialogDescription>
          </DialogContent>
        </Dialog>
      );
    }
    render(<Single />);

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
  });
});
