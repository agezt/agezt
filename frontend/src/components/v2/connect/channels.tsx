// V2 Channels — Connect › Channels (V2-3g-3), the third slice of the Connect
// section.
//
// WHY THIS EXISTS
//
// Channels is the communication hub: every channel kind the daemon knows
// (Telegram, email, Slack, WhatsApp Cloud API, the WhatsApp gateway pair, …),
// each holding one or more account-instances, with its live/configured/setup
// badge, its roundtrip verdict, what it carries (transport, direction, media),
// an inline account manager (edit, remove, test, add), a connect form, and a
// cursor-paged delivery log. The legacy page answered with a stack of glass
// cards, a hand-rolled `ChannelModal` + inline `ConnectForm`, and every rule
// copied inline.
//
// This is the same contract on the V2 layer:
//
//   - the census ("N channels · M live · K configured · R round-trip ready ·
//     M carry media") is the page subtitle, NOT a tile row;
//   - a fresh install leads with the start-here chips for the five popular
//     channels, which open the matching card;
//   - the grid is ordered by `channelGridOrder` (live, configured, popular,
//     then alphabetically) and is a LIST of sections — each section names the
//     channel, its status + roundtrip badges, its account count when it has
//     more than one, its description, transport, direction, media chips and
//     docs link, plus the Manage/Connect action that expands its account
//     manager;
//   - a failed read is an `ErrorState` with a retry, the first load is the
//     shared `LoadingState`, and a daemon that knows no channels is the shared
//     `EmptyState`;
//   - the account manager lists each account with its status, its edit and
//     remove actions, its test row (recipient + Send test, live accounts only)
//     and Add account;
//   - the connect form is the shared Radix dialog `./channels-dialogs`, written
//     ONCE and opened by BOTH this surface and the legacy page — the legacy
//     modal is gone;
//   - the delivery log is a section of its own: loading / empty / filtered-empty
//     states, one row per delivery with its 2xx verdict badge and time, "Load 50
//     more", the end marker and a more-error line.
//
// The rules moved UP to `lib/channels.ts` (R2) and the legacy page reads the
// same copy: the row and account view types, the account normaliser, the status
// and roundtrip verdicts, the grid ordering, the counts and the census, the
// media views and directory wording, the account count label, the new-account
// seed, the slug rule, the field-write builder, the save/test/remove/OAuth
// wording and payloads, the gateway and QR readers and the delivery-log row.
import * as React from "react";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ExternalLink,
  Image as ImageIcon,
  Mic,
  Pencil,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  SendHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { cn, fmtDateTime } from "@/app/utils";
import { getJSON, postJSON } from "@/app/api";
import { useWebhookLogPager } from "@/app/cursor-pager";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
import { ChannelConnectDialog } from "./channels-dialogs";
import {
  CHANNEL_ACCOUNT_REMOVED_TOAST,
  CHANNEL_REMOVE_ACCOUNT_TITLE,
  CHANNEL_TEST_LABEL,
  CHANNEL_TEST_NOT_LIVE_TOAST,
  CHANNELS_DELIVERY_EMPTY,
  CHANNELS_DELIVERY_END,
  CHANNELS_DELIVERY_FILTERED_EMPTY,
  CHANNELS_DELIVERY_LOADING,
  CHANNELS_DELIVERY_PAGE,
  CHANNELS_DELIVERY_TITLE,
  CHANNELS_EMPTY_HINT,
  CHANNELS_EMPTY_TITLE,
  CHANNELS_START_HERE,
  POPULAR_CHANNELS,
  channelAccountCountLabel,
  channelAccounts,
  channelCensus,
  channelCounts,
  channelDeliveryLoadMoreLabel,
  channelDeliveryMoreError,
  channelDeliveryRow,
  channelDirectionLabel,
  channelGridOrder,
  channelInstanceKey,
  channelMediaViews,
  channelProblems,
  channelNewAccount,
  channelRemoveConfirm,
  channelRemovePayload,
  channelRoundtrip,
  channelStatus,
  channelTestButtonTitle,
  channelTestFailedToast,
  channelTestPayload,
  channelTestSentToast,
  type ChannelAccount,
  type ChannelRow,
} from "@/lib/channels";

const RECIPIENT_CLASS =
  "h-7 w-40 rounded-control border border-line-control bg-surface-inset px-field-gap text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring";

interface OpenForm {
  row: ChannelRow;
  account: ChannelAccount;
  isNew: boolean;
}

export function ChannelsV2() {
  const [rows, setRows] = React.useState<ChannelRow[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [openKind, setOpenKind] = React.useState("");
  const [form, setForm] = React.useState<OpenForm | null>(null);

  const reload = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await getJSON("/api/channels");
      setRows(res.channels || []);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  // Cursor-paginated webhook delivery log (the journal-backed /api/webhook_log).
  const {
    paged: deliveryRows,
    loading: deliveryLoading,
    loadMore: loadMoreDelivery,
    loadingMore: loadingMoreDelivery,
    moreError: deliveryError,
    hasMore: hasMoreDelivery,
  } = useWebhookLogPager(CHANNELS_DELIVERY_PAGE);

  const ordered = React.useMemo(() => channelGridOrder(rows || []), [rows]);
  const counts = React.useMemo(() => channelCounts(rows || []), [rows]);

  return (
    <Page
      icon={Radio}
      title="Channels"
      description={rows ? channelCensus(rows) : undefined}
      width="wide"
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void reload()}
          disabled={loading || rows === null}
          title="Reload channels"
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
        </Button>
      }
    >
      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : rows === null ? (
        <LoadingState label="Channels" />
      ) : rows.length === 0 ? (
        <EmptyState icon={Radio} title={CHANNELS_EMPTY_TITLE} description={CHANNELS_EMPTY_HINT} />
      ) : (
        <>
          {counts.configured === 0 && (
            <div className="flex flex-col gap-row-gap rounded-control border border-accent/30 bg-accent/5 p-inline">
              <div className="text-sm font-medium text-ink-primary">{CHANNELS_START_HERE}</div>
              <div className="flex flex-wrap gap-row-gap">
                {POPULAR_CHANNELS.map((kind) => {
                  const r = rows.find((x) => x.kind === kind);
                  if (!r) return null;
                  return (
                    <Button
                      key={kind}
                      variant="secondary"
                      size="sm"
                      onClick={() => setOpenKind(kind)}
                    >
                      {r.display}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          <ul aria-label="Channels" className="grid gap-block sm:grid-cols-2 xl:grid-cols-3">
            {ordered.map((r) => {
              const open = openKind === r.kind;
              return (
                <li key={r.kind}>
                  <ChannelCard
                    row={r}
                    open={open}
                    onToggle={() => setOpenKind(open ? "" : r.kind)}
                    onChanged={() => void reload()}
                    onAdd={() =>
                      setForm({ row: r, account: channelNewAccount(r), isNew: true })
                    }
                    onEdit={(account) => setForm({ row: r, account, isNew: false })}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}

      <section
        aria-label={CHANNELS_DELIVERY_TITLE}
        className="flex flex-col gap-inline rounded-control border border-line-subtle bg-surface-raised p-section"
      >
        <div className="flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal text-ink-muted">
          <Send className="size-3.5" /> {CHANNELS_DELIVERY_TITLE}
          {!deliveryLoading && (
            <span className="ml-1 normal-case text-ink-muted/70">({deliveryRows.length})</span>
          )}
        </div>
        {deliveryLoading && deliveryRows.length === 0 ? (
          <p className="text-xs text-ink-muted">{CHANNELS_DELIVERY_LOADING}</p>
        ) : deliveryRows.length === 0 && !hasMoreDelivery ? (
          <p className="text-xs text-ink-muted">{CHANNELS_DELIVERY_EMPTY}</p>
        ) : (
          <>
            {deliveryRows.length === 0 && (
              <p className="text-xs text-ink-muted">{CHANNELS_DELIVERY_FILTERED_EMPTY}</p>
            )}
            {deliveryRows.length > 0 && (
              <ul aria-label="Delivery log entries" className="divide-y divide-line-subtle">
                {deliveryRows.map((raw, i) => {
                  const d = channelDeliveryRow(raw);
                  return (
                    <li key={d.seq || i} className="flex items-center gap-row-gap py-row-gap text-xs">
                      <span className="font-mono text-ink-primary">{d.channel}</span>
                      <span className="shrink-0 text-ink-muted">{d.event}</span>
                      <Badge tone={d.ok ? "good" : "bad"}>{d.statusCode}</Badge>
                      {d.ts != null && (
                        <span className="ml-auto shrink-0 text-ink-muted">{fmtDateTime(d.ts)}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex flex-col items-center gap-1 border-t border-line-subtle px-inline py-row-gap">
              {hasMoreDelivery ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadMoreDelivery()}
                  disabled={loadingMoreDelivery}
                  aria-busy={loadingMoreDelivery || undefined}
                >
                  {loadingMoreDelivery
                    ? CHANNELS_DELIVERY_LOADING
                    : channelDeliveryLoadMoreLabel(CHANNELS_DELIVERY_PAGE)}
                </Button>
              ) : (
                <p className="text-xs text-ink-muted">{CHANNELS_DELIVERY_END}</p>
              )}
              {deliveryError && (
                <p className="text-[11px] text-status-bad" role="alert">
                  {channelDeliveryMoreError(deliveryError)}
                </p>
              )}
            </div>
          </>
        )}
      </section>

      {form && (
        <ChannelConnectDialog
          key={`${channelInstanceKey(form.row.kind, form.account.label)}${form.isNew ? "#new" : ""}`}
          open
          onOpenChange={(next) => {
            if (!next) setForm(null);
          }}
          row={form.row}
          account={form.account}
          isNew={form.isNew}
          onSaved={() => void reload()}
        />
      )}
    </Page>
  );
}

/** One channel card: its badges, its transport/direction/media line, and its
 * account manager once opened. */
function ChannelCard({
  row,
  open,
  onToggle,
  onChanged,
  onAdd,
  onEdit,
}: {
  row: ChannelRow;
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
  onAdd: () => void;
  onEdit: (account: ChannelAccount) => void;
}) {
  const accts = channelAccounts(row);
  const status = channelStatus(row.live, row.configured, row.probe?.roundtrip_status);
  const roundtrip = channelRoundtrip(row.probe, row.configured);
  const problems = channelProblems(accts);
  const media = channelMediaViews(row.media);
  return (
    <section
      aria-label={row.display}
      className="flex flex-col gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline"
    >
      <header className="flex items-start gap-row-gap">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-row-gap">
            <h2 className="text-sm font-semibold text-ink-primary">{row.display}</h2>
            <Badge tone={status.tone}>
              {status.live && (
                <span className="size-1.5 animate-pulse rounded-full bg-status-good" />
              )}
              {status.label}
            </Badge>
            {roundtrip && (
              <Badge tone={roundtrip.tone} title={roundtrip.title}>
                {roundtrip.label}
              </Badge>
            )}
            {accts.length > 1 && (
              <span className="text-[11px] text-ink-muted">
                {channelAccountCountLabel(accts)}
              </span>
            )}
          </div>
          {row.description && (
            <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-muted">{row.description}</p>
          )}
          {problems.map((problem) => (
            <p key={problem} role="alert" className="mt-0.5 break-words text-xs text-status-warn">
              {problem}
            </p>
          ))}
          <div className="mt-row-gap flex flex-wrap items-center gap-row-gap text-xs text-ink-muted">
            {row.transport && <Badge tone="neutral">{row.transport}</Badge>}
            <span className="inline-flex items-center gap-1">
              {row.duplex ? (
                <ArrowLeftRight className="size-3" />
              ) : (
                <ArrowRight className="size-3" />
              )}
              {channelDirectionLabel(row.duplex)}
            </span>
            {media.map((m) => (
              <span
                key={m.kind}
                title={m.title}
                className={cn(
                  "inline-flex items-center gap-0.5 rounded-control px-1.5 py-0.5",
                  m.kind === "image" ? "bg-accent/10 text-accent" : "bg-accent2/10 text-accent2",
                )}
              >
                {m.kind === "image" ? (
                  <ImageIcon className="size-2.5" />
                ) : (
                  <Mic className="size-2.5" />
                )}
                <DirArrows direction={m.direction} />
              </span>
            ))}
            {row.docs_url && (
              <a
                href={row.docs_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-accent hover:underline"
              >
                docs <ExternalLink className="size-2.5" />
              </a>
            )}
          </div>
        </div>
        <Button variant={open ? "secondary" : "ghost"} size="sm" onClick={onToggle}>
          {open ? <X className="size-3.5" /> : <QrCode className="size-3.5" />}
          {row.configured ? "Manage" : "Connect"}
        </Button>
      </header>

      {open && (
        <AccountManager row={row} onChanged={onChanged} onAdd={onAdd} onEdit={onEdit} />
      )}
    </section>
  );
}

function DirArrows({ direction }: { direction: "in" | "out" | "both" }) {
  if (direction === "both") return <ArrowLeftRight className="size-2.5" />;
  if (direction === "out") return <ArrowUp className="size-2.5" />;
  return <ArrowDown className="size-2.5" />;
}

/** A channel's accounts — all run at once — with edit / remove / test / add. */
function AccountManager({
  row,
  onChanged,
  onAdd,
  onEdit,
}: {
  row: ChannelRow;
  onChanged: () => void;
  onAdd: () => void;
  onEdit: (account: ChannelAccount) => void;
}) {
  const { toast, confirm } = useUI();
  const accounts = channelAccounts(row);
  const [testTo, setTestTo] = React.useState("");
  const [testingKey, setTestingKey] = React.useState("");

  async function removeAccount(label: string) {
    const ok = await confirm(channelRemoveConfirm(row.display, label));
    if (!ok) return;
    try {
      await postJSON("/api/channel/account/remove", channelRemovePayload(row.kind, label));
      toast(CHANNEL_ACCOUNT_REMOVED_TOAST, "success");
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function testAccount(label: string, live?: boolean) {
    if (!live) {
      toast(CHANNEL_TEST_NOT_LIVE_TOAST, "info");
      return;
    }
    const key = channelInstanceKey(row.kind, label);
    setTestingKey(key);
    try {
      await postJSON("/api/send", channelTestPayload(row.kind, label, testTo));
      toast(channelTestSentToast(row.display, label), "success");
    } catch (e) {
      toast(channelTestFailedToast(row.display, (e as Error).message), "error");
    } finally {
      setTestingKey("");
    }
  }

  return (
    <div className="flex flex-col gap-row-gap border-t border-line-subtle pt-row-gap">
      {accounts.map((a) => {
        const key = channelInstanceKey(row.kind, a.label);
        const status = channelStatus(a.live, a.configured, a.probe?.roundtrip_status);
        const roundtrip = channelRoundtrip(a.probe, a.configured);
        return (
          <div
            key={key}
            className="rounded-control border border-line-subtle bg-surface-sunken p-row-gap"
          >
            <div className="flex flex-wrap items-center gap-row-gap">
              <span className="font-mono text-xs text-ink-primary">{a.label || "default"}</span>
              <Badge tone={status.tone}>
                {status.live && (
                  <span className="size-1.5 animate-pulse rounded-full bg-status-good" />
                )}
                {status.label}
              </Badge>
              {roundtrip && (
                <Badge tone={roundtrip.tone} title={roundtrip.title}>
                  {roundtrip.label}
                </Badge>
              )}
              <div className="ml-auto flex items-center gap-row-gap">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onEdit(a)}
                  title="Edit account"
                >
                  <Pencil className="size-3.5" /> Edit
                </Button>
                {a.label !== "" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void removeAccount(a.label)}
                    title={CHANNEL_REMOVE_ACCOUNT_TITLE}
                    aria-label={CHANNEL_REMOVE_ACCOUNT_TITLE}
                  >
                    <Trash2 className="size-3.5 text-status-bad" />
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-row-gap flex flex-wrap items-center gap-row-gap">
              <span className="text-xs text-ink-muted">{CHANNEL_TEST_LABEL}</span>
              {row.duplex && (
                <input
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="recipient / chat id"
                  aria-label="Test recipient"
                  className={RECIPIENT_CLASS}
                />
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={!!testingKey || !a.live}
                onClick={() => void testAccount(a.label, a.live)}
                title={channelTestButtonTitle(a.live)}
              >
                {testingKey === key ? (
                  <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                  <SendHorizontal className="size-3.5" />
                )}
                Send test
              </Button>
            </div>
          </div>
        );
      })}

      <Button variant="ghost" size="sm" onClick={onAdd}>
        <Plus className="size-3.5" /> Add account
      </Button>
    </div>
  );
}
