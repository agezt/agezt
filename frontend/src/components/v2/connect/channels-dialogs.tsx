// The channel connect dialog — ONE implementation, both shells (V2-3g-3).
//
// WHY THIS EXISTS
//
// Adding or editing a channel account sat inside a hand-rolled `ChannelModal`
// on the legacy Channels page: a fixed overlay, a manual Escape listener and a
// `role="dialog"` panel with no focus trap and no portal, wrapping the inline
// `ConnectForm` (the guided "what you'll need" list, the account label, the
// field inputs, the OAuth "Connect with X" flow and the WhatsApp gateway
// QR/probe pair). The V2 Channels surface needs the same form, and a second
// copy of it would be a second place where an account is validated, posted and
// closed.
//
// So the form is a Radix Dialog on the V2 skin, written ONCE, and BOTH shells
// open it: the V2 surface (`components/v2/connect/channels.tsx`) and the
// legacy page (`features/channels/components/page.tsx`), which the console
// still serves while the V2 flag is off. The legacy modal is gone.
//
// RENDER IT KEYED BY THE TARGET ACCOUNT
//
// The dialog owns the label draft, the field draft, the OAuth and gateway
// probes built from what it was opened WITH. Callers render it only while an
// account form is open, keyed by the channel and account label, so every new
// target starts from its own seed.
//
// WHAT IS A RULE AND WHAT IS A PANEL
//
// Every sentence, validation verdict and payload shape comes from
// `lib/channels.ts`; this file is presentation and the network calls the two
// shells share.
import * as React from "react";
import {
  Check,
  ExternalLink,
  KeyRound,
  ListChecks,
  QrCode,
  Radio,
  RefreshCw,
  Save,
} from "lucide-react";
import { cn } from "@/app/utils";
import { postJSON } from "@/app/api";
import { useUI } from "@/components/ui/feedback";
import { Button } from "@/components/ui/v2/button";
import { Label } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import {
  CHANNEL_GATEWAY_PROBE_FAILED,
  CHANNEL_NO_FIELDS,
  CHANNEL_OAUTH_AUTHORIZE_FAILED,
  CHANNEL_OAUTH_CONNECTED,
  CHANNEL_OAUTH_OPENING,
  CHANNEL_OAUTH_START_FAILED,
  CHANNEL_OAUTH_TIMED_OUT,
  CHANNEL_OAUTH_WAITING,
  CHANNEL_QR_ALT,
  CHANNEL_QR_CAPTION,
  CHANNEL_SAVE_HINT,
  CHANNEL_STEPS_TITLE,
  CHANNEL_ACCOUNT_NAME_PLACEHOLDER,
  channelAccountNameError,
  channelAccountTitle,
  channelDraftSeed,
  channelFieldWrites,
  channelGatewayArgs,
  channelGatewayResult,
  channelGatewayVerdict,
  channelIsOAuth,
  channelIsQR,
  channelOAuthConnectedToast,
  channelOAuthInstance,
  channelOAuthInstanceField,
  channelOAuthProblem,
  channelOAuthRedirectURI,
  channelOAuthStartPayload,
  channelOAuthStatusPayload,
  channelQrResult,
  channelQrVisible,
  channelSaveToast,
  channelShowSteps,
  type ChannelAccount,
  type ChannelOAuthStartBody,
  type ChannelRow,
} from "@/lib/channels";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

// How long the OAuth flow waits between status polls, and how many polls it
// takes before it gives up (~2.5 min).
const OAUTH_POLL_ATTEMPTS = 75;
const OAUTH_POLL_MS = 2000;

export interface ChannelConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The channel the account belongs to. */
  row: ChannelRow;
  /** The account being added or edited (the label seed and its fields). */
  account: ChannelAccount;
  /** True while adding an account (the label field is shown). */
  isNew: boolean;
  /** Called after a save or an OAuth connection, before the dialog closes. */
  onSaved: () => void;
}

/**
 * The shared connect dialog: the guided setup steps, the account label (when
 * adding), the OAuth "Connect with X" panel, the account fields, the gateway
 * QR/probe pair and Save.
 */
export function ChannelConnectDialog({
  open,
  onOpenChange,
  row,
  account,
  isNew,
  onSaved,
}: ChannelConnectDialogProps) {
  const { toast } = useUI();
  const [label, setLabel] = React.useState(account.label);
  const [draft, setDraft] = React.useState<Record<string, string>>(() => channelDraftSeed(account));
  const [saving, setSaving] = React.useState(false);
  const [showSteps, setShowSteps] = React.useState(() => channelShowSteps(row, isNew));
  const [gw, setGw] = React.useState<{
    checking?: boolean;
    connected?: boolean;
    status?: string;
    error?: string;
  }>({});
  const [qr, setQr] = React.useState<{ loading?: boolean; img?: string; error?: string }>({});
  const [oauth, setOAuth] = React.useState<{
    clientId: string;
    clientSecret: string;
    instance: string;
    busy?: boolean;
    status?: string;
    error?: string;
  }>(() => ({
    clientId: "",
    clientSecret: "",
    instance: channelOAuthInstance(account, row.kind),
  }));

  React.useEffect(() => {
    if (!open) return;
    setLabel(account.label);
    setDraft(channelDraftSeed(account));
    setShowSteps(channelShowSteps(row, isNew));
    setGw({});
    setQr({});
    setOAuth({
      clientId: "",
      clientSecret: "",
      instance: channelOAuthInstance(account, row.kind),
    });
    // The dialog is re-seeded whenever it is (re)opened for an account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, row.kind, account, isNew]);

  const isQR = channelIsQR(row);
  const isOAuth = channelIsOAuth(row);
  const instanceField = channelOAuthInstanceField(row.kind);
  const redirectURI = channelOAuthRedirectURI(
    typeof window !== "undefined" ? window.location.origin : "",
  );

  async function startOAuth() {
    const problem = channelOAuthProblem(row.kind, label, oauth);
    if (problem) {
      toast(problem, "error");
      return;
    }
    const lbl = label.trim();
    const payload: ChannelOAuthStartBody = channelOAuthStartPayload(
      row.kind,
      lbl,
      oauth,
      redirectURI,
    );
    setOAuth((o) => ({ ...o, busy: true, status: CHANNEL_OAUTH_OPENING, error: undefined }));
    try {
      const r = await postJSON("/api/channel/oauth/start", payload);
      if (!r.authorize_url || !r.state) throw new Error(CHANNEL_OAUTH_START_FAILED);
      window.open(r.authorize_url, "_blank", "noopener,noreferrer");
      setOAuth((o) => ({ ...o, status: CHANNEL_OAUTH_WAITING }));
      for (let i = 0; i < OAUTH_POLL_ATTEMPTS; i++) {
        await new Promise((res) => setTimeout(res, OAUTH_POLL_MS));
        const st = await postJSON("/api/channel/oauth/status", channelOAuthStatusPayload(r.state));
        if (st.status === "done") {
          const t = channelOAuthConnectedToast(row.display, lbl);
          toast(t.message, t.kind);
          setOAuth((o) => ({ ...o, busy: false, status: CHANNEL_OAUTH_CONNECTED }));
          onSaved();
          onOpenChange(false);
          return;
        }
        if (st.status === "error") {
          throw new Error(st.error || CHANNEL_OAUTH_AUTHORIZE_FAILED);
        }
      }
      throw new Error(CHANNEL_OAUTH_TIMED_OUT);
    } catch (e) {
      setOAuth((o) => ({ ...o, busy: false, status: undefined, error: (e as Error).message }));
    }
  }

  async function checkGateway() {
    setGw({ checking: true });
    try {
      const r = await postJSON("/api/whatsappgw/status", channelGatewayArgs(draft));
      setGw(channelGatewayResult(r));
    } catch (e) {
      setGw({ error: (e as Error).message || CHANNEL_GATEWAY_PROBE_FAILED });
    }
  }

  async function showQR() {
    setQr({ loading: true });
    try {
      const r = await postJSON("/api/whatsappgw/qr", channelGatewayArgs(draft));
      setQr(channelQrResult(r));
    } catch (e) {
      setQr({ error: (e as Error).message });
    }
  }

  async function save() {
    const bad = channelAccountNameError(label);
    if (bad) {
      toast(bad, "error");
      return;
    }
    setSaving(true);
    try {
      const lbl = label.trim();
      const writes = channelFieldWrites(account, draft, row.kind, lbl);
      for (const w of writes) {
        await postJSON("/api/channel/account/set", w);
      }
      const t = channelSaveToast(row.display, lbl, writes.length);
      toast(t.message, t.kind);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const verdict = channelGatewayVerdict(gw);

  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent size="md">
        <DialogHeader>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line-default bg-surface-sunken">
            <Radio className="size-4 text-ink-muted" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{channelAccountTitle(row.display, isNew, account.label)}</DialogTitle>
            <DialogDescription>{CHANNEL_SAVE_HINT}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-block">
            {!!row.setup_steps?.length && (
              <div className="rounded-control border border-line-subtle bg-surface-sunken">
                <div className="flex items-center gap-field-gap px-inline py-row-gap">
                  <button
                    type="button"
                    onClick={() => setShowSteps((v) => !v)}
                    aria-expanded={showSteps}
                    className="inline-flex items-center gap-row-gap text-xs text-ink-muted outline-none transition-colors hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    <ListChecks className="size-3.5" /> {CHANNEL_STEPS_TITLE}
                  </button>
                  {row.docs_url && (
                    <a
                      href={row.docs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-auto inline-flex items-center gap-0.5 text-xs text-accent hover:underline"
                    >
                      docs <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
                {showSteps && (
                  <ol className="list-decimal space-y-1 px-7 pb-row-gap text-xs text-ink-muted">
                    {(row.setup_steps ?? []).map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {isNew && (
              <div className="grid gap-field-gap">
                <Label htmlFor="channel-account-name">Account name (optional)</Label>
                <input
                  id="channel-account-name"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={CHANNEL_ACCOUNT_NAME_PLACEHOLDER}
                  aria-label="Account name"
                  autoComplete="off"
                  className={INPUT_CLASS}
                />
              </div>
            )}

            {isOAuth && (
              <div className="flex flex-col gap-field-gap rounded-control border border-accent/40 bg-accent/5 p-block">
                <div className="flex items-center gap-field-gap text-xs font-medium text-ink-primary">
                  <KeyRound className="size-3.5" /> Connect with {row.display}
                </div>
                {instanceField && (
                  <input
                    value={oauth.instance}
                    onChange={(e) => setOAuth((o) => ({ ...o, instance: e.target.value }))}
                    placeholder="Instance URL — e.g. https://mastodon.social"
                    aria-label="Server instance URL"
                    autoComplete="off"
                    className={cn(INPUT_CLASS, "font-mono text-xs")}
                  />
                )}
                <input
                  value={oauth.clientId}
                  onChange={(e) => setOAuth((o) => ({ ...o, clientId: e.target.value }))}
                  placeholder="OAuth client id"
                  aria-label="OAuth client id"
                  autoComplete="off"
                  className={cn(INPUT_CLASS, "font-mono text-xs")}
                />
                <input
                  type="password"
                  value={oauth.clientSecret}
                  onChange={(e) => setOAuth((o) => ({ ...o, clientSecret: e.target.value }))}
                  placeholder="OAuth client secret"
                  aria-label="OAuth client secret"
                  autoComplete="off"
                  className={cn(INPUT_CLASS, "font-mono text-xs")}
                />
                <p className="text-xs text-ink-muted">
                  Redirect URL (add this to your OAuth app):{" "}
                  <code className="font-mono text-ink-primary">{redirectURI}</code>
                </p>
                <div className="flex flex-wrap items-center gap-row-gap">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!!oauth.busy}
                    onClick={() => void startOAuth()}
                  >
                    {oauth.busy ? (
                      <RefreshCw className="size-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="size-3.5" />
                    )}{" "}
                    Connect with {row.display}
                  </Button>
                  {oauth.status && <span className="text-[11px] text-ink-muted">{oauth.status}</span>}
                  {oauth.error && (
                    <span className="text-[11px] text-status-bad" role="alert">
                      {oauth.error}
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted">…or paste a token manually below.</p>
              </div>
            )}

            {(account.fields ?? []).length === 0 && (
              <p className="text-xs text-ink-muted">{CHANNEL_NO_FIELDS}</p>
            )}
            {(account.fields ?? []).map((f) => (
              <div key={f.env} className="grid gap-field-gap">
                <div className="flex items-center gap-field-gap">
                  <Label htmlFor={`channel-field-${f.env}`}>{f.label}</Label>
                  {f.required && (
                    <>
                      <span aria-hidden="true" className="text-status-bad">
                        *
                      </span>
                      <span className="sr-only">required</span>
                    </>
                  )}
                  {f.env_pinned && (
                    <span className="text-[11px] text-ink-muted">(set in environment)</span>
                  )}
                </div>
                <input
                  id={`channel-field-${f.env}`}
                  type={f.secret ? "password" : "text"}
                  disabled={f.env_pinned}
                  value={draft[f.env] ?? (f.secret ? "" : f.value || "")}
                  placeholder={f.secret ? (f.set ? "•••••••• (stored)" : "") : ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.env]: e.target.value }))}
                  className={cn(INPUT_CLASS, "font-mono text-xs")}
                />
                {f.help && <span className="text-xs text-ink-muted">{f.help}</span>}
              </div>
            ))}

            {isQR && (
              <div className="flex flex-wrap items-center gap-row-gap border-t border-line-subtle pt-row-gap">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!!gw.checking || !draft["AGEZT_WHATSAPPGW_URL"]}
                  onClick={() => void checkGateway()}
                >
                  {gw.checking ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <Check className="size-3.5" />
                  )}{" "}
                  Check connection
                </Button>
                {verdict && (
                  <span
                    className={cn(
                      "text-xs",
                      verdict.kind === "error"
                        ? "text-status-bad"
                        : verdict.kind === "ok"
                          ? "text-status-good"
                          : "text-status-warn",
                    )}
                  >
                    {verdict.text}
                  </span>
                )}
                {channelQrVisible(draft, gw) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!!qr.loading}
                    onClick={() => void showQR()}
                  >
                    {qr.loading ? (
                      <RefreshCw className="size-3.5 animate-spin" />
                    ) : (
                      <QrCode className="size-3.5" />
                    )}{" "}
                    Show QR
                  </Button>
                )}
                {(qr.img || qr.error) && (
                  <div className="w-full pt-1">
                    {qr.img ? (
                      <div className="flex flex-col items-start gap-1">
                        <img
                          src={qr.img}
                          alt={CHANNEL_QR_ALT}
                          className="size-44 rounded-control border border-line-default bg-white p-1.5"
                        />
                        <span className="text-xs text-ink-muted">{CHANNEL_QR_CAPTION}</span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-status-warn">{qr.error}</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={() => void save()}
            title="Save account"
          >
            {saving ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}{" "}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
