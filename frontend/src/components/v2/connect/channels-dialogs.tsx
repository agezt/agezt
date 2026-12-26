// The form that connects a channel or changes one of its accounts: how to get what it
// asks for, its fields, a sign-in where the service has one, and for the WhatsApp gateway
// the check and the QR code.
//
// Callers mount it for one account, keyed by that account, so every target starts from
// its own values.
import * as React from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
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
import { Input } from "@/components/ui/v2/input";
import { SecretInput } from "./secret-input";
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
  channelAbility,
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
  const oauthRunRef = React.useRef(0);
  const oauthTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopOAuthPoll = React.useCallback(() => {
    oauthRunRef.current++;
    if (oauthTimerRef.current !== null) {
      clearTimeout(oauthTimerRef.current);
      oauthTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    if (!open) {
      stopOAuthPoll();
      return;
    }
    stopOAuthPoll();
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
    return stopOAuthPoll;
    // The dialog is re-seeded whenever it is (re)opened for an account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, row.kind, account, isNew, stopOAuthPoll]);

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
    stopOAuthPoll();
    const runId = oauthRunRef.current;
    setOAuth((o) => ({ ...o, busy: true, status: CHANNEL_OAUTH_OPENING, error: undefined }));
    try {
      const r = await postJSON("/api/channel/oauth/start", payload);
      if (runId !== oauthRunRef.current) return;
      if (!r.authorize_url || !r.state) throw new Error(CHANNEL_OAUTH_START_FAILED);
      window.open(r.authorize_url, "_blank", "noopener,noreferrer");
      setOAuth((o) => ({ ...o, status: CHANNEL_OAUTH_WAITING }));
      for (let i = 0; i < OAUTH_POLL_ATTEMPTS; i++) {
        await new Promise<void>((res) => {
          oauthTimerRef.current = setTimeout(() => {
            oauthTimerRef.current = null;
            res();
          }, OAUTH_POLL_MS);
        });
        if (runId !== oauthRunRef.current) return;
        const st = await postJSON("/api/channel/oauth/status", channelOAuthStatusPayload(r.state));
        if (runId !== oauthRunRef.current) return;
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
      if (runId !== oauthRunRef.current) return;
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
  const fields = account.fields ?? [];
  const needed = fields.filter((f) => f.required);
  const optional = fields.filter((f) => !f.required);
  const steps = row.setup_steps ?? [];

  const drawField = (f: (typeof fields)[number]) => {
    const props = {
      disabled: f.env_pinned,
      value: draft[f.env] ?? (f.secret ? "" : f.value || ""),
      placeholder: f.secret && f.set ? "Saved. Type to replace it." : "",
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [f.env]: e.target.value })),
    };
    return (
      <Field
        key={f.env}
        id={`channel-field-${f.env}`}
        label={f.label}
        required={f.required}
        description={
          f.env_pinned || f.help ? (
            <>
              {f.help}
              {f.env_pinned && <span className="block">Set in the environment of AGEZT, so it cannot be changed here.</span>}
            </>
          ) : undefined
        }
      >
        {f.secret ? <SecretInput {...props} what={f.label} /> : <Input {...props} />}
      </Field>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="min-w-0 flex-1">
            <DialogTitle>{channelAccountTitle(row.display, isNew, account.label)}</DialogTitle>
            <DialogDescription>{channelAbility(row)}. {CHANNEL_SAVE_HINT}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-block">
            {(steps.length > 0 || row.docs_url || row.description) && (
              <div className="flex flex-col gap-field-gap text-sm text-ink-secondary">
                {row.description && steps.length === 0 && <p>{row.description}</p>}
                <div className="flex flex-wrap items-center gap-x-block gap-y-field-gap">
                  {steps.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSteps((v) => !v)}
                      aria-expanded={showSteps}
                      className="rounded-control text-sm font-medium text-ink-primary underline decoration-line-control underline-offset-4 outline-none hover:decoration-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring"
                    >
                      {CHANNEL_STEPS_TITLE}
                    </button>
                  )}
                  {row.docs_url && (
                    <a
                      href={row.docs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
                    >
                      Help from {row.display} <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  )}
                </div>
                {showSteps && (
                  <ol className="list-decimal space-y-1 pl-5 marker:text-ink-muted">
                    {steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                )}
                {showSteps && row.description && <p className="text-xs text-ink-muted">{row.description}</p>}
              </div>
            )}

            {isOAuth && (
              <div className="flex flex-col gap-inline rounded-xl bg-surface-sunken p-block">
                <h3 className="text-base font-semibold text-ink-primary">Sign in with {row.display}</h3>
                <p className="break-words text-sm text-ink-muted">
                  Make an app at {row.display} and allow this address in it:{" "}
                  <code className="break-all font-mono text-xs text-ink-primary">{redirectURI}</code>
                </p>
                {instanceField && (
                  <Field id="channel-oauth-instance" label="Address of your server">
                    <Input
                      value={oauth.instance}
                      onChange={(e) => setOAuth((o) => ({ ...o, instance: e.target.value }))}
                      placeholder="https://mastodon.social"
                      autoComplete="off"
                    />
                  </Field>
                )}
                <Field id="channel-oauth-id" label="Client ID">
                  <Input
                    value={oauth.clientId}
                    onChange={(e) => setOAuth((o) => ({ ...o, clientId: e.target.value }))}
                    autoComplete="off"
                  />
                </Field>
                <Field id="channel-oauth-secret" label="Client secret">
                  <SecretInput
                    what="client secret"
                    value={oauth.clientSecret}
                    onChange={(e) => setOAuth((o) => ({ ...o, clientSecret: e.target.value }))}
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-row-gap">
                  <Button disabled={!!oauth.busy} onClick={() => void startOAuth()}>
                    {oauth.busy && <Busy />} Sign in with {row.display}
                  </Button>
                  {oauth.status && (
                    <span className="text-sm text-ink-muted" aria-live="polite">
                      {oauth.status}
                    </span>
                  )}
                  {oauth.error && (
                    <span className="text-sm text-status-bad" role="alert">
                      {oauth.error}
                    </span>
                  )}
                </div>
              </div>
            )}
            {isOAuth && fields.length > 0 && <p className="text-sm text-ink-muted">Or fill in a token you already have.</p>}

            {fields.length === 0 && <p className="text-sm text-ink-muted">{CHANNEL_NO_FIELDS}</p>}
            {needed.map(drawField)}
            {needed.length > 0 && optional.length > 0 && (
              <h3 className="mt-field-gap text-base font-semibold text-ink-primary">Optional</h3>
            )}
            {optional.map(drawField)}

            {isNew && (
              <Field
                id="channel-account-name"
                label="Account name"
                description="Only when you connect more than one. Leave it empty for the main account."
              >
                <Input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={CHANNEL_ACCOUNT_NAME_PLACEHOLDER}
                  autoComplete="off"
                />
              </Field>
            )}

            {isQR && (
              <div className="flex flex-wrap items-center gap-row-gap">
                <Button disabled={!!gw.checking || !draft["AGEZT_WHATSAPPGW_URL"]} onClick={() => void checkGateway()}>
                  {gw.checking && <Busy />} Check connection
                </Button>
                {channelQrVisible(draft, gw) && (
                  <Button disabled={!!qr.loading} onClick={() => void showQR()}>
                    {qr.loading && <Busy />} Show QR
                  </Button>
                )}
                {verdict && (
                  <span
                    role="status"
                    className={cn(
                      "text-sm",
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
                {qr.img && (
                  <figure className="w-full">
                    <img src={qr.img} alt={CHANNEL_QR_ALT} className="size-48 rounded-xl border border-line-default bg-white p-2" />
                    <figcaption className="mt-field-gap text-sm text-ink-muted">{CHANNEL_QR_CAPTION}</figcaption>
                  </figure>
                )}
                {qr.error && <p className="w-full text-sm text-status-warn">{qr.error}</p>}
              </div>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void save()}>
            {saving && <Busy />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Busy() {
  return <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />;
}
