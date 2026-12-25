// The form that adds an MCP server: a program on this computer, or a service on the web.
//
// Callers mount it for one start: empty, or filled in from a known server. It only adds the
// server. Turning it on is a separate step, because that starts the program.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { postJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { Label, Switch } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import {
  CATALOG,
  MCP_FORM_NAME_HELP,
  MCP_FORM_URL_HELP,
  mcpAdvancedConfigured,
  mcpFormLazy,
  mcpFormRemote,
  mcpFormValid,
  mcpNeedsHint,
  mcpRegisterPayload,
  mcpRegisterTitle,
  serverNameOk,
  urlOk,
  type McpFormState,
} from "@/lib/mcp";

const AREA_CLASS =
  "w-full rounded-control border border-line-control bg-surface-raised px-inline py-field-gap font-mono text-xs text-ink-primary outline-none transition-colors placeholder:text-ink-muted hover:border-line-strong focus-visible:ring-2 focus-visible:ring-focus-ring";

export interface McpRegisterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The form as it starts: a known server filled in, or nothing. */
  initial?: McpFormState;
  /** Called with the name after the server was added. */
  onCreated: (name: string) => void;
  /** Called with what the daemon said when it was not. */
  onError: (message: string) => void;
}

export function McpRegisterDialog({ open, onOpenChange, initial, onCreated, onError }: McpRegisterDialogProps) {
  const [state, setState] = React.useState<McpFormState>(initial || {});
  const [submitting, setSubmitting] = React.useState(false);
  const set = (k: string, v: string) => setState((s) => ({ ...s, [k]: v }));
  const name = (state.name || "").trim();
  const remote = mcpFormRemote(state);
  const valid = mcpFormValid(state);
  const nameBad = name !== "" && !serverNameOk(name);
  const urlBad = (state.url || "").trim() !== "" && !urlOk(state.url || "");
  const needs = mcpNeedsHint(CATALOG.find((e) => e.name === initial?.name));

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    try {
      await postJSON("/api/mcp/add", mcpRegisterPayload(state));
      onCreated(name);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{mcpRegisterTitle(initial)}</DialogTitle>
            <DialogDescription>
              {needs ?? "You turn it on afterwards."}
            </DialogDescription>
          </div>
        </DialogHeader>
        <form onSubmit={(e) => void register(e)} className="contents">
          <DialogBody>
            <div className="flex flex-col gap-block">
              <div role="group" aria-label="Where it runs" className="flex flex-wrap gap-field-gap">
                <Button size="sm" variant={remote ? "ghost" : "secondary"} aria-pressed={!remote} onClick={() => set("transport", "stdio")}>
                  A program on this computer
                </Button>
                <Button size="sm" variant={remote ? "secondary" : "ghost"} aria-pressed={remote} onClick={() => set("transport", "http")}>
                  A service on the web
                </Button>
              </div>

              <Field id="mcp-name" label="Name" description={nameBad ? undefined : MCP_FORM_NAME_HELP} error={nameBad ? MCP_FORM_NAME_HELP : undefined}>
                <Input value={state.name || ""} onChange={(e) => set("name", e.target.value)} placeholder="github" autoComplete="off" />
              </Field>

              {remote ? (
                <>
                  <Field id="mcp-url" label="Address" error={urlBad ? MCP_FORM_URL_HELP : undefined}>
                    <Input value={state.url || ""} onChange={(e) => set("url", e.target.value)} placeholder="https://api.example.com/mcp" autoComplete="off" />
                  </Field>
                  <Field id="mcp-headers" label="Headers" description="Only if the service asks for a key. One on each line, as Name: value.">
                    <textarea
                      value={state.headers || ""}
                      onChange={(e) => set("headers", e.target.value)}
                      placeholder="Authorization: Bearer your-key"
                      rows={2}
                      spellCheck={false}
                      className={AREA_CLASS}
                    />
                  </Field>
                </>
              ) : (
                <>
                  <div className="grid gap-block sm:grid-cols-[10rem_minmax(0,1fr)]">
                    <Field id="mcp-command" label="Command">
                      <Input value={state.command || ""} onChange={(e) => set("command", e.target.value)} placeholder="npx" autoComplete="off" className="font-mono text-xs" />
                    </Field>
                    <Field id="mcp-args" label="What follows the command">
                      <Input
                        value={state.args || ""}
                        onChange={(e) => set("args", e.target.value)}
                        placeholder="-y @modelcontextprotocol/server-everything"
                        autoComplete="off"
                        className="font-mono text-xs"
                      />
                    </Field>
                  </div>
                  <Field id="mcp-env" label="Keys and settings" description="Only if the program asks for them. One on each line, as NAME=value. Only this program sees them.">
                    <textarea
                      value={state.env || ""}
                      onChange={(e) => set("env", e.target.value)}
                      placeholder="SERVICE_API_KEY=your-key"
                      rows={Math.max(2, (initial?.env || "").split("\n").length)}
                      spellCheck={false}
                      className={AREA_CLASS}
                    />
                  </Field>
                </>
              )}

              <Disclosure summary="More options" defaultOpen={mcpAdvancedConfigured(initial || {})}>
                <div className="flex flex-col gap-block pt-field-gap">
                  <Field id="mcp-description" label="Description">
                    <Input value={state.description || ""} onChange={(e) => set("description", e.target.value)} placeholder="What it is for" autoComplete="off" />
                  </Field>
                  <Field id="mcp-tool-allow" label="Only these tools" description="Names of tools, with spaces between them. Empty means all of them.">
                    <Input value={state.tool_allow || ""} onChange={(e) => set("tool_allow", e.target.value)} placeholder="create_issue search_code" autoComplete="off" className="font-mono text-xs" />
                  </Field>
                  <div className="flex items-start gap-row-gap">
                    <Switch
                      id="mcp-lazy"
                      checked={mcpFormLazy(state)}
                      onCheckedChange={(on) => set("lazy", on ? "true" : "")}
                      aria-describedby="mcp-lazy-description"
                    />
                    <div className="grid gap-1">
                      <Label htmlFor="mcp-lazy">Offer all its tools as one</Label>
                      <p id="mcp-lazy-description" className="text-xs text-ink-muted">
                        For a server with very many tools. It keeps the list an agent reads short.
                      </p>
                    </div>
                  </div>
                </div>
              </Disclosure>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!valid || submitting}>
              {submitting && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
              Add server
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
