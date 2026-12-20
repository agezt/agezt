// @vitest-environment jsdom
// The V2 Channels row — Connect › `channels` — the shared connect dialog the
// legacy page opens too, and the rules moved up to `lib/channels.ts`.
//
// WHAT THIS FILE IS
//
// V2-3g-3 is the third slice of Connect: it moves the Channels surface
// (`components/v2/connect/channels.tsx`) onto the V2 layer, moves the connect
// form out of the hand-rolled `ChannelModal` + inline `ConnectForm` into the
// shared Radix dialog (`channels-dialogs.tsx`) that BOTH shells open, and moves
// the page's rules and view types UP into `lib/channels.ts` (R2: the V2 layer
// may not import a feature). This file pins:
//
//   - the page: heading + census subtitle, grid order (live, configured,
//     popular, alphabetical), each card's status/roundtrip badges, account
//     count, transport, direction, media chips with their hover titles and
//     docs link, and the Manage/Connect expand toggle;
//   - the start-here hero on a fresh install: the popular chips only, and a
//     chip opening its card;
//   - the three states: loading, error with a retry, empty; and Refresh;
//   - the account manager: account rows with status + roundtrip, edit, remove
//     (confirm ask, payload, toast, failure), the test row (recipient, live
//     guard, payload, toasts, non-duplex), and Add account;
//   - the shared dialog: the setup-steps disclosure, the account label
//     (add-only), the field inputs (labels, seeded non-secrets, stored-secret
//     placeholder, pinned/required, help), the slug validation, the exact save
//     payloads, the save toasts (success / no changes / failure), Cancel, the
//     OAuth panel (missing credentials, missing instance, slug, trimmed start
//     payload, start failure, open, waiting, polling, connected, status error)
//     and the gateway QR/probe pair (disabled until URL, verdicts, show/hide
//     QR, QR image/error, probe failures);
//   - the delivery log: the 50-row page size, loading / empty / filtered-empty
//     states, rows with 2xx/other badges and time, Load 50 more, end marker
//     and the more-error alert;
//   - the wiring: `App.tsx` renders ChannelsV2 under `?v2=1`, the legacy page
//     opens the same dialog and reads the same rules, the barrel and the view
//     types now point at `lib/channels.ts`, and the ds.v2 ledger entry is gone.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, toast, confirm, pager, pagerLimit } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  pagerLimit: { value: 0 },
  pager: {
    paged: [] as Record<string, unknown>[],
    loading: false,
    loadMore: vi.fn(),
    loadingMore: false,
    moreError: "",
    hasMore: false,
  },
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

vi.mock("@/app/cursor-pager", () => ({
  useWebhookLogPager: (limit: number) => {
    pagerLimit.value = limit;
    return pager;
  },
}));

import { fmtDateTime } from "@/app/utils";
import { ChannelsV2 } from "@/components/v2/connect/channels";
import { ChannelConnectDialog } from "@/components/v2/connect/channels-dialogs";
import {
  CHANNEL_ACCOUNT_REMOVED_TOAST,
  CHANNEL_ACCOUNT_SLUG_ERROR,
  CHANNEL_OAUTH_CLIENT_MISSING,
  CHANNEL_OAUTH_INSTANCE_MISSING,
  CHANNEL_OAUTH_START_FAILED,
  CHANNEL_QR_ALT,
  CHANNEL_QR_CAPTION,
  CHANNEL_QR_NO_IMAGE,
  CHANNEL_TEST_NOT_LIVE_TOAST,
  CHANNEL_TEST_TEXT,
  CHANNELS_DELIVERY_EMPTY,
  CHANNELS_DELIVERY_END,
  CHANNELS_DELIVERY_FILTERED_EMPTY,
  CHANNELS_DELIVERY_LOADING,
  CHANNELS_DELIVERY_PAGE,
  CHANNELS_EMPTY_HINT,
  CHANNELS_EMPTY_TITLE,
  CHANNELS_START_HERE,
  channelRemoveConfirm,
  type ChannelRow,
} from "@/lib/channels";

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

// ───────────────────────────── the fixtures ─────────────────────────────

const TELEGRAM_FIELDS = [
  {
    env: "AGEZT_TELEGRAM_TOKEN",
    label: "Bot token",
    secret: true,
    required: true,
    help: "From BotFather",
    set: false,
    value: "",
    env_pinned: false,
  },
  {
    env: "AGEZT_TELEGRAM_CHAT_ID",
    label: "Allowed chats",
    secret: false,
    required: false,
    help: "",
    set: false,
    value: "",
    env_pinned: false,
  },
];

function makeChannels(): ChannelRow[] {
  return [
    {
      kind: "whatsapp",
      display: "WhatsApp",
      description: "WhatsApp Cloud API",
      transport: "webhook",
      duplex: true,
      configured: false,
      probe: { roundtrip_status: "needs_setup", roundtrip_ready: false },
      fields: [
        {
          env: "AGEZT_WHATSAPP_ACCESS_TOKEN",
          label: "Access token",
          secret: true,
          required: true,
          help: "",
          set: false,
          value: "",
          env_pinned: false,
        },
      ],
    },
    {
      kind: "slack",
      display: "Slack",
      description: "Slack bot",
      transport: "webhook",
      duplex: true,
      configured: false,
      connect_method: "oauth",
      fields: [
        {
          env: "AGEZT_SLACK_TOKEN",
          label: "Bot token",
          secret: true,
          required: true,
          help: "",
          set: false,
          value: "",
          env_pinned: false,
        },
      ],
    },
    {
      kind: "email",
      display: "Email",
      description: "IMAP + SMTP mailbox",
      transport: "smtp",
      duplex: true,
      configured: true,
      live: true,
      accounts: [
        {
          label: "work",
          configured: true,
          live: true,
          probe: {
            configured: true,
            live: true,
            mode: "two_way",
            note: "",
            roundtrip_status: "ready",
            roundtrip_ready: true,
          },
          fields: [
            {
              env: "AGEZT_EMAIL_SMTP_PASSWORD",
              label: "SMTP password",
              secret: true,
              required: true,
              help: "",
              set: true,
              value: "",
              env_pinned: false,
            },
          ],
        },
        {
          label: "personal",
          configured: true,
          live: false,
          probe: {
            configured: true,
            live: false,
            mode: "two_way",
            note: "",
            roundtrip_status: "restart_required",
            roundtrip_ready: false,
          },
          fields: [],
        },
      ],
    },
    {
      kind: "whatsappgw",
      display: "WhatsApp (Gateway)",
      description: "WAHA/Evolution",
      transport: "rest",
      duplex: true,
      configured: true,
      live: false,
      fields: [
        {
          env: "AGEZT_WHATSAPPGW_URL",
          label: "Gateway URL",
          secret: false,
          required: false,
          help: "",
          set: true,
          value: "http://localhost:3000",
          env_pinned: false,
        },
        {
          env: "AGEZT_WHATSAPPGW_BACKEND",
          label: "Backend",
          secret: false,
          required: false,
          help: "",
          set: true,
          value: "waha",
          env_pinned: false,
        },
      ],
    },
    {
      kind: "telegram",
      display: "Telegram",
      description: "Telegram bot",
      transport: "long-poll",
      duplex: true,
      media: { image_in: true, image_out: true, voice_in: true },
      configured: true,
      live: true,
      probe: { roundtrip_status: "ready", roundtrip_ready: true, mode: "two_way" },
      docs_url: "https://core.telegram.org/bots",
      setup_steps: ["Open BotFather", "Copy the token"],
      fields: TELEGRAM_FIELDS,
    },
  ];
}

function mockAPI({
  channels = makeChannels(),
  channelsError,
}: {
  channels?: unknown;
  channelsError?: string;
} = {}) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/channels") {
      if (channelsError) return Promise.reject(new Error(channelsError));
      return Promise.resolve({ channels });
    }
    return Promise.reject(new Error("unexpected GET " + path));
  });
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  toast.mockReset();
  confirm.mockReset();
  pager.loadMore.mockReset();
  pager.paged = [];
  pager.loading = false;
  pager.loadingMore = false;
  pager.moreError = "";
  pager.hasMore = false;
  pagerLimit.value = 0;
  postJSON.mockResolvedValue({});
  confirm.mockResolvedValue(true);
  mockAPI();
});

afterEach(cleanup);

function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

async function waitLoaded(): Promise<void> {
  await screen.findByRole("heading", { level: 1, name: "Channels" });
  await screen.findByRole("list", { name: "Channels" });
}

// ───────────────────────────── the page and the grid ─────────────────────────────

describe("ChannelsV2 — the page and the channel grid", () => {
  it("renders the heading, the census subtitle and the grid order", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();

    expect(screen.getByRole("heading", { level: 1, name: "Channels" })).toBeTruthy();
    expect(
      screen.getByText(
        "5 channels · 2 live · 3 configured · 1 round-trip ready · 1 carry media",
      ),
    ).toBeTruthy();

    const grid = screen.getByRole("list", { name: "Channels" });
    const names = within(grid)
      .getAllByRole("listitem")
      .map((li) => within(li).getByRole("heading", { level: 2 }).textContent);
    // live (Email, Telegram), configured (WhatsApp Gateway), popular (Slack,
    // WhatsApp), then the long tail — each group alphabetical by display name.
    expect(names).toEqual(["Email", "Telegram", "WhatsApp (Gateway)", "Slack", "WhatsApp"]);
  });

  it("draws each card's status, roundtrip, transport, direction, media and docs", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();

    const telegram = region("Telegram");
    expect(within(telegram).getByRole("heading", { level: 2, name: "Telegram" })).toBeTruthy();
    expect(within(telegram).getByText("live")).toBeTruthy();
    expect(within(telegram).getByTitle("ready").textContent).toBe("roundtrip ready");
    expect(within(telegram).getByText("long-poll")).toBeTruthy();
    expect(within(telegram).getByText("two-way")).toBeTruthy();
    expect(within(telegram).getByText("Telegram bot")).toBeTruthy();
    expect(within(telegram).getByTitle("Image receive + send")).toBeTruthy();
    expect(within(telegram).getByTitle("Voice receive")).toBeTruthy();
    expect(within(telegram).queryByTitle("Image send")).toBeNull();
    // The live dot pulses; a needs-setup card carries none.
    expect(telegram.querySelector(".animate-pulse")).toBeTruthy();
    const link = within(telegram).getByRole("link", { name: /docs/i });
    expect(link.getAttribute("href")).toBe("https://core.telegram.org/bots");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(within(telegram).getByRole("button", { name: /manage/i })).toBeTruthy();

    const whatsapp = region("WhatsApp");
    expect(within(whatsapp).getByText("needs setup")).toBeTruthy();
    expect(within(whatsapp).queryByText("roundtrip ready")).toBeNull();
    expect(within(whatsapp).queryByText("setup first")).toBeNull();
    expect(whatsapp.querySelector(".animate-pulse")).toBeNull();
    expect(within(whatsapp).getByRole("button", { name: /connect/i })).toBeTruthy();

    const email = region("Email");
    expect(within(email).getByText("2 accounts · 1 live")).toBeTruthy();
    expect(within(email).getByText("live")).toBeTruthy();

    const gateway = region("WhatsApp (Gateway)");
    expect(within(gateway).getByText("configured · restart")).toBeTruthy();
    expect(within(gateway).getByText("rest")).toBeTruthy();
  });

  it("shows the start-here hero with the popular chips only, and a chip opens its card", async () => {
    mockAPI({
      channels: [
        {
          kind: "whatsapp",
          display: "WhatsApp",
          configured: false,
          duplex: true,
          fields: [],
        },
        {
          kind: "sms",
          display: "SMS",
          configured: false,
          duplex: false,
          fields: [],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();

    expect(screen.getByText(CHANNELS_START_HERE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "WhatsApp" })).toBeTruthy();
    // SMS is not one of the five popular kinds.
    expect(screen.queryByRole("button", { name: "SMS" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "WhatsApp" }));
    expect(within(region("WhatsApp")).getByText("Add account")).toBeTruthy();
    expect(within(region("SMS")).queryByText("Add account")).toBeNull();
  });

  it("hides the start-here hero once any channel is configured", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    expect(screen.queryByText(CHANNELS_START_HERE)).toBeNull();
  });

  it("shows the loading state while the channel list is in flight", () => {
    getJSON.mockImplementation(() => new Promise(() => {}));
    render(<ChannelsV2 />);
    expect(screen.getByText("Loading Channels…")).toBeTruthy();
  });

  it("shows the error state with a retry that reloads, never an empty list", async () => {
    mockAPI({ channelsError: "channels offline" });
    render(<ChannelsV2 />);
    await screen.findByText("channels offline");
    expect(screen.queryByText(CHANNELS_EMPTY_TITLE)).toBeNull();

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitLoaded();
    expect(region("Telegram")).toBeTruthy();
  });

  it("shows the empty state when the daemon knows no channels", async () => {
    mockAPI({ channels: [] });
    render(<ChannelsV2 />);
    expect(await screen.findByText(CHANNELS_EMPTY_TITLE)).toBeTruthy();
    expect(screen.getByText(CHANNELS_EMPTY_HINT)).toBeTruthy();
    expect(screen.queryByText(CHANNELS_START_HERE)).toBeNull();
    expect(screen.queryByRole("list", { name: "Channels" })).toBeNull();
    expect(screen.getByRole("button", { name: /refresh/i })).toBeTruthy();
  });

  it("reloads the channel list on Refresh", async () => {
    mockAPI({ channels: [] });
    render(<ChannelsV2 />);
    await screen.findByText(CHANNELS_EMPTY_TITLE);

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitLoaded();
    expect(getJSON).toHaveBeenCalledTimes(2);
    expect(region("Telegram")).toBeTruthy();
  });
});

// ───────────────────────────── expanding a card and managing accounts ─────────────────────────────

describe("ChannelsV2 — the account manager", () => {
  it("expands and collapses a card with its Manage/Connect toggle", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    expect(within(telegram).queryByText("Add account")).toBeNull();
    expect(within(telegram).queryByText("default")).toBeNull();

    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(within(telegram).getByText("default")).toBeTruthy();
    expect(within(telegram).getByText("Add account")).toBeTruthy();
    expect(within(telegram).getByRole("button", { name: /edit/i })).toBeTruthy();
    expect(within(telegram).getByRole("button", { name: /send test/i })).toBeTruthy();

    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(within(telegram).queryByText("Add account")).toBeNull();
  });

  it("lists each account with its own status and roundtrip badges", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));

    expect(within(email).getByText("work")).toBeTruthy();
    expect(within(email).getByText("personal")).toBeTruthy();
    expect(within(email).queryByText("default")).toBeNull();

    const workRow = within(email).getByText("work").closest("div.rounded-control") as HTMLElement;
    const personalRow = within(email).getByText("personal").closest("div.rounded-control") as HTMLElement;
    expect(within(workRow).getByText("live")).toBeTruthy();
    expect(within(workRow).getByTitle("ready").textContent).toBe("roundtrip ready");
    expect(within(personalRow).getByText("configured · restart")).toBeTruthy();
    expect(within(personalRow).getByTitle("restart required").textContent).toBe("restart first");
    expect(workRow.querySelector(".animate-pulse")).toBeTruthy();
    expect(personalRow.querySelector(".animate-pulse")).toBeNull();

    // Both accounts are labelled: both carry a remove button.
    expect(within(email).getAllByRole("button", { name: "Remove account" })).toHaveLength(2);
  });

  it("offers remove only on a labelled account and confirms before removing", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(within(telegram).queryByRole("button", { name: "Remove account" })).toBeNull();

    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const workRow = within(email).getByText("work").closest("div.rounded-control") as HTMLElement;
    fireEvent.click(within(workRow).getByRole("button", { name: "Remove account" }));

    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(channelRemoveConfirm("Email", "work")),
    );
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/account/remove", {
        kind: "email",
        label: "work",
      }),
    );
    expect(toast).toHaveBeenCalledWith(CHANNEL_ACCOUNT_REMOVED_TOAST, "success");
    // The manager reloads after a removal.
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("does not remove when the confirm ask is declined, and toasts a failed removal", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const workRow = () => within(email).getByText("work").closest("div.rounded-control") as HTMLElement;

    confirm.mockResolvedValueOnce(false);
    fireEvent.click(within(workRow()).getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(postJSON).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    postJSON.mockRejectedValueOnce(new Error("nope"));
    fireEvent.click(within(workRow()).getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("nope", "error"));
    expect(toast).not.toHaveBeenCalledWith(CHANNEL_ACCOUNT_REMOVED_TOAST, "success");
  });

  it("sends a test message through a live account with the trimmed recipient", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));

    fireEvent.change(within(telegram).getByLabelText("Test recipient"), {
      target: { value: " 999 " },
    });
    fireEvent.click(within(telegram).getByRole("button", { name: /send test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "telegram",
        to: "999",
        text: CHANNEL_TEST_TEXT,
      }),
    );
    expect(toast).toHaveBeenCalledWith("Test sent via Telegram", "success");
  });

  it("targets a labelled account and toasts the daemon's send failure", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const workRow = within(email).getByText("work").closest("div.rounded-control") as HTMLElement;

    postJSON.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(within(workRow).getByRole("button", { name: /send test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "email#work",
        to: "",
        text: CHANNEL_TEST_TEXT,
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Email: boom", "error"));
  });

  it("disables Send test for a non-live account and titles it with the reason", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const personalRow = within(email).getByText("personal").closest("div.rounded-control") as HTMLElement;
    const workRow = within(email).getByText("work").closest("div.rounded-control") as HTMLElement;

    const personalSend = within(personalRow).getByRole("button", { name: /send test/i });
    expect((personalSend as HTMLButtonElement).disabled).toBe(true);
    expect(personalSend.getAttribute("title")).toBe(
      "Live accounts only — configure + restart first",
    );
    const workSend = within(workRow).getByRole("button", { name: /send test/i });
    expect((workSend as HTMLButtonElement).disabled).toBe(false);
    expect(workSend.getAttribute("title")).toBe("Send a test message now");
  });

  it("hides the recipient input on an outbound-only channel", async () => {
    mockAPI({
      channels: [
        {
          kind: "sms",
          display: "SMS",
          duplex: false,
          configured: true,
          live: true,
          fields: [],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    const sms = region("SMS");
    expect(within(sms).getByText("outbound only")).toBeTruthy();
    fireEvent.click(within(sms).getByRole("button", { name: /manage/i }));
    expect(within(sms).queryByLabelText("Test recipient")).toBeNull();
    fireEvent.click(within(sms).getByRole("button", { name: /send test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "sms",
        to: "",
        text: CHANNEL_TEST_TEXT,
      }),
    );
  });
});

// ───────────────────────────── the shared connect dialog ─────────────────────────────

describe("ChannelsV2 — the shared connect dialog", () => {
  async function openEdit(rowName: string): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const r = region(rowName);
    fireEvent.click(within(r).getByRole("button", { name: /manage|connect/i }));
    fireEvent.click(await within(r).findByRole("button", { name: /^edit$/i }));
    return screen.findByRole("dialog");
  }

  async function openAdd(rowName: string): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const r = region(rowName);
    fireEvent.click(within(r).getByRole("button", { name: /manage|connect/i }));
    fireEvent.click(await within(r).findByRole("button", { name: /add account/i }));
    return screen.findByRole("dialog");
  }

  it("names the dialog Add/Edit and shows the account label only when adding", async () => {
    const add = await openAdd("Telegram");
    expect(screen.getByRole("dialog", { name: "Add Telegram" })).toBeTruthy();
    expect(within(add).getByLabelText("Account name")).toBeTruthy();
    expect(within(add).getByText("Account name (optional)")).toBeTruthy();
    expect(within(add).getByText("Secrets are stored in the vault. Restart to apply.")).toBeTruthy();
    fireEvent.click(within(add).getByRole("button", { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    cleanup();
    const edit = await openEdit("Telegram");
    expect(screen.getByRole("dialog", { name: "Edit Telegram" })).toBeTruthy();
    expect(within(edit).queryByLabelText("Account name")).toBeNull();
  });

  it("opens the setup steps for a new account and toggles them; edit starts collapsed", async () => {
    const add = await openAdd("Telegram");
    const toggle = within(add).getByRole("button", { name: /what you'll need/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(add).getByText("Open BotFather")).toBeTruthy();
    expect(within(add).getByText("Copy the token")).toBeTruthy();
    const docs = within(add).getByRole("link", { name: /docs/i });
    expect(docs.getAttribute("href")).toBe("https://core.telegram.org/bots");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(add).queryByText("Open BotFather")).toBeNull();

    cleanup();
    const edit = await openEdit("Telegram");
    expect(
      within(edit).getByRole("button", { name: /what you'll need/i }).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(within(edit).queryByText("Open BotFather")).toBeNull();
  });

  it("says so when a channel has no configurable fields", async () => {
    mockAPI({
      channels: [
        { kind: "sms", display: "SMS", configured: true, live: true, fields: [] },
      ],
    });
    const dialog = await openEdit("SMS");
    expect(within(dialog).getByText("No configurable fields.")).toBeTruthy();
  });

  it("labels each field, seeds non-secret values, masks stored secrets and marks pinned/required", async () => {
    mockAPI({
      channels: [
        {
          kind: "pinned",
          display: "Pinned",
          configured: true,
          fields: [
            {
              env: "AGEZT_PINNED",
              label: "Pinned key",
              secret: false,
              required: false,
              help: "Set by the environment",
              set: true,
              value: "envval",
              env_pinned: true,
            },
            {
              env: "AGEZT_TOKEN",
              label: "Required token",
              secret: true,
              required: true,
              help: "From the console",
              set: true,
              value: "stored-value",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    const dialog = await openEdit("Pinned");

    const pinned = within(dialog).getByLabelText("Pinned key") as HTMLInputElement;
    expect(pinned.disabled).toBe(true);
    expect(pinned.value).toBe("envval");
    expect(within(dialog).getByText("(set in environment)")).toBeTruthy();
    expect(within(dialog).getByText("Set by the environment")).toBeTruthy();

    const token = within(dialog).getByLabelText("Required token") as HTMLInputElement;
    expect(token.type).toBe("password");
    expect(token.value).toBe("");
    expect(token.placeholder).toBe("•••••••• (stored)");
    expect(within(dialog).getByText("required")).toBeTruthy();
    expect(within(dialog).getByText("From the console")).toBeTruthy();
  });

  it("saves a new labelled account with its trimmed label and toasts the result", async () => {
    const dialog = await openAdd("Telegram");
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: "  bot2  " },
    });
    fireEvent.change(within(dialog).getByLabelText("Bot token"), {
      target: { value: "tok2" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
        kind: "telegram",
        label: "bot2",
        name: "AGEZT_TELEGRAM_TOKEN",
        value: "tok2",
      }),
    );
    expect(toast).toHaveBeenCalledWith("Saved Telegram · bot2 — restart to apply", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("rejects a bad account slug before posting", async () => {
    const dialog = await openAdd("WhatsApp");
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: "Bad Name!" },
    });
    fireEvent.change(within(dialog).getByLabelText("Access token"), {
      target: { value: "EAAG-secret" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHANNEL_ACCOUNT_SLUG_ERROR, "error"));
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("says 'No changes to save' when nothing was touched and reloads", async () => {
    mockAPI({
      channels: [
        {
          kind: "pinned",
          display: "Pinned",
          configured: true,
          fields: [
            {
              env: "AGEZT_TOKEN",
              label: "Required token",
              secret: true,
              required: true,
              help: "",
              set: false,
              value: "",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    const dialog = await openEdit("Pinned");
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("No changes to save", "info"));
    expect(postJSON).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog open and toasts a failed save", async () => {
    const dialog = await openAdd("WhatsApp");
    fireEvent.change(within(dialog).getByLabelText("Access token"), {
      target: { value: "EAAG-secret" },
    });
    postJSON.mockRejectedValueOnce(new Error("denied"));
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("denied", "error"));
    expect(screen.getByRole("dialog", { name: "Add WhatsApp" })).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("closes on Cancel without saving", async () => {
    const dialog = await openAdd("WhatsApp");
    fireEvent.click(within(dialog).getByRole("button", { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("posts the seeded non-secret fields when saving an edit", async () => {
    const dialog = await openEdit("WhatsApp (Gateway)");
    expect(within(dialog).getByLabelText("Gateway URL")).toHaveProperty(
      "value",
      "http://localhost:3000",
    );
    fireEvent.change(within(dialog).getByLabelText("Backend"), { target: { value: "evolution" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Saved WhatsApp (Gateway) — restart to apply", "success"));
    expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
      kind: "whatsappgw",
      label: "",
      name: "AGEZT_WHATSAPPGW_URL",
      value: "http://localhost:3000",
    });
    expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
      kind: "whatsappgw",
      label: "",
      name: "AGEZT_WHATSAPPGW_BACKEND",
      value: "evolution",
    });
    expect(postJSON).toHaveBeenCalledTimes(2);
  });
});

// ───────────────────────────── OAuth connect in the dialog ─────────────────────────────

describe("ChannelsV2 — the OAuth connect panel", () => {
  it("validates missing credentials before starting, then reports a start failure inline", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const slack = region("Slack");
    fireEvent.click(within(slack).getByRole("button", { name: /connect/i }));
    fireEvent.click(await within(slack).findByRole("button", { name: /^edit$/i }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Slack" });

    // The panel heading and its button both say "Connect with Slack".
    expect(within(dialog).getAllByText("Connect with Slack")).toHaveLength(2);
    expect(within(dialog).queryByLabelText("Server instance URL")).toBeNull();
    expect(within(dialog).getByText(/Redirect URL \(add this to your OAuth app\)/)).toBeTruthy();
    expect(within(dialog).getByText(`${window.location.origin}/oauth/callback`)).toBeTruthy();
    expect(within(dialog).getByText("…or paste a token manually below.")).toBeTruthy();

    const connect = within(dialog).getByRole("button", { name: /connect with slack/i });
    fireEvent.click(connect);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_CLIENT_MISSING, "error"));
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText("OAuth client id"), { target: { value: " cid " } });
    fireEvent.click(connect);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_CLIENT_MISSING, "error"),
    );
    expect(toast).toHaveBeenCalledTimes(2);
    expect(postJSON).not.toHaveBeenCalled();

    // Both credentials typed; the daemon answers without an authorize URL, so
    // the flow fails at once — no poll timer is started.
    fireEvent.change(within(dialog).getByLabelText("OAuth client secret"), {
      target: { value: " csec " },
    });
    postJSON.mockResolvedValueOnce({});
    fireEvent.click(connect);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/start", {
        kind: "slack",
        label: "",
        client_id: "cid",
        client_secret: "csec",
        redirect_uri: `${window.location.origin}/oauth/callback`,
        instance_url: "",
      }),
    );
    expect(await within(dialog).findByText(CHANNEL_OAUTH_START_FAILED)).toBeTruthy();
    expect(within(dialog).getByRole("alert").textContent).toBe(CHANNEL_OAUTH_START_FAILED);
    expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_CLIENT_MISSING, "error");
  });

  it("checks the Mastodon instance URL and the account slug before starting", async () => {
    mockAPI({
      channels: [
        {
          kind: "mastodon",
          display: "Mastodon",
          configured: false,
          connect_method: "oauth",
          fields: [
            {
              env: "AGEZT_MASTODON_SERVER",
              label: "Instance URL",
              secret: false,
              required: true,
              help: "",
              set: true,
              value: "https://old.social",
              env_pinned: false,
            },
            {
              env: "AGEZT_MASTODON_TOKEN",
              label: "Access token",
              secret: true,
              required: false,
              help: "",
              set: false,
              value: "",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    const mastodon = region("Mastodon");
    fireEvent.click(within(mastodon).getByRole("button", { name: /connect/i }));
    fireEvent.click(await within(mastodon).findByRole("button", { name: /add account/i }));
    const dialog = await screen.findByRole("dialog", { name: "Add Mastodon" });

    const instance = within(dialog).getByLabelText("Server instance URL") as HTMLInputElement;
    expect(instance.value).toBe("");
    expect(instance.placeholder).toBe("Instance URL — e.g. https://mastodon.social");

    fireEvent.change(within(dialog).getByLabelText("OAuth client id"), { target: { value: "cid" } });
    fireEvent.change(within(dialog).getByLabelText("OAuth client secret"), {
      target: { value: "csec" },
    });
    const connect = within(dialog).getByRole("button", { name: /connect with mastodon/i });

    // Missing instance URL.
    fireEvent.click(connect);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_INSTANCE_MISSING, "error"),
    );
    expect(postJSON).not.toHaveBeenCalled();

    // Instance present, slug invalid.
    fireEvent.change(instance, { target: { value: " https://new.social " } });
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: "Bad!" },
    });
    fireEvent.click(connect);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHANNEL_ACCOUNT_SLUG_ERROR, "error"));
    expect(postJSON).not.toHaveBeenCalled();

    // Valid slug; start answers without an authorize URL → immediate failure.
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: " work " },
    });
    postJSON.mockResolvedValueOnce({});
    fireEvent.click(connect);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/start", {
        kind: "mastodon",
        label: "work",
        client_id: "cid",
        client_secret: "csec",
        redirect_uri: `${window.location.origin}/oauth/callback`,
        instance_url: "https://new.social",
      }),
    );
    expect(await within(dialog).findByText(CHANNEL_OAUTH_START_FAILED)).toBeTruthy();
  });

  it("seeds the Mastodon instance from the stored field on edit", async () => {
    mockAPI({
      channels: [
        {
          kind: "mastodon",
          display: "Mastodon",
          configured: true,
          connect_method: "oauth",
          fields: [
            {
              env: "AGEZT_MASTODON_SERVER",
              label: "Instance URL",
              secret: false,
              required: true,
              help: "",
              set: true,
              value: "https://old.social",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    const mastodon = region("Mastodon");
    fireEvent.click(within(mastodon).getByRole("button", { name: /manage/i }));
    fireEvent.click(await within(mastodon).findByRole("button", { name: /^edit$/i }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Mastodon" });
    expect((within(dialog).getByLabelText("Server instance URL") as HTMLInputElement).value).toBe(
      "https://old.social",
    );
    // The account's own instance field is seeded too, under the daemon's label.
    expect((within(dialog).getByLabelText("Instance URL") as HTMLInputElement).value).toBe(
      "https://old.social",
    );
  });

  it("opens the provider tab, polls until done, toasts the connection and closes", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const slack = region("Slack");
    fireEvent.click(within(slack).getByRole("button", { name: /connect/i }));
    fireEvent.click(await within(slack).findByRole("button", { name: /^edit$/i }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Slack" });

    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/channel/oauth/start") {
        return Promise.resolve({
          authorize_url: "https://slack.com/oauth/v2/authorize?x=1",
          state: "st-1",
        });
      }
      if (path === "/api/channel/oauth/status") return Promise.resolve({ status: "done" });
      return Promise.resolve({});
    });

    fireEvent.change(within(dialog).getByLabelText("OAuth client id"), { target: { value: "cid" } });
    fireEvent.change(within(dialog).getByLabelText("OAuth client secret"), {
      target: { value: "csec" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /connect with slack/i }));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        "https://slack.com/oauth/v2/authorize?x=1",
        "_blank",
        "noopener,noreferrer",
      ),
    );
    expect(await within(dialog).findByText(/Waiting for you to authorize/)).toBeTruthy();

    await waitFor(
      () => expect(toast).toHaveBeenCalledWith("Connected Slack — restart to apply", "success"),
      { timeout: 4000 },
    );
    expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/status", { state: "st-1" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
    open.mockRestore();
  });

  it("shows the daemon's OAuth status error inline and stops polling", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const slack = region("Slack");
    fireEvent.click(within(slack).getByRole("button", { name: /connect/i }));
    fireEvent.click(await within(slack).findByRole("button", { name: /^edit$/i }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Slack" });

    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/channel/oauth/start") {
        return Promise.resolve({
          authorize_url: "https://slack.com/oauth/v2/authorize?x=1",
          state: "st-2",
        });
      }
      if (path === "/api/channel/oauth/status") {
        return Promise.resolve({ status: "error", error: "denied by user" });
      }
      return Promise.resolve({});
    });

    fireEvent.change(within(dialog).getByLabelText("OAuth client id"), { target: { value: "cid" } });
    fireEvent.change(within(dialog).getByLabelText("OAuth client secret"), {
      target: { value: "csec" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /connect with slack/i }));

    const error = await within(dialog).findByText("denied by user", undefined, { timeout: 4000 });
    expect(error.getAttribute("role")).toBe("alert");
    expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/status", { state: "st-2" });
    // Dialog stays open with the fields intact so the operator can retry.
    expect(screen.getByRole("dialog", { name: "Edit Slack" })).toBeTruthy();
    expect(toast).not.toHaveBeenCalledWith("Connected Slack — restart to apply", "success");
    open.mockRestore();
  });
});

// ───────────────────────────── the gateway QR / probe pair ─────────────────────────────

describe("ChannelsV2 — the gateway QR and connection probe", () => {
  async function openGatewayEdit(): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const gw = region("WhatsApp (Gateway)");
    fireEvent.click(within(gw).getByRole("button", { name: /manage/i }));
    fireEvent.click(await within(gw).findByRole("button", { name: /^edit$/i }));
    return screen.findByRole("dialog", { name: "Edit WhatsApp (Gateway)" });
  }

  async function openGatewayAdd(): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const gw = region("WhatsApp (Gateway)");
    fireEvent.click(within(gw).getByRole("button", { name: /manage/i }));
    fireEvent.click(await within(gw).findByRole("button", { name: /add account/i }));
    return screen.findByRole("dialog", { name: "Add WhatsApp (Gateway)" });
  }

  it("keeps Check connection disabled and Show QR hidden until a gateway URL is typed", async () => {
    const dialog = await openGatewayAdd();
    const check = within(dialog).getByRole("button", { name: /check connection/i });
    expect((check as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).queryByRole("button", { name: /show qr/i })).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Gateway URL"), {
      target: { value: "http://gw:3000" },
    });
    expect((check as HTMLButtonElement).disabled).toBe(false);
    expect(within(dialog).getByRole("button", { name: /show qr/i })).toBeTruthy();
  });

  it("probes the gateway with the seeded fields, shows the verdict, and hides Show QR when ready", async () => {
    const dialog = await openGatewayEdit();
    const check = within(dialog).getByRole("button", { name: /check connection/i });
    expect(within(dialog).getByRole("button", { name: /show qr/i })).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: true, connected: true, status: "WORKING" });
    fireEvent.click(check);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/whatsappgw/status", {
        url: "http://localhost:3000",
        backend: "waha",
        session: "",
        key: "",
      }),
    );
    expect(await within(dialog).findByText("✓ logged in & ready")).toBeTruthy();
    // Connected: there is no QR to scan any more.
    expect(within(dialog).queryByRole("button", { name: /show qr/i })).toBeNull();
  });

  it("shows the not-logged-in verdict and the probe failure fallbacks", async () => {
    const dialog = await openGatewayEdit();
    const check = within(dialog).getByRole("button", { name: /check connection/i });

    postJSON.mockResolvedValueOnce({ ok: true, connected: false, status: "SCAN_QR_CODE" });
    fireEvent.click(check);
    expect(await within(dialog).findByText("not logged in (SCAN_QR_CODE)")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /show qr/i })).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: false, error: "gateway down" });
    fireEvent.click(check);
    expect(await within(dialog).findByText("gateway down")).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: false });
    fireEvent.click(check);
    expect(await within(dialog).findByText("probe failed")).toBeTruthy();

    postJSON.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(check);
    expect(await within(dialog).findByText("network")).toBeTruthy();

    postJSON.mockRejectedValueOnce(new Error(""));
    fireEvent.click(check);
    expect(await within(dialog).findByText("probe failed")).toBeTruthy();
  });

  it("disables Check connection while the probe is in flight", async () => {
    const dialog = await openGatewayEdit();
    const check = within(dialog).getByRole("button", { name: /check connection/i });
    let resolve!: (v: unknown) => void;
    postJSON.mockImplementationOnce(() => new Promise((res) => (resolve = res)));
    fireEvent.click(check);
    await waitFor(() => expect((check as HTMLButtonElement).disabled).toBe(true));
    resolve({ ok: true, connected: false, status: "SCAN_QR_CODE" });
    expect(await within(dialog).findByText("not logged in (SCAN_QR_CODE)")).toBeTruthy();
    expect((check as HTMLButtonElement).disabled).toBe(false);
  });

  it("renders the QR image inline with its caption", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANS";
    postJSON.mockImplementation((path: string) =>
      path === "/api/whatsappgw/qr"
        ? Promise.resolve({ ok: true, qr: png })
        : Promise.resolve({ ok: true, connected: false, status: "SCAN_QR_CODE" }),
    );
    const dialog = await openGatewayEdit();
    fireEvent.click(within(dialog).getByRole("button", { name: /show qr/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/whatsappgw/qr", {
        url: "http://localhost:3000",
        backend: "waha",
        session: "",
        key: "",
      }),
    );
    const img = (await within(dialog).findByAltText(CHANNEL_QR_ALT)) as HTMLImageElement;
    expect(img.src).toBe(png);
    expect(within(dialog).getByText(CHANNEL_QR_CAPTION)).toBeTruthy();
  });

  it("shows the QR failure sentence when the daemon returns no image or the call fails", async () => {
    const dialog = await openGatewayEdit();
    const show = within(dialog).getByRole("button", { name: /show qr/i });

    postJSON.mockResolvedValueOnce({ ok: true, qr: "" });
    fireEvent.click(show);
    expect(await within(dialog).findByText(CHANNEL_QR_NO_IMAGE)).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: false, error: "qr unavailable" });
    fireEvent.click(show);
    expect(await within(dialog).findByText("qr unavailable")).toBeTruthy();

    postJSON.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(show);
    expect(await within(dialog).findByText("net")).toBeTruthy();
  });
});

// ───────────────────────────── the delivery log ─────────────────────────────

describe("ChannelsV2 — the delivery log", () => {
  async function renderWithPager(over: Partial<typeof pager> = {}): Promise<void> {
    Object.assign(pager, over);
    render(<ChannelsV2 />);
    await waitLoaded();
  }

  it("asks the pager for 50 rows and shows the loading state", async () => {
    await renderWithPager({ loading: true });
    expect(pagerLimit.value).toBe(CHANNELS_DELIVERY_PAGE);
    const section = screen.getByRole("region", { name: "Delivery log" });
    expect(within(section).getByText(CHANNELS_DELIVERY_LOADING)).toBeTruthy();
  });

  it("shows the empty state when there are no entries", async () => {
    await renderWithPager();
    const section = screen.getByRole("region", { name: "Delivery log" });
    expect(within(section).getByText(CHANNELS_DELIVERY_EMPTY)).toBeTruthy();
    expect(within(section).queryByText(CHANNELS_DELIVERY_END)).toBeNull();
    expect(within(section).queryByRole("button", { name: /load .* more/i })).toBeNull();
  });

  it("shows the filtered-empty line and Load 50 more when older pages exist", async () => {
    await renderWithPager({ hasMore: true });
    const section = screen.getByRole("region", { name: "Delivery log" });
    expect(within(section).getByText(CHANNELS_DELIVERY_FILTERED_EMPTY)).toBeTruthy();
    const more = within(section).getByRole("button", { name: "Load 50 more" });
    fireEvent.click(more);
    expect(pager.loadMore).toHaveBeenCalledTimes(1);
    expect(within(section).queryByText(CHANNELS_DELIVERY_END)).toBeNull();
  });

  it("disables Load 50 more while loading and shows the more-error alert", async () => {
    await renderWithPager({
      hasMore: true,
      loadingMore: true,
      moreError: "boom",
    });
    const section = screen.getByRole("region", { name: "Delivery log" });
    const more = within(section).getByRole("button", { name: CHANNELS_DELIVERY_LOADING });
    expect((more as HTMLButtonElement).disabled).toBe(true);
    expect(within(section).getByRole("alert").textContent).toBe("couldn't load more: boom");
  });

  it("renders each delivery row with its status badge and time", async () => {
    const ts = 1700000000000;
    await renderWithPager({
      paged: [
        { seq: 2, channel: "telegram", event: "delivered", status_code: 200, ts_unix_ms: ts },
        { seq: 1, channel: "email", event: "failed", status_code: 500 },
      ],
    });
    const section = screen.getByRole("region", { name: "Delivery log" });
    expect(within(section).getByText("(2)")).toBeTruthy();
    const list = within(section).getByRole("list", { name: "Delivery log entries" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("telegram")).toBeTruthy();
    expect(within(items[0]).getByText("delivered")).toBeTruthy();
    expect(within(items[0]).getByText("200")).toBeTruthy();
    expect(within(items[0]).getByText(fmtDateTime(ts))).toBeTruthy();
    expect(within(items[1]).getByText("email")).toBeTruthy();
    expect(within(items[1]).getByText("failed")).toBeTruthy();
    expect(within(items[1]).getByText("500")).toBeTruthy();
    expect(within(section).getByText(CHANNELS_DELIVERY_END)).toBeTruthy();
  });
});

// ───────────────────────────── the wiring and the one copy of the rules ─────────────────────────────

describe("ChannelsV2 — the wiring and the one copy of the rules", () => {
  it("wires ChannelsV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/channels")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/channels"\)\.then\(\(m\) => \(\{ default: m\.ChannelsV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "channels" \? \(\s*<ChannelsV2 \/>\s*\) :/);
    expect(app).toMatch(/v2 && active === "chains" \? \(\s*<ChainsV2 \/>\s*\) :/);
    expect(app).toContain("v2ConnectView ?");

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/channels/components/Channels")');
  });

  it("keeps the rules and view types in lib/channels.ts, free of features and components", () => {
    const lib = readFileSync("src/lib/channels.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    for (const fn of [
      "channelInstanceKey",
      "channelAccounts",
      "channelStatus",
      "channelRoundtrip",
      "channelGridOrder",
      "channelCarriesMedia",
      "channelCounts",
      "channelCensus",
      "channelMediaViews",
      "channelDirectionLabel",
      "channelAccountCountLabel",
      "channelNewAccount",
      "channelDraftSeed",
      "channelAccountNameError",
      "channelFieldWrites",
      "channelSaveToast",
      "channelAccountTitle",
      "channelShowSteps",
      "channelRemovePayload",
      "channelRemoveConfirm",
      "channelTestPayload",
      "channelTestSentToast",
      "channelTestFailedToast",
      "channelTestButtonTitle",
      "channelIsQR",
      "channelIsOAuth",
      "channelOAuthInstanceField",
      "channelOAuthInstance",
      "channelOAuthRedirectURI",
      "channelOAuthProblem",
      "channelOAuthStartPayload",
      "channelOAuthStatusPayload",
      "channelOAuthConnectedToast",
      "channelGatewayArgs",
      "channelGatewayResult",
      "channelGatewayVerdict",
      "channelQrResult",
      "channelQrVisible",
      "channelDeliveryRow",
      "channelDeliveryLoadMoreLabel",
      "channelDeliveryMoreError",
    ]) {
      expect(lib, `lib/channels.ts exports ${fn}`).toContain(`export function ${fn}`);
    }
    expect(lib).toContain(
      'export const POPULAR_CHANNELS = ["telegram", "email", "slack", "discord", "whatsapp"]',
    );
    expect(lib).toContain("export interface ChannelRow");
    expect(lib).toContain("export type ChannelField");
    expect(lib).toContain("export type MediaCaps");
    expect(lib).toContain("export interface ChannelProbe");
    expect(lib).toContain("export type ChannelAccount");
    expect(lib).toContain("export type ChannelFieldWrite = Pick<");
    expect(lib).toContain("export type ChannelOAuthStartBody = Pick<");
    expect(lib).toContain('export type ChannelGatewayArgs = Pick<WhatsappgwQrRequest');
    expect(lib).toContain("export type ChannelGatewayResult = Pick<");
  });

  it("has the V2 surface read lib/channels.ts and import no feature or legacy primitive", () => {
    for (const file of ["channels.tsx", "channels-dialogs.tsx"]) {
      const src = readFileSync(`src/components/v2/connect/${file}`, "utf8");
      expect(src, `${file} reads the shared rules`).toContain('from "@/lib/channels"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} borrows no legacy page`).not.toContain("@/components/ui/page");
      expect(src, `${file} borrows no legacy card`).not.toContain("@/components/ui/card");
      expect(src, `${file} hand-rolls no interactive role`).not.toMatch(
        /role="(menu|listbox|switch|combobox|button)"/,
      );
      expect(src, `${file} uses no legacy flat colour`).not.toMatch(
        /\b(bg|text|border)-(card|panel|foreground|muted|background)\b/,
      );
    }
    const surface = readFileSync("src/components/v2/connect/channels.tsx", "utf8");
    expect(surface).toContain('from "./channels-dialogs"');
    expect(surface).toContain("ChannelConnectDialog");
    expect(surface).toMatch(/<Page[\s\S]{0,200}title="Channels"/);
    expect(surface).toContain("channelCensus(rows)");
    expect(surface).toContain("channelGridOrder(rows || [])");
    expect(surface).toContain("channelAccounts(row)");
    expect(surface).toContain("channelDeliveryRow(raw)");
    expect(surface).toContain("useWebhookLogPager(CHANNELS_DELIVERY_PAGE)");
  });

  it("writes the connect dialog once and both shells open it", () => {
    const dialogs = readFileSync("src/components/v2/connect/channels-dialogs.tsx", "utf8");
    const surface = readFileSync("src/components/v2/connect/channels.tsx", "utf8");
    const page = readFileSync("src/features/channels/components/page.tsx", "utf8");

    expect(dialogs).toContain("export function ChannelConnectDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("channelOAuthProblem");
    expect(dialogs).toContain("channelFieldWrites");
    expect(dialogs).toContain("channelGatewayArgs");
    expect(dialogs).toContain("channelQrResult");
    expect(dialogs).toContain("OAUTH_POLL_ATTEMPTS = 75");
    expect(dialogs).toContain("OAUTH_POLL_MS = 2000");

    expect(surface).toContain("ChannelConnectDialog");
    expect(page).toContain('from "@/components/v2/connect/channels-dialogs"');
    expect(page).toContain("ChannelConnectDialog");
    expect(page).toContain('from "@/lib/channels"');
    expect(page).toContain("channelAccounts(row)");
    expect(page).toContain("channelGridOrder(rows || [])");
    expect(page).toContain("channelCensus(rows)");
    expect(page).toContain("channelRemoveConfirm(row.display, label)");
    expect(page).toContain("channelRemovePayload(row.kind, label)");
    expect(page).toContain("channelTestPayload(row.kind, label, testTo)");
    expect(page).toContain("channelTestSentToast(row.display, label)");
    expect(page).toContain("channelTestFailedToast(row.display, (e as Error).message)");
    expect(page).toContain("channelNewAccount(row)");
    expect(page).toContain("channelDeliveryRow(r)");
    expect(page).toContain("const { toast, confirm } = useUI();");
    // The hand-rolled modal, the inline form and the local rule copies are gone.
    expect(page).not.toContain("role=\"dialog\"");
    expect(page).not.toContain("ChannelModal");
    expect(page).not.toContain("ConnectForm");
    expect(page).not.toContain("function accountsOf");
    expect(page).not.toContain("export const POPULAR_CHANNELS");
    expect(page).not.toContain("/api/channel/oauth/start");
    expect(page).not.toContain("/api/whatsappgw/status");
    expect(page).not.toContain("/api/whatsappgw/qr");
    expect(page).not.toContain("/^[a-z0-9][a-z0-9_-]{0,31}$/");
    expect(page).not.toContain("from \"./types\"");
  });

  it("points the barrel and the view-type ratchets at lib/channels.ts and deletes types.ts", () => {
    const barrel = readFileSync("src/features/channels/components/Channels.tsx", "utf8");
    expect(barrel).toContain('export { Channels } from "./page"');
    expect(barrel).toContain('export { POPULAR_CHANNELS } from "@/lib/channels"');
    expect(barrel).toContain('} from "@/lib/channels"');
    expect(barrel).not.toContain("ConnectForm");
    expect(barrel).not.toContain("./types");
    expect(existsSync("src/features/channels/components/types.ts")).toBe(false);

    const payload = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(payload).toContain('import type { ChannelRow } from "@/lib/channels"');
    expect(payload).toContain(
      "// @pin lib/channels.ts:ChannelRow | ChannelListResponseChannelsItem | pinned=media,probe,fields,accounts | own=",
    );
    expect(payload).toContain(
      "// @own lib/channels.ts:ChannelCounts | the browser's own census counts, not a daemon row",
    );
    expect(payload).not.toContain("@/features/channels/components/types");

    const view = readFileSync("src/app/api/viewtypes.ratchet.test.ts", "utf8");
    expect(view).toContain('import type { ChannelRow } from "@/lib/channels"');
    expect(view).not.toContain("@/features/channels/components/types");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and leaves no ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toMatch(/^\s*"features\/channels\/components\/page\.tsx":\s*\d/m);
  });
});
