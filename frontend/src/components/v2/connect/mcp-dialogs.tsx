// The MCP register dialog — ONE implementation, both shells (V2-3g-4).
//
// WHY THIS EXISTS
//
// Registering an MCP server sat inside a hand-rolled `McpModal` on the legacy
// MCP page: a fixed overlay, a manual Escape listener and a `role="dialog"`
// panel with no focus trap and no portal, wrapping the inline `NewServerForm`
// (the stdio/remote transport pair, the name / command / args / URL fields,
// the advanced guardrails block and the Register button). The V2 MCP surface
// needs the same form, and a second copy would be a second place where a
// server is validated, posted and closed.
//
// So the form is a Radix Dialog on the V2 skin, written ONCE, and BOTH shells
// open it: the V2 surface (`components/v2/connect/mcp.tsx`) and the legacy
// page (`features/mcp/components/page.tsx`), which the console still serves
// while the V2 flag is off. The legacy modal is gone (its `role="dialog"`
// debt is paid).
//
// RENDER IT KEYED BY THE TARGET
//
// The dialog owns the form state seeded from `initial` (a catalog entry
// prefills it). Callers render it only while a register form is open, keyed
// by the preset name (or "blank"), so every open starts from its own seed.
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// Every sentence, validation verdict and payload shape comes from `lib/mcp.ts`;
// this file is presentation and the one request the two shells share.
import * as React from "react";
import { Check, KeyRound, Plus, RefreshCw } from "lucide-react";
import { cn } from "@/app/utils";
import { postJSON } from "@/app/api";
import { Badge, Button } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field } from "@/components/ui/v2/field";
import {
  MCP_FORM_ADVANCED_LABEL,
  MCP_FORM_ARGS_HELP,
  MCP_FORM_ARGS_LABEL,
  MCP_FORM_ARGS_PLACEHOLDER,
  MCP_FORM_CANCEL_LABEL,
  MCP_FORM_COMMAND_HELP,
  MCP_FORM_COMMAND_LABEL,
  MCP_FORM_COMMAND_PLACEHOLDER,
  MCP_FORM_DESCRIPTION_HELP,
  MCP_FORM_DESCRIPTION_LABEL,
  MCP_FORM_DESCRIPTION_PLACEHOLDER,
  MCP_FORM_DIALOG_DESCRIPTION,
  MCP_FORM_ENV_HELP,
  MCP_FORM_ENV_LABEL,
  MCP_FORM_ENV_PLACEHOLDER,
  MCP_FORM_HEADERS_HELP,
  MCP_FORM_HEADERS_LABEL,
  MCP_FORM_HEADERS_PLACEHOLDER,
  MCP_FORM_LAZY_LABEL,
  MCP_FORM_NAME_HELP,
  MCP_FORM_NAME_LABEL,
  MCP_FORM_NAME_PLACEHOLDER,
  MCP_FORM_REMOTE_LABEL,
  MCP_REGISTER_BUTTON,
  MCP_FORM_STDIO_LABEL,
  MCP_FORM_TOOL_ALLOW_HELP,
  MCP_FORM_TOOL_ALLOW_LABEL,
  MCP_FORM_TOOL_ALLOW_PLACEHOLDER,
  MCP_FORM_TRANSPORT_LABEL,
  MCP_FORM_URL_HELP,
  MCP_FORM_URL_LABEL,
  MCP_FORM_URL_PLACEHOLDER,
  mcpAdvancedConfigured,
  mcpAdvancedSummary,
  mcpFormLazy,
  mcpFormRemote,
  mcpFormValid,
  mcpRegisterPayload,
  mcpRegisterTitle,
  serverNameOk,
  urlOk,
  type McpFormState,
} from "@/lib/mcp";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export interface McpRegisterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The seed — a catalog entry's prefill, or undefined for a blank form. */
  initial?: McpFormState;
  /** Called after `/api/mcp/add` answers, with the trimmed name. */
  onCreated: (name: string) => void;
  /** Called with the daemon's message when the post fails. */
  onError: (message: string) => void;
}

/**
 * The shared register dialog: the transport pair, the name / command / args /
 * URL fields, the advanced guardrails block and Register.
 */
export function McpRegisterDialog({
  open,
  onOpenChange,
  initial,
  onCreated,
  onError,
}: McpRegisterDialogProps) {
  const [state, setState] = React.useState<McpFormState>(initial || {});
  const [submitting, setSubmitting] = React.useState(false);
  const set = (k: string, v: string) => setState((s) => ({ ...s, [k]: v }));
  const name = (state.name || "").trim();
  const remote = mcpFormRemote(state);
  const valid = mcpFormValid(state);
  const lazyOn = mcpFormLazy(state);
  const advancedConfigured = mcpAdvancedConfigured(state);
  const nameBad = name !== "" && !serverNameOk(name);
  const urlBad = (state.url || "").trim() !== "" && !urlOk(state.url || "");

  async function register() {
    if (!valid) return;
    setSubmitting(true);
    try {
      await postJSON("/api/mcp/add", mcpRegisterPayload(state));
      onCreated(name);
    } catch (e) {
      onError((e as Error).message);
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
            <DialogDescription>{MCP_FORM_DIALOG_DESCRIPTION}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-block">
            <div
              role="group"
              aria-label={MCP_FORM_TRANSPORT_LABEL}
              className="inline-flex w-fit items-center gap-field-gap rounded-control border border-line-default bg-surface-sunken p-0.5"
            >
              <Button
                size="sm"
                variant={!remote ? "primary" : "ghost"}
                aria-pressed={!remote}
                onClick={() => set("transport", "stdio")}
              >
                {MCP_FORM_STDIO_LABEL}
              </Button>
              <Button
                size="sm"
                variant={remote ? "primary" : "ghost"}
                aria-pressed={remote}
                onClick={() => set("transport", "http")}
              >
                {MCP_FORM_REMOTE_LABEL}
              </Button>
            </div>

            <div className="grid gap-block sm:grid-cols-2">
              <Field
                id="mcp-name"
                label={MCP_FORM_NAME_LABEL}
                description={MCP_FORM_NAME_HELP}
                error={nameBad ? MCP_FORM_NAME_HELP : undefined}
              >
                <input
                  value={state.name || ""}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder={MCP_FORM_NAME_PLACEHOLDER}
                  className={cn(INPUT_CLASS, nameBad && "border-status-bad")}
                />
              </Field>
              {remote ? (
                <Field
                  id="mcp-url"
                  label={MCP_FORM_URL_LABEL}
                  description={MCP_FORM_URL_HELP}
                  error={urlBad ? MCP_FORM_URL_HELP : undefined}
                >
                  <input
                    value={state.url || ""}
                    onChange={(e) => set("url", e.target.value)}
                    placeholder={MCP_FORM_URL_PLACEHOLDER}
                    className={cn(INPUT_CLASS, "font-mono text-xs", urlBad && "border-status-bad")}
                  />
                </Field>
              ) : (
                <Field
                  id="mcp-command"
                  label={MCP_FORM_COMMAND_LABEL}
                  description={MCP_FORM_COMMAND_HELP}
                >
                  <input
                    value={state.command || ""}
                    onChange={(e) => set("command", e.target.value)}
                    placeholder={MCP_FORM_COMMAND_PLACEHOLDER}
                    className={INPUT_CLASS}
                  />
                </Field>
              )}
              {!remote && (
                <Field
                  id="mcp-args"
                  label={MCP_FORM_ARGS_LABEL}
                  description={MCP_FORM_ARGS_HELP}
                >
                  <input
                    value={state.args || ""}
                    onChange={(e) => set("args", e.target.value)}
                    placeholder={MCP_FORM_ARGS_PLACEHOLDER}
                    className={cn(INPUT_CLASS, "font-mono text-xs")}
                  />
                </Field>
              )}
              <Field
                id="mcp-description"
                label={MCP_FORM_DESCRIPTION_LABEL}
                description={MCP_FORM_DESCRIPTION_HELP}
              >
                <input
                  value={state.description || ""}
                  onChange={(e) => set("description", e.target.value)}
                  placeholder={MCP_FORM_DESCRIPTION_PLACEHOLDER}
                  className={INPUT_CLASS}
                />
              </Field>
            </div>

            <Accordion
              type="single"
              collapsible
              defaultValue={advancedConfigured ? "advanced" : undefined}
              className="rounded-control border border-line-default bg-surface-sunken px-inline"
            >
              <AccordionItem value="advanced" className="border-b-0">
                <AccordionTrigger>
                  <span className="flex min-w-0 items-center gap-field-gap">
                    <KeyRound className="size-3.5 shrink-0 text-accent" />
                    <span className="truncate text-xs font-semibold text-ink-primary">
                      {MCP_FORM_ADVANCED_LABEL}
                    </span>
                  </span>
                  <span className="ml-auto shrink-0 text-[11px] font-normal text-ink-muted">
                    {mcpAdvancedSummary(state)}
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="grid gap-block">
                    {remote ? (
                      <Field
                        id="mcp-headers"
                        label={MCP_FORM_HEADERS_LABEL}
                        description={MCP_FORM_HEADERS_HELP}
                      >
                        <textarea
                          value={state.headers || ""}
                          onChange={(e) => set("headers", e.target.value)}
                          placeholder={MCP_FORM_HEADERS_PLACEHOLDER}
                          rows={2}
                          className={cn(INPUT_CLASS, "h-auto py-field-gap font-mono text-xs")}
                        />
                      </Field>
                    ) : (
                      <Field
                        id="mcp-env"
                        label={MCP_FORM_ENV_LABEL}
                        description={MCP_FORM_ENV_HELP}
                      >
                        <textarea
                          value={state.env || ""}
                          onChange={(e) => set("env", e.target.value)}
                          placeholder={MCP_FORM_ENV_PLACEHOLDER}
                          rows={2}
                          className={cn(INPUT_CLASS, "h-auto py-field-gap font-mono text-xs")}
                        />
                      </Field>
                    )}
                    <Field
                      id="mcp-tool-allow"
                      label={MCP_FORM_TOOL_ALLOW_LABEL}
                      description={MCP_FORM_TOOL_ALLOW_HELP}
                    >
                      <input
                        value={state.tool_allow || ""}
                        onChange={(e) => set("tool_allow", e.target.value)}
                        placeholder={MCP_FORM_TOOL_ALLOW_PLACEHOLDER}
                        className={cn(INPUT_CLASS, "font-mono text-xs")}
                      />
                    </Field>
                    <button
                      type="button"
                      onClick={() => set("lazy", lazyOn ? "" : "true")}
                      aria-pressed={lazyOn}
                      className={cn(
                        "flex items-center justify-between rounded-control border px-inline py-row-gap text-left text-xs transition-colors",
                        "outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                        lazyOn
                          ? "border-accent bg-accent/10 text-accent"
                          : "border-line-default bg-surface-raised text-ink-muted hover:text-ink-primary",
                      )}
                    >
                      <span className="inline-flex items-center gap-field-gap">
                        <Check className="size-3.5" />
                        {MCP_FORM_LAZY_LABEL}
                      </span>
                      <Badge tone={lazyOn ? "accent" : "neutral"}>{lazyOn ? "on" : "off"}</Badge>
                    </button>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {MCP_FORM_CANCEL_LABEL}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void register()}
            disabled={!valid || submitting}
          >
            {submitting ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Plus className="size-3.5" />
            )}{" "}
            {MCP_REGISTER_BUTTON}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
