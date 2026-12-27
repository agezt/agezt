// Channels: where people reach the agents, and where the agents write to people.
//
// The connected ones come first, each with its accounts behind "Manage". The rest is a
// list to choose from. What was delivered is a fold at the end: a person looks there only
// when a message did not come.
import * as React from "react";
import { ExternalLink, Plus, RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { useWebhookLogPager } from "@/app/cursor-pager";
import { fmtWhen } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Input } from "@/components/ui/v2/input";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { kindWords } from "@/components/v2/knowledge/words";
import { ChannelConnectDialog } from "./channels-dialogs";
import {
  CHANNEL_ACCOUNT_REMOVED_TOAST,
  CHANNEL_REMOVE_ACCOUNT_TITLE,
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
  channelAbility,
  channelAccountCountLabel,
  channelAccounts,
  channelDeliveryLoadMoreLabel,
  channelDeliveryMoreError,
  channelDeliveryRow,
  channelFilter,
  channelGridOrder,
  channelInstanceKey,
  channelMediaViews,
  channelNewAccount,
  channelProblems,
  channelRemoveConfirm,
  channelRemovePayload,
  channelStatus,
  channelTestButtonTitle,
  channelTestFailedToast,
  channelTestPayload,
  channelTestSentToast,
  type ChannelAccount,
  type ChannelRow,
} from "@/lib/channels";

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
  const [query, setQuery] = React.useState("");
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

  const ordered = React.useMemo(() => channelGridOrder(rows || []), [rows]);
  const connected = ordered.filter((r) => r.live || r.configured);
  const others = ordered.filter((r) => !r.live && !r.configured);
  const found = channelFilter(others, query);
  // A search shows all it finds; without one the experimental channels wait in a fold.
  const front = query.trim() ? found : found.filter((r) => !r.experimental);
  const folded = found.filter((r) => !front.includes(r));

  /** A channel that nobody finished: what was filled in before is kept in the form. */
  function connect(row: ChannelRow) {
    const [account] = channelAccounts(row);
    const started = (account.fields ?? []).some((f) => f.set);
    setForm({ row, account: started ? account : channelNewAccount(row), isNew: true });
  }

  return (
    <Page
      title="Channels"
      description="Where you talk to your agents, and where they write to you."
      className="gap-section"
      actions={
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void reload()}
          disabled={loading || rows === null}
          title="Refresh"
          aria-label="Refresh"
        >
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
        </Button>
      }
    >
      {err ? (
        <ErrorState title="The channels could not be read" message={err} onRetry={() => void reload()} />
      ) : rows === null ? (
        <LoadingState label="Channels" />
      ) : rows.length === 0 ? (
        <EmptyState title={CHANNELS_EMPTY_TITLE} description={CHANNELS_EMPTY_HINT} />
      ) : (
        <>
          {connected.length > 0 && (
            <Section title="Connected">
              <ul aria-label="Connected channels" className="divide-y divide-line-subtle border-y border-line-subtle">
                {connected.map((r) => (
                  <li key={r.kind}>
                    <Connected
                      row={r}
                      open={openKind === r.kind}
                      onToggle={() => setOpenKind(openKind === r.kind ? "" : r.kind)}
                      onChanged={() => void reload()}
                      onAdd={() => setForm({ row: r, account: channelNewAccount(r), isNew: true })}
                      onEdit={(account) => setForm({ row: r, account, isNew: false })}
                    />
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {others.length > 0 && (
            <Section
              title={connected.length > 0 ? "Connect another" : CHANNELS_START_HERE}
              aside={
                <SearchInput
                  label="Search channels"
                  placeholder={`Search ${others.length} channels`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              }
            >
              {found.length === 0 ? (
                <p className="text-sm text-ink-muted">No channel matches “{query.trim()}”.</p>
              ) : (
                <div className="grid gap-block">
                  {front.length > 0 && <Choices label="Channels to connect" rows={front} onPick={connect} />}
                  {folded.length > 0 && (
                    <Disclosure
                      summary={`${folded.length} experimental ${folded.length === 1 ? "channel" : "channels"}`}
                      summaryClassName="-ml-1.5 w-fit text-ink-muted"
                      defaultOpen={front.length === 0}
                    >
                      <p className="mb-row-gap max-w-prose text-sm text-ink-muted">
                        Few people use these, so a fault can go unnoticed. Send a test after you set one up.
                      </p>
                      <Choices label="Experimental channels" rows={folded} onPick={connect} />
                    </Disclosure>
                  )}
                </div>
              )}
            </Section>
          )}
        </>
      )}

      <Deliveries />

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

/** Channels to choose from; a press opens the form of one. */
function Choices({ label, rows, onPick }: { label: string; rows: ChannelRow[]; onPick: (row: ChannelRow) => void }) {
  return (
    <ul aria-label={label} className="grid gap-field-gap sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <li key={r.kind}>
          <button
            type="button"
            onClick={() => onPick(r)}
            aria-label={`Connect ${r.display}`}
            className="flex h-full w-full flex-col rounded-xl border border-line-subtle bg-surface-raised px-inline py-row-gap text-left outline-none transition-colors hover:border-line-control focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <span className="text-sm font-medium text-ink-primary">{r.display}</span>
            <span className="text-xs text-ink-muted">
              {channelAbility(r)}
              {r.experimental && ", experimental"}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One connected channel: its name, what is wrong with it if anything, and its accounts. */
function Connected({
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
  const accounts = channelAccounts(row);
  const status = channelStatus(row.live, row.configured, row.probe?.roundtrip_status);
  const problems = channelProblems(accounts);
  return (
    <section aria-label={row.display} className="py-inline">
      <div className="flex items-start gap-inline">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
            <h3 className="text-base font-semibold text-ink-primary">{row.display}</h3>
            {!status.live && <Badge tone={status.tone}>{status.label}</Badge>}
            {row.experimental && <Badge>Experimental</Badge>}
          </div>
          <p className="text-sm text-ink-muted">
            {accounts.length > 1 ? channelAccountCountLabel(accounts) : channelAbility(row)}
          </p>
          {problems.map((problem) => (
            <p key={problem} role="alert" className="mt-1 max-w-prose break-words text-sm text-status-warn">
              {problem}
            </p>
          ))}
        </div>
        <Button size="sm" onClick={onToggle} aria-expanded={open} aria-label={`Manage ${row.display}`}>
          {open ? "Close" : "Manage"}
        </Button>
      </div>
      {open && <Accounts row={row} accounts={accounts} onChanged={onChanged} onAdd={onAdd} onEdit={onEdit} />}
    </section>
  );
}

/** The accounts of one channel. They all run at the same time. */
function Accounts({
  row,
  accounts,
  onChanged,
  onAdd,
  onEdit,
}: {
  row: ChannelRow;
  accounts: ChannelAccount[];
  onChanged: () => void;
  onAdd: () => void;
  onEdit: (account: ChannelAccount) => void;
}) {
  const { toast, confirm } = useUI();

  async function remove(label: string) {
    if (!(await confirm(channelRemoveConfirm(row.display, label)))) return;
    try {
      await postJSON("/api/channel/account/remove", channelRemovePayload(row.kind, label));
      toast(CHANNEL_ACCOUNT_REMOVED_TOAST, "success");
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const facts = [
    channelAbility({ duplex: row.duplex }),
    ...channelMediaViews(row.media).map((m) => m.title),
    row.transport && `Connection type: ${row.transport}`,
  ].filter(Boolean);

  return (
    <div className="mt-inline flex flex-col gap-inline rounded-xl bg-surface-sunken p-block">
      <ul aria-label={`Accounts of ${row.display}`} className="flex flex-col gap-block">
        {accounts.map((a) => (
          <Account
            key={channelInstanceKey(row.kind, a.label)}
            row={row}
            account={a}
            alone={accounts.length === 1}
            onEdit={() => onEdit(a)}
            onRemove={() => void remove(a.label)}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-block gap-y-field-gap">
        <Button size="sm" onClick={onAdd}>
          <Plus className="size-4" /> Add account
        </Button>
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
      <p className="text-xs text-ink-muted">{facts.join(". ")}.</p>
    </div>
  );
}

function Account({
  row,
  account: a,
  alone,
  onEdit,
  onRemove,
}: {
  row: ChannelRow;
  account: ChannelAccount;
  /** The only account: the state beside the channel's name is already its state. */
  alone: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { toast } = useUI();
  const [to, setTo] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const status = channelStatus(a.live, a.configured, a.probe?.roundtrip_status);
  const name = a.label || "Main account";

  async function test(e: React.FormEvent) {
    e.preventDefault();
    if (!a.live) {
      toast(CHANNEL_TEST_NOT_LIVE_TOAST, "info");
      return;
    }
    setTesting(true);
    try {
      await postJSON("/api/send", channelTestPayload(row.kind, a.label, to));
      toast(channelTestSentToast(row.display, a.label), "success");
    } catch (err) {
      toast(channelTestFailedToast(row.display, (err as Error).message), "error");
    } finally {
      setTesting(false);
    }
  }

  return (
    <li aria-label={name} className="flex flex-wrap items-center gap-x-block gap-y-field-gap">
      <div className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-row-gap">
        <span className="break-words text-sm font-medium text-ink-primary">{name}</span>
        {!alone && !status.live && <Badge tone={status.tone}>{status.label}</Badge>}
      </div>
      <form onSubmit={(e) => void test(e)} className="flex flex-wrap items-center gap-field-gap">
        {row.duplex && (
          <Input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="Send to, for example a chat ID"
            aria-label="Test recipient"
            className="h-8 w-60"
          />
        )}
        <Button type="submit" size="sm" disabled={testing || !a.live} title={channelTestButtonTitle(a.live)}>
          {testing && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
          Send a test
        </Button>
      </form>
      <div className="flex items-center gap-field-gap sm:w-32">
        <Button size="sm" onClick={onEdit}>
          Edit
        </Button>
        {a.label !== "" && (
          <Button variant="ghost" size="sm" onClick={onRemove} aria-label={CHANNEL_REMOVE_ACCOUNT_TITLE}>
            Remove
          </Button>
        )}
      </div>
    </li>
  );
}

/** What was sent out, newest first. */
function Deliveries() {
  const {
    paged: rows,
    error,
    reload,
    loading,
    loadMore,
    loadingMore,
    moreError,
    hasMore,
  } = useWebhookLogPager(CHANNELS_DELIVERY_PAGE);
  return (
    <section aria-label={CHANNELS_DELIVERY_TITLE}>
      <Disclosure
        summary={
          <>
            {CHANNELS_DELIVERY_TITLE}
            {rows.length > 0 && <span className="ml-field-gap font-normal text-ink-muted">{rows.length}{hasMore ? "+" : ""}</span>}
          </>
        }
      >
        <div className="flex flex-col gap-inline px-field-gap pt-field-gap">
          {error ? (
            <ErrorState title="The deliveries could not be read" message={error} onRetry={reload} />
          ) : loading && rows.length === 0 ? (
            <p className="text-sm text-ink-muted">{CHANNELS_DELIVERY_LOADING}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-ink-muted">{hasMore ? CHANNELS_DELIVERY_FILTERED_EMPTY : CHANNELS_DELIVERY_EMPTY}</p>
          ) : (
            <ul aria-label="Delivery log entries" className="divide-y divide-line-subtle">
              {rows.map((raw, i) => {
                const d = channelDeliveryRow(raw);
                return (
                  <li key={d.seq || i} className="flex flex-wrap items-center gap-x-inline gap-y-1 py-row-gap text-sm">
                    <span className="font-medium text-ink-primary">{d.to}</span>
                    <span className="text-ink-muted">about: {kindWords(d.event)}</span>
                    {d.failure && <Badge tone="bad">Did not arrive: {d.failure}</Badge>}
                    <span className="ml-auto text-ink-muted">{fmtWhen(d.ts)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {hasMore ? (
            <Button
              size="sm"
              className="w-fit"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              aria-busy={loadingMore || undefined}
            >
              {loadingMore ? CHANNELS_DELIVERY_LOADING : channelDeliveryLoadMoreLabel(CHANNELS_DELIVERY_PAGE)}
            </Button>
          ) : (
            rows.length > 0 && <p className="text-xs text-ink-muted">{CHANNELS_DELIVERY_END}</p>
          )}
          {moreError && (
            <p className="text-sm text-status-bad" role="alert">
              {channelDeliveryMoreError(moreError)}
            </p>
          )}
        </div>
      </Disclosure>
    </section>
  );
}
