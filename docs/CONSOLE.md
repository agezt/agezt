# The Agezt Console (Web UI)

The console is the browser cockpit for a running `agezt` daemon: see what the agent is
doing, talk to it, and steer it — all backed by the same journaled, policy-gated,
reversible control plane as the `agt` CLI. This guide is a map of what you can *do* from
it, with emphasis on the operator controls.

> Everything here is also doable from `agt` on the CLI. The console just makes it visible
> and clickable.

## Opening it

The console starts on loopback by default:

```bash
./bin/agezt
```

The startup banner prints a tokenized URL — `http://127.0.0.1:8787/?token=<hex>`. Open
it. The token authenticates the session; treat the URL like a password and keep the
address on loopback unless you deliberately expose it.

To publish the Web UI through a supervised tunnel, set a real console password and choose
a provider in Config Center → External access, or via env:

```bash
AGEZT_WEB_PASSWORD='choose-a-strong-password' AGEZT_WEB_PASSWORD_STRICT=on AGEZT_TUNNEL=cloudflare ./bin/agezt
```

`cloudflare`/`cloudflared` creates an automatic `https://*.trycloudflare.com` Quick
Tunnel. `ngrok`, `tailscale` (tailnet-only), `tailscale-funnel` (public), and
`AGEZT_TUNNEL_CMD=<command>` are also supported. When the public URL appears, AGEZT adds
that host to the Web UI allowlist and prints the public console URL; `agt status` and the
settings show the address too, or why the tunnel does not work. From then on the console
asks for the token **and** the password, also on this computer, so the printed URL carries
the token of this start. Only with `AGEZT_WEB_PASSWORD_STRICT=off` the password alone opens
it, and the URL then has no token.

- **⌘K / Ctrl-K** opens the command palette: jump to any view, start a new chat, open a
  run, or trigger appearance/config export-import.
- **Theme, accent colour and console name** are per-device (stored in your browser) and
  apply instantly. **Persona, prompt library and routing** live on the daemon.

## The views, at a glance

The sidebar lists the **sections** (the job you are doing); the open one shows its
**destinations** under it. There is no header bar: the console's name, the approvals and
alerts that wait for you, the chat beside the page and the search (⌘K) are at the top of
the sidebar, and at its foot are **Stop everything**, **Resume**, help, theme, accent
colour, notifications, advanced mode and the debug inspector. On a narrow screen the
sidebar opens from the menu button.

An agent has a **face**: its shape and colour never change and say who it is, its eyes
say what it is doing. A destination with more than one facet shows a tab
strip at the top of the page — the tabs are ordinary views with their own
`#hash`, so every bookmark and deep link keeps working. See
[CONSOLE-IA.md](CONSOLE-IA.md) for why it is shaped this way.

- **Home** — Home: the day in a sentence, a strip of its twenty-four hours with every
  agent's work on it, what needs you, what happened, what comes next, and a box to ask
  for something. Press a mark on the strip to open that run. Spending, the daily limit
  and the version are in one fold at the end.
- **Chat** — Chat (*Chat*, with Voice as a mode of it · *Jarvis*, the presence surface),
  Research (*Research*, an answer with checked sources · *Council*, one question before
  several models).
- **Work** — Needs you (*Approvals* · *Alerts*), Runs (every run has its own page at
  `#runs/<correlation_id>`), Automations (*Workflows*, each at `#workflows/<name>` ·
  *Schedules* · *Standing orders* · *Autonomy*, the proactive heartbeat and what it did),
  History (*Timeline*, the events as a story · *Live Stream*, the events as they arrive ·
  *Analyst*, the events counted · *Reflect*, what was learned from them).
- **Agents** — Agents (*Agents*, everything that runs by itself · *Roster*, who your
  agents are · *Overseer*, what they do right now and who asks for help), Skills
  (*Skills* · *Marketplace*).
- **Knowledge** — Memory (*Memory* · *World*), Data & Files (*Data* · *Artifacts & Files* ·
  *Sandbox*, what agents built with code).
- **Connections** — Providers & Models (*Models & Keys*: this is where API keys live ·
  *Fallback Chains*), Channels, Integrations (*MCP Servers* · *ACP Agents* ·
  *Browser Sessions*, where agents are signed in as you · *Connections*).
- **Settings** — Config Center (*Config Center* · *Setup*), Policy (*Policy*, what agents
  may do · *Execution Profiles*, where their commands run), Health (*Health* · *Backups*).

Four legacy hashes are aliases for the surfaces that absorbed them: `#files` opens
Artifacts & Files in its file-manager mode, `#config` opens Config Center (the
effective-configuration fold), `#dashboard` opens Home, and any of
`#search / #storage / #wizards / #overview / #taste / #inbox`
open the closest live surface so legacy bookmarks don't land on a misleading
page.

Day 28 retired nine nav rows whose labels misrepresented the surface they
rendered (Health → Standing orders, Search → Data Lake, Storage → Data Lake,
Taste → Memory verbatim, Wizards → Schedules, Inbox → World graph). Dropped
rows entirely rather than keep the misleading re-link; their legacy hashes still
resolve to the closest live destination via `VIEW_ALIASES` in nav.tsx and the
REMOVED_VIEW_IDS set documents what's been retired.

Three views are not sidebar destinations: `#agent/<slug>` opens an agent's own
page, `#incident/<id>` an incident's, and — in the V2 console — `#runs/<correlation_id>`
opens a run's own page. Each is a *thing* the operator looks at, addressed under
the row that owns it; none of them is a row of its own.

## Steering the proactive heartbeat — *Autonomy*

The heartbeat (Pulse) is what makes the agent act unprompted: every beat it polls its
observers, scores what changed, and informs or asks you. The **Autonomy** view's heartbeat
card gives you the full control surface:

- **Pause / Resume** — the master switch. Paused, the daemon is reactive-only; in-flight
  work finishes.
- **Beat now** — fire one heartbeat immediately instead of waiting for the cadence. Works
  even while paused (an explicit one-off "think now").
- **Cadence** (`10s … 1h`) — how often the agent checks in, changed live.
- **Dial** (`quiet` / `balanced` / `chatty`) — how much reaches you. *quiet* = only
  alerts/actions; *balanced* = notifications and up; *chatty* = digests too.
- **Flush digest (N)** — appears only when the agent is holding lower-priority briefs for
  the periodic digest; delivers them now.
- **Watch a disk / a command** — the two observer forms, each in its own dialog.
- **Quiet hours** — the window in which only alerts and actions break through.

Below the console, the **Autonomy** view is the daemon's own diary — everything it did
without being asked. In the V2 console that feed is a **table** (category, event, detail,
when, lineage) with the counts on the filter chips; a burst of identical consecutive events
folds into one row with a ×N badge. The legacy console lists the same events as cards.
The heartbeat console above the feed is **one component in both consoles**, so the two
surfaces cannot drift apart.

**Cadence and dial persist across restart** (they're saved to the config store). Pause
state, like other runtime state, resets when the daemon restarts. If the card shows "Pulse
is disabled", set `AGEZT_PULSE` to enable the heartbeat.

## Workflows

The **Workflows** row lists the graphs the daemon runs. In the V2 console the list is a
**table** — status, workflow, trigger, size, last run — with the counts on the filter chips
(*all · draft · scheduled · reactive · on demand*), so "which one is armed?" and "which one
failed last night?" are questions a column answers. The legacy console lists the same
workflows as cards.

Each workflow has an **address of its own**: `#workflows/<name>` opens its canvas, and
`#workflows/_new` asks for the create flow. That means the graph you were editing yesterday
has a URL — it can be bookmarked, shared and linked — and both consoles open the same graph
from it. The V2 list hands off to the canvas by address, and it **reads that address itself**:
`#workflows` is the table, `#workflows/<name>` is the canvas, and `#workflows/_new` is the
table with the create flow open.

The **panels around the canvas** are the same in both consoles now: the **node form** (the
selected node's label, its type-specific settings and its reliability settings), the
**copilot**, the **run history** and the **create flow**. Each is a real control rather than a
styled div — a field with a fixed set of choices is a **listbox** you can type into, a boolean
is a **switch**, the copilot and the create flow are real **dialogs** (Escape closes them, the
focus stays inside them, and a screen reader announces them), and every field says its own
name. The **name rule** answers **beside the name field**: type a name the daemon would
refuse and the field says why, instead of the answer arriving in a corner.

The **graph** is the same component in both consoles too — the draggable node canvas, the
palette and the editor around them live in the V2 layer now, so there is one canvas and two
shells. A node card says three things: what **kind** of node it is, what the operator
**named** it, and what it is configured to do ("cron every 30s"). The card wears a **tone** —
`good`, `accent`, `info` or `warn` — rather than a hue of its own, so a theme can change it
and a contrast gate can measure it.

## Backup & restore

Two complementary scopes, both under **Backup** (and in ⌘K):

- **Appearance** — theme, accent, console name. Per-device (this browser).
- **Daemon configuration** — persona, prompt library, routing chains. Importing replaces
  them on whichever daemon the console is connected to.
- **Full snapshot** — *everything* customizable in one file: persona, prompts, routing,
  standing orders, schedules, memory and the world model. **Export** for backup/migration;
  **Restore** replays every section. The restore confirm spells out the counts and the
  caveat: config is replaced, standing orders & schedules are *added* (re-restoring onto a
  populated daemon duplicates them), and memory & the world model *dedupe*. Best for
  seeding a fresh daemon or moving to a new machine.

Each autonomy/knowledge domain also has its own **Export / Import** in its view, so you can
move just one:

| View | Export/Import | Re-import behaviour |
|---|---|---|
| Standing | orders | additive (duplicates) |
| Schedules | schedules | additive (duplicates) |
| Memory | facts | idempotent (content-addressed dedupe) |
| World | entities + relations | idempotent (dedupe; relations resolved by name) |

## Security & trust

- **Policy** view → *Capability policy*: set each capability's trust level, the engine-wide
  ask mode, and runtime hard-deny rules. **Test a decision** dry-runs the edict engine —
  pick a capability + an input and see whether it would be **ALLOW / ASK / DENY** (and via
  which hard-deny rule) without changing anything. Use it to understand a block, or to
  check a deny rule before/after adding it.
- **Policy** view → *Secret redaction*: paste text and the live secret-scrubber reports
  whether it would redact it, into which categories (api keys, JWTs, …), and shows the
  masked result. The probe text is sent in the request body, never a URL, and the response
  never echoes the matched secret.
- **Search** was the journal-integrity surface; it shipped aliased to Data Lake and
  has been retired from the UI (Day 28). Tamper-evidence still runs every minute
  via the daemon's journal-verify cron and is covered by kernel/journal
  unit tests — the kernel is the auditor, the e2e is not.

## Transparency — "why did it do that?"

In **Live Stream** (the journal browser under Observe), expand any event and click
**trace cause**. It walks the event's *causation chain* — from the root cause down to
this event — crossing correlation boundaries the filters can't, so you can see e.g.
a heartbeat tick → the initiative it raised → the run that acted. A sub-agent's
parent run is surfaced too.

## Editing knowledge & autonomy

Most stores are fully CRUD-able from their views:

- **Standing** — create / edit / pause / remove orders; per-order history.
- **Schedules** — create / edit (interval, daily, window, once); preview next fire times.
- **Memory** — teach a fact; revise (supersede) one.
- **World** — add entities, relate them, edit aliases/attrs.
- **Skills** — author and revise skills.
- **Prompts** — manage the prompt library (also import/export).

## Safety notes

- The token in the URL authenticates the whole session — keep it private and keep the
  address on loopback unless you deliberately enable a password-protected tunnel.
- **GET** routes are read-only by construction (enforced by a test); **POST** routes are
  the only ones that mutate.
- "Runtime-only" controls (pause) reset on restart; cadence and dial persist.
- Restoring a full snapshot or importing standing/schedules onto a *non-empty* daemon
  duplicates the additive domains — prefer it for fresh daemons.
