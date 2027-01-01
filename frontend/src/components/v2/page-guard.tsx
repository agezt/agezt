import * as React from "react";
import { Button } from "@/components/ui/v2/button";

/**
 * PageGuard keeps a fault on one page on that page. Without it React takes the whole
 * console away and leaves a white window.
 *
 * The usual fault is no fault of the page: after an update the parts that this page has
 * not loaded yet are gone from the new daemon.
 */
export class PageGuard extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const missing = /dynamically imported module|module script|preload CSS/i.test(error.message);
    return (
      <div className="flex flex-col items-start gap-inline p-gutter" role="alert">
        <h1 className="text-xl font-semibold text-ink-primary">This page could not be shown</h1>
        <p className="max-w-prose text-sm text-ink-muted">
          {missing
            ? "A part of it did not load. AGEZT was updated or is not running. Load the console again once it runs."
            : "Something in it went wrong. The other pages still work."}
        </p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Load again
        </Button>
        <p className="max-w-full break-words font-mono text-xs text-ink-muted">{error.message}</p>
      </div>
    );
  }
}
