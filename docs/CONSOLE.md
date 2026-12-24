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
that host to the Web UI allowlist and prints the public console URL. With a password and
strict mode, the public URL still carries the boot token and the UI requires the password
session too; with a password and non-strict mode, the public URL opens the password login
screen without embedding the token.

- **⌘K / Ctrl-K** opens the command palette: jump to any view, start a new chat, open a
  run, or trigger appearance/config export-import.
- **Theme, accent colour and console name** are per-device (stored in your browser) and
  apply instantly. **Persona, prompt library and routing** live on the daemon.

## The views, at a glance

The sidebar is two levels: a **section** rail (the job you are doing) and that
section's **destinations**. A destination with more than one facet shows a tab
strip at the top of the page — the tabs are ordinary views with their own
`#hash`, so every bookmark and deep link keeps working. See
[CONSOLE-IA.md](CONSOLE-IA.md) for why it is shaped this way.

- **Talk** — Jarvis (the presence surface), Chat, Voice.
- **Observe** — Monitor (*Mission Control* · *Alerts* · *Health* · *Live Stream*), Timeline (*Timeline* —
  new in the V2 console, `?v2=1`), Runs (*Runs* — a table in the V2 console, with
  every run's own page at `#runs/<correlation_id>`).
- **Automate** — Workflows (a table in the V2 console, with the filter counts on the
  chips — and every workflow has an **address** of its own, `#workflows/<name>`), Triggers
  (*Schedules* — a table in the V2 console, with
  the filter counts on the chips · *Standing orders* — also a table in the V2 console,
  with the counts on the chips and the order's life story under its row), Autonomy
  (the proactive heartbeat; its feed is a table in the V2 console too). The V2
  Schedules and Standing surfaces create and edit
  through **one form each**, written on the Radix primitives — the V2 table and the
  legacy console open the same form, so there is a single set of rules for what a
  schedule may be and for what a standing order may do. The same is true of the
  Autonomy **heartbeat console**: one component, rendered by both consoles.
- **Govern** — Approvals (grant/deny the agent's pending ask-class actions —
  human-in-the-loop; in the V2 console it is **two tables** — what is waiting, with the
  whole decision context under one row expansion, and what was already decided — and the
  header bell is written once on a Radix Popover and rendered by both consoles),
  Policy (the capability control center — in the V2 console it opens with a
  **posture sentence** naming the level most capabilities sit at and the ones that
  break it, the hard-deny list is a **table** that says why a rule it may not
  remove has no button instead of drawing a silent gap, and the decision log is
  **paged** on the daemon's cursor with every row opening the run it came from;
  its five forms are written once on Radix dialogs and opened by both consoles),
  Oversight (*Overseer* — in the V2 console it is four **tables**: who is asking
  for help and how long they have waited, what is running right now, who is on the
  roster with the quick actions this console offers, and what just happened; the
  graveyard is counted **beside** the live roster instead of inside it, a retired
  agent carries the daemon's own reason, a control this console will not offer says
  why instead of drawing a silent gap, and a read that failed says so instead of
  rendering an empty list · *Council*).
- **Agents** — Agents, Roster, Skills, Capabilities (*Marketplace* ·
  *Execution Profiles*), Sandbox.
- **Knowledge** — Memory, World, Thinking Partners (*Research* · *Analyst* ·
  *Reflect*), Data & Files (*Data Lake* · *Artifacts & Files*).
- **Connect** — Providers & Models (*Models & Keys* — this is where API keys live),
  Routing (*Fallback Chains*), Channels, Integrations (*MCP Servers* ·
  *ACP Agents* · *Connections* — the catalog there is the source of truth for env
  var names so they match what the Governor looks up).
- **Admin** — Setup, Config Center, Identity (*Prompts*), Backups.

Four legacy hashes are aliases for the surfaces that absorbed them: `#files` opens
Artifacts & Files in its file-manager mode, `#config` opens Config Center (the
effective-configuration fold), `#dashboard` opens Mission Control, and any of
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
