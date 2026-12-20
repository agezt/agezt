// page.tsx — channels page + helpers + sub-components (extracted from Channels.tsx). Day 23 god file split.
//
// V2-3g-3 moved the rules UP to `lib/channels.ts` and the connect form to the
// shared Radix dialog `components/v2/connect/channels-dialogs.tsx` (which the
// V2 surface opens too): the hand-rolled modal, the inline form and every
// local rule copy are gone. The page keeps its own chrome.

import { useEffect, useState } from "react";
import {
  Radio, RefreshCw, ExternalLink, SendHorizontal,
  Image as ImageIcon, Mic, ArrowDown, ArrowUp, ArrowLeftRight, ArrowRight,
  Plus, Pencil, Trash2, X, QrCode, Send,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Page } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SkeletonList } from "@/components/ui/skeleton";
import { useUI } from "@/components/ui/feedback";
import { useWebhookLogPager } from "@/app/cursor-pager";
import { LogHistoryPanel } from "@/components/LogHistoryPanel";
import { ChannelConnectDialog } from "@/components/v2/connect/channels-dialogs";
import {
  CHANNEL_ACCOUNT_REMOVED_TOAST,
  CHANNEL_REMOVE_ACCOUNT_TITLE,
  CHANNEL_TEST_LABEL,
  CHANNEL_TEST_NOT_LIVE_TOAST,
  CHANNELS_DELIVERY_TITLE,
  POPULAR_CHANNELS,
  channelAccountCountLabel,
  channelAccounts,
  channelCensus,
  channelCounts,
  channelDeliveryRow,
  channelGridOrder,
  channelInstanceKey,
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
  type ChannelProbe,
  type ChannelRow,
  type MediaCaps,
} from "@/lib/channels";

function DirArrows({ inbound, outbound }: { inbound?: boolean; outbound?: boolean }) {
  if (inbound && outbound) return <ArrowLeftRight className="size-2.5" />;
  if (outbound) return <ArrowUp className="size-2.5" />;
  return <ArrowDown className="size-2.5" />;
}

// MediaChips shows which non-text modalities a channel carries and in which direction.
function MediaChips({ media }: { media?: MediaCaps }) {
  if (!media) return null;
  const img = media.image_in || media.image_out;
  const voice = media.voice_in || media.voice_out;
  if (!img && !voice) return null;
  return (
    <>
      {img && (
        <span
          className="inline-flex items-center gap-0.5 rounded bg-accent/10 px-1.5 py-0.5 text-accent"
          title={`Image ${media.image_in ? "receive" : ""}${media.image_in && media.image_out ? " + " : ""}${media.image_out ? "send" : ""}`}
        >
          <ImageIcon className="size-2.5" />
          <DirArrows inbound={media.image_in} outbound={media.image_out} />
        </span>
      )}
      {voice && (
        <span
          className="inline-flex items-center gap-0.5 rounded bg-accent2/10 px-1.5 py-0.5 text-accent2"
          title={`Voice ${media.voice_in ? "receive" : ""}${media.voice_in && media.voice_out ? " + " : ""}${media.voice_out ? "send" : ""}`}
        >
          <Mic className="size-2.5" />
          <DirArrows inbound={media.voice_in} outbound={media.voice_out} />
        </span>
      )}
    </>
  );
}

function StatusBadge({ live, configured }: { live?: boolean; configured?: boolean }) {
  const s = channelStatus(live, configured);
  return (
    <Badge variant={s.tone}>
      {s.live && <span className="size-1.5 animate-pulse rounded-full bg-good" />} {s.label}
    </Badge>
  );
}

function RoundtripBadge({ probe, configured }: { probe?: ChannelProbe; configured?: boolean }) {
  const v = channelRoundtrip(probe, configured);
  if (!v) return null;
  return <Badge variant={v.tone} title={v.title}>{v.label}</Badge>;
}

// AccountManager — lists a channel's accounts (all run simultaneously, no single
// "active") with add / edit / remove / test, and the shared connect dialog.
function AccountManager({ row, onChanged }: { row: ChannelRow; onChanged: () => void }) {
  const { toast, confirm } = useUI();
  const accounts = channelAccounts(row);
  const [activeForm, setActiveForm] = useState<{ account: ChannelAccount; isNew: boolean } | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testingKey, setTestingKey] = useState<string>("");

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
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2">
      {accounts.map((a) => {
        const key = channelInstanceKey(row.kind, a.label);
        return (
          <div key={key} className="rounded-md border border-border/40 bg-background/30 p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-foreground">{a.label || "default"}</span>
              <StatusBadge live={a.live} configured={a.configured} />
              <RoundtripBadge probe={a.probe} configured={a.configured} />
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => setActiveForm({ account: a, isNew: false })}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                {a.label !== "" && (
                  <Button variant="ghost" size="sm" onClick={() => removeAccount(a.label)} title={CHANNEL_REMOVE_ACCOUNT_TITLE}>
                    <Trash2 className="size-3.5 text-bad" />
                  </Button>
                )}
              </div>
            </div>

            {/* Per-account test row. */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">{CHANNEL_TEST_LABEL}</span>
              {row.duplex && (
                <Input
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="recipient / chat id"
                  aria-label="Test recipient"
                  className="h-7 w-40 text-xs"
                />
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={!!testingKey || !a.live}
                onClick={() => testAccount(a.label, a.live)}
                title={channelTestButtonTitle(a.live)}
              >
                {testingKey === key ? <RefreshCw className="size-3.5 animate-spin" /> : <SendHorizontal className="size-3.5" />}
                Send test
              </Button>
            </div>
          </div>
        );
      })}

      <Button variant="ghost" size="sm" onClick={() => setActiveForm({ account: channelNewAccount(row), isNew: true })}>
        <Plus className="size-3.5" /> Add account
      </Button>

      {activeForm && (
        <ChannelConnectDialog
          key={`${channelInstanceKey(row.kind, activeForm.account.label)}${activeForm.isNew ? "#new" : ""}`}
          open
          onOpenChange={(next) => {
            if (!next) setActiveForm(null);
          }}
          row={row}
          account={activeForm.account}
          isNew={activeForm.isNew}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}

// Channels — a hub to connect communication channels. Each channel can hold
// SEVERAL accounts (e.g. multiple email mailboxes or Telegram bots), all running
// at once; values persist to the Config Center (secrets to the vault) and apply
// on the next restart.
export function Channels() {
  const [rows, setRows] = useState<ChannelRow[] | null>(null);
  const [err, setErr] = useState("");
  const [openKind, setOpenKind] = useState<string>("");

  // Cursor-paginated webhook delivery log (the journal-backed /api/webhook_log).
  const {
    paged: deliveryRows,
    loading: deliveryLoading,
    loadMore: loadMoreDelivery,
    loadingMore: loadingMoreDelivery,
    moreError: deliveryError,
    hasMore: hasMoreDelivery,
  } = useWebhookLogPager(50);

  async function load() {
    try {
      const res = await getJSON("/api/channels");
      setRows(res.channels || []);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  const counts = channelCounts(rows || []);
  // Grid order: what's live/configured first (yours), then the popular five
  // (the likely next connect), then the long tail alphabetically.
  const ordered = channelGridOrder(rows || []);

  return (
    <Page
      icon={Radio}
      title="Channels"
      description={rows ? channelCensus(rows) : undefined}
      actions={
        <Button variant="ghost" size="sm" onClick={load} disabled={rows === null}>
          <RefreshCw className={cn("size-3.5", rows === null && "animate-spin")} /> Refresh
        </Button>
      }
      width="wide"
    >
      {/* No metric row: Total / Live / Configured / Roundtrip / Media are the
          page subtitle, one line above. Five cards restating the sentence
          directly beneath it is the page saying everything twice. */}

      {err ? (
        <div className="text-xs text-bad">{err}</div>
      ) : rows === null ? (
        <SkeletonList count={6} lines={2} />
      ) : (
        <>
        {counts.configured === 0 && (
          <div className="rounded-xl border border-accent/30 bg-accent/5 p-3">
            <div className="text-sm font-medium">Nothing connected yet — start with one of these:</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {POPULAR_CHANNELS.map((kind) => {
                const r = rows.find((x) => x.kind === kind);
                if (!r) return null;
                return (
                  <button
                    key={kind}
                    onClick={() => setOpenKind(kind)}
                    className="rounded-md border border-accent/40 bg-card px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent hover:text-white"
                  >
                    {r.display}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {ordered.map((r) => {
            const accts = channelAccounts(r);
            const open = openKind === r.kind;
            return (
              <Card key={r.kind} glass className="p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-foreground">{r.display}</span>
                      <StatusBadge live={r.live} configured={r.configured} />
                      <RoundtripBadge probe={r.probe} configured={r.configured} />
                      {accts.length > 1 && (
                        <span className="text-xs text-muted">{channelAccountCountLabel(accts)}</span>
                      )}
                    </div>
                    {r.description && <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{r.description}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                      {r.transport && <span className="rounded bg-panel px-1.5 py-0.5">{r.transport}</span>}
                      <span className="inline-flex items-center gap-1">
                        {r.duplex ? <ArrowLeftRight className="size-3" /> : <ArrowRight className="size-3" />}
                        {r.duplex ? "two-way" : "outbound only"}
                      </span>
                      <MediaChips media={r.media} />
                      {r.docs_url && (
                        <a
                          href={r.docs_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-accent hover:text-accent2"
                        >
                          docs <ExternalLink className="size-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                  <Button variant={open ? "default" : "ghost"} size="sm" onClick={() => setOpenKind(open ? "" : r.kind)}>
                    {open ? <X className="size-3.5" /> : <QrCode className="size-3.5" />}
                    {r.configured ? "Manage" : "Connect"}
                  </Button>
                </div>

                {open && <AccountManager row={r} onChanged={load} />}
              </Card>
            );
          })}
        </div>
        </>
      )}

      <LogHistoryPanel
        icon={Send}
        title={CHANNELS_DELIVERY_TITLE}
        rows={deliveryRows}
        loading={deliveryLoading}
        loadMore={loadMoreDelivery}
        loadingMore={loadingMoreDelivery}
        moreError={deliveryError}
        hasMore={hasMoreDelivery}
        pageSize={50}
        renderRow={(r) => {
          const d = channelDeliveryRow(r);
          return (
            <>
              <span className="font-mono text-foreground">{d.channel}</span>
              <span className="shrink-0 text-muted">{d.event}</span>
              <Badge variant={d.ok ? "good" : "bad"}>{d.statusCode}</Badge>
            </>
          );
        }}
      />
    </Page>
  );
}
