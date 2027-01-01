# AGEZT Operations Guide

This document covers day-2 operations for a running AGEZT daemon: health
checks, metrics, triage, cost management, backup/restore, and the runbooks an
operator needs when something goes wrong. It is written for operators running
AGEZT as a resident process (server, VPS, or local workstation).

> This is a living document. It reflects the operational surfaces present in the
> source at the time of writing. Commands and flags may evolve; always check
> `agt <cmd> --help` for the current surface.

## Operational surface map

| Concern | Command / endpoint | Notes |
|---|---|---|
| Preflight health | `agt doctor [--strict] [--json]` | base dir, daemon reachability, version skew, journal integrity, tools |
| Status overview | `agt status [--json]` | daemon health, provider, model, channels, HTTP bindings |
| Liveness probe | `GET /healthz` | unauthenticated; process is alive |
| Readiness probe | `GET /readyz` | unauthenticated; can serve work (not halted) |
| Metrics | `GET /metrics` (token-authed) | Prometheus text format; `agezt_` prefix |
| Spend tracking | `agt budget [--json]` | global + per-task-type caps, strict-pricing posture |
| Budget control | `agt budget set <amount\|0\|off>` | change the daily limit, now and for later starts |
| Budget check | `agt budget check [--task-type <t>]` | headroom before a run; exit 3 if exhausted |
| Agent budget (per-run) | `agt agent add\|set --max-cost <usd>` | per-run spend cap per roster agent (0 = unlimited) |
| Agent budget (per-day) | `agt agent add\|set --max-daily <usd>` | per-day spend cap per roster agent (0 = unlimited) |
| Cache savings | `agt cache [--since <dur>] [--json]` | prompt-cache tokens + $ saved |
| Event audit | `agt why <event_id> [--payload]` | walk the BLAKE3-hash-chain correlation |
| Journal verify | `agt journal verify` | verify the hash chain integrity |
| Journal tail | `agt journal tail [N] [--json]` | recent events |
| Policy decisions | `agt edict log [N] [--denied]` | recent allow/deny audit |
| Policy stats | `agt edict stats [--since <dur>]` | denial rate + per-capability breakdown |
| Agent authority | `agt agent authority <slug> [--json]` | effective runtime policy proof |
| Update | `agt update [--check]` | replaces `agezt` and `agt` with the newest release; restart `agezt` afterwards |
| Backup | `agt backup [--out <file>]` | the daemon's state, without credentials or the workspace |
| Backup inspect | `agt backup inspect <file>` | read bundle manifest without restoring |
| Restore | `agt restore <file> [--home <dir>]` | restore a backup into a fresh home |
| Vault | `agt vault encrypt` / `agt vault rotate` | at-rest encryption + key rotation |
| Provider check | `agt provider check --all` | verify credentials + latency + cost |
| Halt / resume | `agt halt` / `agt resume` | freeze / clear all in-flight runs |
| Shutdown | `agt shutdown` | graceful exit (CI-friendly) |
| Live activity | `agt pulse` | real-time event tail |
| Run inspection | `agt runs list` / `agt runs show <id>` | run history + event arc |

---

## 1. Health and readiness

### `agt doctor` — the first thing to run

`agt doctor` is the preflight checklist. Run it when something feels wrong or
as a first step after boot.

```bash
agt doctor
agt doctor --strict    # exit non-zero on warnings too (CI/monitoring)
agt doctor --json      # machine-readable for automation
```

It checks on this side:

- **base dir** — resolvable, writable
- **memory store** — not corrupt
- **plugins** and **tenant peers** — settings that keep a daemon from starting
- **daemon reachability** — control-plane socket recorded and responding
- **version skew** — CLI and daemon protocol versions match
- **journal integrity** — BLAKE3 hash chain verifies

The daemon then checks itself: a model provider is set up, tools, channels, budget,
disk, schedules, standing orders, agents, peers, whether the latest runs all failed, and in the last 24 hours the provider
fallbacks, approvals nobody answered, webhook failures and blocked connections. The
console's **Settings → Health** page shows the same list. A check that could not be made
is a warning that says so.

Exit codes:

- `0` — nothing failed (warnings are advisories by default)
- `1` — at least one check failed (or a warning under `--strict`)
- `2` — usage error

### Liveness vs readiness (deployment probes)

AGEZT exposes two unauthenticated probe endpoints for container/k8s/systemd
orchestration:

```text
GET /healthz   → 200 {"status":"ok"}    (process is alive)
GET /readyz    → 200 {"status":"ready"} | 503 {"status":"not_ready","reason":"halted"}
```

- **Liveness** (`/healthz`): the HTTP server can answer. Use for liveness probes
  and uptime monitors. No state, no sensitive fields.
- **Readiness** (`/readyz`): the daemon can serve work right now. Returns 503 when
  halted. Use for readiness probes and load-balancer health checks so a halted
  daemon stays live but is pulled from rotation.

These are intentionally unauthenticated so deployment tooling can probe without
a credential. They expose only liveness/readiness — never version, model, or
run data.

---

## 2. Metrics

The `/metrics` endpoint exposes Prometheus-format metrics. Unlike `/healthz`
and `/readyz`, it is **token-authenticated** because it exposes spend and
activity volume. The counters are daemon-wide, so it takes the **daemon admin
token** (`rest.token`); a per-tenant token gets 401.

```bash
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8800/metrics
```

Metrics use the `agezt_` prefix. The daemon injects the gauge source; this
package only formats. The set may grow; at the time of writing it includes
active run counts and related activity gauges. Check the live endpoint for the
current set.

### Prometheus scrape example

```yaml
scrape_configs:
  - job_name: "agezt"
    static_configs:
      - targets: ["localhost:8800"]
    authorization:
      credentials: "<your-daemon-token>"
```

### Grafana dashboard suggestion

A minimal dashboard should include:

- `agezt_active_runs` — gauge: runs in flight
- `agt budget` output — spend vs ceiling (scrape via textfile collector or a
  custom exporter that calls `agt budget --json`)
- `agt edict stats` output — denial rate over time
- `agt cache` output — cache savings trend

AGEZT does not ship a prebuilt Grafana dashboard JSON. Build one from the
metrics endpoint + the CLI JSON outputs above.

---

## 3. Cost management

### Daily spend tracking

```bash
agt budget              # current-day spend vs ceiling + per-task-type caps
agt budget --json       # machine-readable
```

The budget view shows:

- **global** spend vs daily ceiling (percentage)
- **pricing posture** — strict (unpriced models refused) or lax (charged a mid-tier rate)
- **per task type** — spend vs cap for each configured task type

### Changing the daily limit

The limit is $20 until you change it. Mission Control in the console shows and
changes it too.

```bash
agt budget set 25       # set daily ceiling to $25
agt budget set 0        # remove ceiling (unlimited)
agt budget set off      # same as 0
```

It applies at once and is kept for later starts. `AGEZT_DAILY_CEILING` (dollars) set
in the environment wins over the kept value at a start.

At 80 % of the limit the daemon journals `budget.near_limit`, a warning in the
console and, with `AGEZT_ALERT_NOTIFY=on`, on your channels. At 100 % runs stop until
midnight UTC. A restart does not start the day over: today's spend is read back from
the journal. Spend from before this version counts for the day, not for single agents.

This requires the admin token; tenant tokens cannot change the budget. The agent's
config tool writes only the model settings and those of skills (`AGEZT_X_…`).

### Pre-run headroom check

```bash
agt budget check                    # will the global budget allow a run?
agt budget check --task-type coding # will the coding task-type cap allow it?
```

Exit code `3` means the budget is exhausted — useful in CI/scripts to fail
before submitting a run that would exceed the cap.

### Per-agent budget limits (roster profiles)

Beyond the global daily ceiling, each roster agent carries its own optional
per-run and per-day spend cap. These give fine-grained control when different
agents have different cost tolerances.

#### Default: unlimited

A roster agent is born with **no budget limits** — `max_cost_mc` (per-run)
and `max_daily_mc` (per-day) both default to `0`, which means **unlimited**:

```
agt agent add researcher
agt agent show researcher --json | jq '.max_cost_mc, .max_daily_mc'
# → 0
# → 0
```

The governor enforces these caps only when they are non-zero:
- Per-run: `if maxCost > 0 { ctx = runtime.WithMaxCost(ctx, maxCost) }`
- Per-day: `if req.AgentDailyCeilingMc > 0 { ... }`

This is verified by `TestAdd_BudgetRemainsUnlimitedByDefault` in
`kernel/modules/agents/roster/roster_test.go`.

#### Setting agent budget caps

**CLI — agent add:**
```bash
agt agent add researcher \
  --max-cost 0.50         `# $0.50 per run` \
  --max-daily 5.00        `# $5.00 per day`
```

**CLI — agent set (update):**
```bash
agt agent set researcher \
  --max-cost 1.00         `# $1.00 per run` \
  --max-daily 10.00       `# $10.00 per day`
```

**CLI — remove a cap (back to unlimited):**
```bash
agt agent set researcher --max-cost 0     # per-run: unlimited
agt agent set researcher --max-daily 0    # per-day: unlimited
```

> `--max-cost` and `--max-daily` accept dollar amounts (`0.50`, `$1.00`).
> `0` or a negative amount is a usage error — omit the flag entirely to
> leave the current value unchanged.

**API — capabilities patch (individual fields):**
```json
POST /api/agents/capabilities
{ "ref": "researcher", "max_cost_mc": 500000000, "max_daily_mc": 1000000000 }
```

Microcent conversion: $1 = 1_000_000_000 µ¢ (stored as `int64` in
`roster.Profile.MaxCostMc` / `MaxDailyMc`). Both fields are optional; omit
to leave the existing value untouched.

**API — agent edit (full profile):**
```json
POST /api/agents/edit
{ "ref": "researcher", "profile": { "max_cost_mc": 500000000, "max_daily_mc": 1000000000 } }
```

> The edit endpoint uses a **PATCH** semantic (since commit `46427ea`):
> only fields explicitly present in the JSON payload are applied. Omitting
> `max_cost_mc` or `max_daily_mc` leaves them unchanged.

#### How limits are enforced

| Cap | Where | Effect |
|---|---|---|
| `MaxCostMc` (per-run) | `kernel/controlplane/server.go` `handleRun` at line 1686–1691 | `runtime.WithMaxCost` caps cumulative provider spend for that single run |
| `MaxDailyMc` (per-day) | + `kernel/governor/governor.go` daily-budget pre-check at line 648 | Governor compares today's spend against the agent's daily ceiling before each completion; refuses with `ErrAgentBudgetExceeded` when hit |
| Governor's `DailyCeilingMicrocents` (system-wide) | `kernel/governor/governor.go` at line 44, default $20 | Independent safety net — applies to ALL runs regardless of per-agent limits |

The daily cap resets at UTC midnight. The per-run cap is reset per invocation
(a new `agt run` or delegated sub-agent run gets a fresh budget).

#### Agent identity ledger (M793)

When a named roster agent runs, its `MaxDailyMc` is carried as the
"agent identity" into every completion — including runs, delegated
sub-agents, and standing firings — so ALL spend under that agent identity
counts toward the same daily ceiling:

```
kernel/controlplane/server.go:1558
  ctx = runtime.WithAgentIdent(ctx, p.Slug, p.MaxDailyMc)
```

This means a $2/day agent that delegates to 10 sub-agents still caps total
spend at $2 across all of them.

#### System guardians

Shipped system agents (the daemon's own self-healing fleet) have **their own
defaults** applied at profile creation:

| Cap | Default | Constant |
|---|---|---|
| `MaxCostMc` | 50_000_000 µ¢ ($0.05) | `defaultSystemGuardianMaxCostMc` |
| `MaxDailyMc` | 50_000_000 µ¢ ($0.05) | `defaultSystemGuardianMaxDailyMc` |

These are applied by `applySystemGuardianDefaults()` in
`kernel/modules/agents/roster/roster.go` and enforced by `TestAdd_SystemGuardianDefaults*`
tests. They can be overridden via CLI or API like any other agent.

#### Unit tests

| Test | File | What it covers |
|---|---|---|
| `TestAdd_BudgetRemainsUnlimitedByDefault` | `kernel/modules/agents/roster/roster_test.go` | Regular agents have `MaxCostMc=0`, `MaxDailyMc=0` (unlimited); explicit caps are honored |
| `TestAdd_AssignsIdentityAndDefaults` | `kernel/modules/agents/roster/roster_test.go` | Budget defaults (0) are part of the identity defaults check |
| `TestAdd_SystemGuardianDefaultsQuietCappedAndIsolated` | `kernel/modules/agents/roster/roster_test.go` | System guardians get their own budget defaults |
| `TestUpdate_SystemGuardianCannotLoosenQuietDefaults` | `kernel/modules/agents/roster/roster_test.go` | System guardian budgets are re-raised on edit |
| `TestAgentCapabilities_PatchesResourceAuthority` | `kernel/controlplane/roster_test.go` | Budget fields can be patched via capabilities endpoint |

---

## 4. Policy and governance triage

### Guarded profile

`AGEZT_POLICY_PROFILE=guarded` makes the daemon ask before an agent acts outside
its own workspace. Without the setting (or with `open`) every capability is on.
Restart to apply. The installers write it for a new install and leave an existing
one as it is; a daemon you build and start yourself needs the setting.

| Asks first | Stays free |
|---|---|
| shell commands and code (`shell`, `code.exec`, `coding`, `acp_agent`, `remote_run`) | files inside the workspace |
| changing something on the web or at home (`http.post`, `browser.action`, `homeassistant.call`) | reading the web and searching |
| the tools of MCP servers and plugins, and installing tools (`mcp.call`, `plugin.call`, `mcp.install`, `market.install`, `tool.forge`) | memory, notes, tasks and schedules |
| the daemon's settings (`config.write`) | messages to your own configured recipients |

Runs that a schedule, a standing order or a sub-agent starts ask in the same way.
Money has no approval of its own: the spend ceiling in section 3 is the limit.

Answer a request on the console's Approvals page or with `agt`:

```bash
agt approvals                     # what is waiting
agt approve <id>                  # this call only
agt approve <id> --run            # this capability, for the rest of the run
agt approve <id> --always         # this capability, for good
agt deny <id>
agt edict level shell ask         # take an "always" back
```

`--run` and `--always` cover the whole capability, not one command: `--always` on
a `shell` request allows every later shell command, including ones that change the
daemon's own policy. `--run` includes the run's sub-agents. A standing order with a trust
ceiling keeps asking about the capabilities in the left column, even one allowed
for good. With the initiative mode `ask` (or a ceiling of `L1`) it may only read,
use its memory and message you without asking. Those requests, and the ones a
safety guard raises, can only be answered one call at a time.

With a Telegram bot configured, each request also arrives there with buttons to
approve once, approve for this task, always allow, or deny. Only approvers can
press them, in their own private chat with the bot, never in a group. The approver
is the one private chat in `AGEZT_TELEGRAM_CHAT_ID`; if you allow several people,
name the approvers' user ids in `AGEZT_TELEGRAM_APPROVERS`, otherwise Telegram
approvals stay off. The request text, secrets redacted, goes through Telegram's
servers. An input over 12,000 characters, or one with a secret in it, can only be
denied there. While a task waits, the bot goes on answering other messages.

Signal, WhatsApp (Cloud API and gateway), LINE and WeCom carry requests too. The
approver gets the request with a code and writes `yes 1234` to allow it once or
`no 1234` to deny it; a bare "yes" goes to the agent and approves nothing. The rules
are the same: the only person in the channel's allowlist is the approver, with
several people name them in `AGEZT_SIGNAL_APPROVERS`, `AGEZT_WHATSAPP_APPROVERS`,
`AGEZT_WHATSAPPGW_APPROVERS`, `AGEZT_LINE_APPROVERS` or `AGEZT_WECOM_APPROVERS`, and
nobody can answer from a group. For the task or for good can only be allowed in the
console, with `agt`, or on Telegram. WhatsApp's Cloud API delivers a
request only within 24 hours of the approver's last message.

On Discord the bot sends the request to the approver as a direct message with buttons
to approve once or deny; on Slack the app writes it in their direct message and they
answer `yes 1234` or `no 1234` there. Both allow whole channels rather than people, so an
approver must be named: your user id in `AGEZT_DISCORD_APPROVERS`, your member id (`U…`)
in `AGEZT_SLACK_APPROVERS`. Two-way messages must be set up. Discord needs a server you
share with the bot and direct messages allowed from it. The Slack app needs the scopes
`im:write` and `im:history`, the event `message.im` and its Messages tab turned on; an app
that is already installed must be installed or connected again to get the scopes.

On Matrix the bot makes a room of its own for each approver named in
`AGEZT_MATRIX_APPROVERS` (`@you:server`) and invites them; accept the invitation and answer
`yes 1234` or `no 1234` in that room. The bot makes it so that nobody else can invite
there, looks who is in the room before each request, and sends nothing while anybody else
is. The bot cannot read encrypted rooms, so this does not
work on a homeserver that encrypts every new room. Whoever runs the bot's homeserver, or
yours, can read the requests and could answer in your name: name approvers only on servers
you trust with that.

The remaining channels carry no requests, because the sender could be forged or the
message would be public.

A request waits 30 minutes (`AGEZT_APPROVAL_TIMEOUT`) and is then denied; the run
goes on without that action. "Always" answers are journaled and survive a restart
unless `AGEZT_EDICT_DURABLE=off`. In the open profile only what restricts survives: deny rules,
stricter levels and a stricter approval mode set with `agt edict` or in the console. A
loosening lasts until the restart there; `AGEZT_EDICT_DURABLE=on` keeps both, `off` neither.
Switching an existing install to the profile does
not bring back permissions given before the switch. In a multi-tenant setup each tenant starts
guarded too. Its requests wait among yours, marked with the tenant's name, in the console and
in `agt approvals`; they are not sent to your chats, and "always" holds for that tenant only.

### Denial audit

When an agent's tool call is refused, the decision is journaled as a
`policy.decision` event. Surface it with:

```bash
agt edict log               # recent decisions (allow + deny)
agt edict log --denied      # denials only
agt edict log 20 --json     # last 20, machine-readable
```

Each decision line shows: timestamp, verdict (allow / DENY / DENY-hard),
capability, tool, and reason.

### Denial aggregate

```bash
agt edict stats             # total, allowed, denied, denial rate
agt edict stats --since 1h  # last hour only
```

A **spike in denials** is a signal worth investigating — it may indicate prompt
injection, a misconfigured agent, or a policy regression.

### Effective authority per agent

```bash
agt agent authority <slug>          # merged profile + policy overlay
agt agent authority <slug> --json   # machine-readable
```

This shows the effective runtime authority: tool allow/deny, trust ceiling,
memory scope, workdir, config overrides, approval mode, capability levels (with
ceiling-cap annotations), and the hard-deny floor. Use it to verify that
displayed authority matches enforced authority.

---

## 5. Event audit and forensics

### Walking the causality chain

Every run, tool call, wake, and policy decision is an event in a
tamper-evident, BLAKE3-hash-chained journal.

```bash
agt why <event_id>              # events sharing the correlation
agt why <event_id> --payload    # include payload bodies
agt why <event_id> --json       # full JSON for jq piping
```

The output includes the causation provenance chain (the events that *caused*
this one, root first) and a parent-correlation backlink for sub-agent runs.

### Journal integrity

```bash
agt journal verify              # verify the hash chain
```

Run this periodically (or in monitoring) to detect journal corruption early.
`agt doctor` also runs this as one of its checks.

### Recent events

```bash
agt journal tail 50             # last 50 events
agt journal tail 50 --json      # machine-readable
```

---

## 6. Backup and restore

### Backing up

`agt backup` writes a snapshot of the daemon's state. It runs **offline** (daemon
stopped).

```bash
# Stop the daemon first for a consistent snapshot.
agt shutdown

# Create the backup.
agt backup --out agezt-backup-$(date +%Y%m%d).tar.gz

# Restart the daemon.
./bin/agezt
```

The backup captures:

- the journal and the model catalog
- memory, the world model, taste, skills and forged tools
- agents, seats, schedules, standing orders, workflows, tasks and objectives
- the board, artifacts, data lake, marketplace state and MCP servers
- settings, the config center and chat prompts

These stores own their files. The daemon does **not** rebuild them from the
journal, so a bundle made before this list existed (format v1: journal and
catalog only) cannot bring them back. Make a new one.

It leaves out, and prints a line for each one it finds:

- credentials and tokens (`creds.json`, console password, API tokens)
- `workspace/` and `sandbox/` — copy these directories yourself
- browser sessions, plugin executables, undo points and in-flight runs
- `tenants/` — each tenant is a home of its own; back it up with `--home`

In settings, MCP servers, workflows and the config center, credentials are
written blank: MCP `env`, `headers`, URL paths and every argument except the npm
package name,
webhook secrets, fields and flags named
like a key or token, passwords in URLs, and config entries not rated `public` or
`internal`. Restore lists them so you can set them again.
Other text is saved as it is: a key pasted into a memory, a prompt or an MCP
argument is in the bundle. Treat the file as private.

### Inspecting a backup

```bash
agt backup inspect agezt-backup-20260620.tar.gz
agt backup inspect agezt-backup-20260620.tar.gz --json
```

This reads the manifest (journal head seq + hash, included subtrees) and lists
the contents without unpacking — so you can verify a bundle before restoring it
onto a fresh host.

### Restoring

```bash
agt restore agezt-backup-20260620.tar.gz --home /path/to/fresh-home
```

Restore only a bundle you made or trust. It brings back MCP servers, forged tools
and workflows, and the daemon runs those.

Restore unpacks into a home that holds no state yet. Enter provider and channel
keys again, and set the secrets the command lists. Schedules come back enabled:
do not run the old and the restored daemon at the same time.

### Backup/restore drill

Run this drill periodically to verify your backup is restorable:

```bash
# 1. Back up the running home.
agt shutdown
agt backup --out /tmp/drill-backup.tar.gz

# 2. Restore into a fresh temp home.
agt restore /tmp/drill-backup.tar.gz --home /tmp/drill-home

# 3. Boot the daemon against the restored home and verify.
AGEZT_HOME=/tmp/drill-home ./bin/agezt &
sleep 2
AGEZT_HOME=/tmp/drill-home agt doctor
AGEZT_HOME=/tmp/drill-home agt journal verify
AGEZT_HOME=/tmp/drill-home agt memory list
AGEZT_HOME=/tmp/drill-home agt agent list
AGEZT_HOME=/tmp/drill-home agt schedule list

# 4. Clean up.
AGEZT_HOME=/tmp/drill-home agt shutdown
rm -rf /tmp/drill-home /tmp/drill-backup.tar.gz
```

The backup is sound when `doctor` and `journal verify` pass **and** your memory,
agents and schedules are there.

---

## 7. Vault and credential management

### Encrypt the vault at rest

```bash
agt vault encrypt
```

Credentials are stored in an AES-256-GCM envelope. Once encrypted, the daemon
needs the passphrase to decrypt at boot. Never store the passphrase in the same
location as the vault.

### Rotate the passphrase

```bash
agt vault rotate
```

Rotation re-derives the key with the new passphrase and re-encrypts the vault.
Run this periodically and whenever a passphrase may have been exposed.

### Verify credentials

```bash
agt provider check          # check the configured provider
agt provider check --all    # check all registered providers
```

This performs a live roundtrip (latency + cost) so you can confirm credentials
work before relying on them.

---

## 8. Halt, resume, and shutdown

### Halt — freeze everything instantly

```bash
agt halt --reason "investigating an incident"
```

Halt freezes all in-flight runs. New runs are refused. The daemon stays alive
and `/healthz` keeps answering, but `/readyz` returns 503 so a load balancer
pulls it from rotation.

### Resume — clear the halt

```bash
agt resume --reason "incident resolved"
```

### Shutdown — graceful exit

```bash
agt shutdown
```

Signals the daemon to drain and exit cleanly. Use this in CI and for planned
restarts. The daemon waits for in-flight handlers to finish.

Work that is not finished after that wait (`AGEZT_DRAIN_TIMEOUT`, 15s by default),
or that a crash or a power cut interrupts, goes on when the daemon starts again. Its
answer goes to the chat, the schedule or the standing order that asked for it.
`AGEZT_RESUME=off` turns this off.

Chat messages that wait behind such work are kept too, in `channels/waiting` below the
AGEZT home, until their turn has come. After the start they are answered in order, once
the interrupted work in the same chat has ended or asks for an approval. One that is
more than a day old is not acted on any more; whoever wrote it is told so. A backup
leaves these messages out, as it does unfinished work. They are kept also with
`AGEZT_RESUME=off`; only work that had begun is then not taken up again.

---

## 9. Live monitoring

### Pulse — real-time event tail

```bash
agt pulse                        # live tail of all events
agt pulse --correlation <id>     # tail one run's event chain
agt pulse --since 0 --replay-rate 50   # historical replay at 50x
```

### Runs — history and inspection

```bash
agt runs list                    # recent runs
agt runs show <correlation_id>   # a run's full event arc + stats
agt runs stats                   # aggregate run statistics
```

---

### Scheduled work and where its answers go

A schedule made in a chat sends its answers back to that chat, as long as the chat
is still in the channel's allowlist. It says so once when it starts to fail and once
when it works again. A schedule made with `agt schedule add` or in the console has
no chat: its answers are in the run, or go to every configured chat with
`AGEZT_SCHEDULE_NOTIFY=on`. Continuous loops never send their answers.

## 10. Incident triage runbooks

### "An agent did something unexpected"

```bash
# 1. Find the run.
agt runs list

# 2. Walk its event chain.
agt why <event_id> --payload

# 3. Check policy decisions for that run.
agt edict log --json

# 4. Check the agent's effective authority.
agt agent authority <slug>

# 5. If needed, halt the daemon to stop further action.
agt halt --reason "investigating"
```

### "Spend is higher than expected"

```bash
# 1. Check current spend.
agt budget

# 2. Check which task types are consuming.
agt budget --json | jq '.per_task[]'

# 3. Tighten the ceiling immediately if needed.
agt budget set 5

# 4. Enable strict pricing to block unpriced models.
# (restart with AGEZT_PRICING_STRICT=on)
```

### "A tool call was denied unexpectedly"

```bash
# 1. Find the denial.
agt edict log --denied

# 2. Check the capability's trust level.
agt edict show

# 3. Check the agent's effective authority.
agt agent authority <slug>

# 4. Walk the event chain for context.
agt why <event_id>
```

### "Journal corruption suspected"

```bash
# 1. Verify the chain.
agt journal verify

# 2. If corrupt, run doctor for a full diagnostic.
agt doctor

# 3. Restore from the latest backup if needed.
agt shutdown
agt restore agezt-backup-<latest>.tar.gz --home <fresh-dir>
```

### "Plugin crashed or is misbehaving"

```bash
# 1. List loaded plugins.
agt plugin list

# 2. Check the daemon log for plugin errors.
# (the daemon log is at $AGEZT_HOME/daemon.log)

# 3. Disable or remove the plugin.
agt plugin remove <name>

# 4. The daemon supports hot-reload; verify the plugin reloaded cleanly.
agt plugin list
```

---

## 11. Multi-tenant operations

When `AGEZT_MULTITENANT=on`, the daemon serves isolated tenant kernels.

```bash
agt tenant create <id>       # create an isolated tenant
agt tenant list              # list tenants
agt tenant token <id>        # reveal the per-tenant token
agt tenant rm <id>           # remove a tenant
```

Tenant-aware commands accept `--tenant <id>`:

```bash
agt budget --tenant <id>
agt edict log --tenant <id>
agt why <event_id> --tenant <id>
```

The admin token authorizes any tenant; a tenant token authorizes only its own. A tenant's
token can make the tenant's policy stricter, never looser: to raise a level, remove a deny
rule or relax the approval mode, use the admin token (`agt edict ... --tenant <id>`).
See `docs/THREAT-MODEL.md` T8 for tenant boundary caveats.

---

## 12. Monitoring checklist

Minimum recurring checks for a production deployment:

| Frequency | Check | Command |
|---|---|---|
| Every scrape | Liveness + readiness | `/healthz`, `/readyz` |
| Every scrape | Metrics | `/metrics` |
| Hourly | Spend vs budget | `agt budget` |
| Hourly | Denial rate | `agt edict stats --since 1h` |
| Daily | Journal integrity | `agt journal verify` |
| Daily | Doctor (strict) | `agt doctor --strict` |
| Weekly | Backup drill | see §6 |
| Monthly | Vault rotation | `agt vault rotate` |
| Monthly | Credential verification | `agt provider check --all` |

---

## 13. Example operator wiring

AGEZT exposes probes, metrics, and CLI checks; it does not install your monitoring stack. Use these as starting points, not bundled defaults.

### Prometheus scrape sketch

```yaml
scrape_configs:
  - job_name: agezt
    metrics_path: /metrics
    static_configs:
      - targets: ["127.0.0.1:8800"]   # AGEZT_REST_ADDR, not the console
```

Pair `/metrics` with `/healthz` and `/readyz` probes. Keep auth/tunnel policy consistent with your deployment; do not expose daemon control surfaces publicly without the controls in `docs/THREAT-MODEL.md` and `docs/OPERATIONS.md`.

### Grafana starter panels

Build panels from `/metrics` and CLI JSON outputs for:

- daemon readiness and health;
- active/running runs;
- daily spend vs budget;
- policy denials per hour;
- approval queue size;
- provider fallback/retry counts;
- journal verification failures;
- doctor/repair events;
- mailbox/help escalation counts.

### Backup scheduling examples

Cron-style example:

```cron
# Daily AGEZT backup at 03:15 local time.
15 3 * * * /usr/local/bin/agt backup --out /var/backups/agezt/agezt-$(date +\%Y\%m\%d).tar.zst >/var/log/agezt-backup.log 2>&1
```

Systemd timer deployments should run the same `agt backup` command from a locked-down service account and periodically run a restore drill against a scratch `AGEZT_HOME`.

### Vault rotation checklist

- Schedule a monthly reminder for `agt vault rotate`.
- Verify providers after rotation with `agt provider check --all`.
- Keep recovery material outside the AGEZT config directory.
- Record the rotation in your operator change log.

### Platform-specific validation notes

Some tests are intentionally environment-conditional. Keep a CI matrix broad enough that skipped local checks are covered somewhere:

- Linux CI should cover warden/resource-limit behavior, namespace handling, nofollow/symlink behavior, Unix permission-bit expectations, and other filesystem semantics that Windows cannot prove.
- Windows CI should cover path, shell, and service behavior where process isolation downgrades to timeout/output/env/workdir controls, plus permission/fallback behavior that differs from Unix mode bits.
- macOS CI should cover developer install and filesystem behavior if macOS is a supported operator target.
- Tool-runtime CI images should include optional helper runtimes where practical (`python`, `go`, `git`, code execution runtimes) so live plugin/tool tests do not skip for missing binaries.
- Timing-sensitive checks may skip on noisy hosts; keep at least one stable CI lane for pulse/tool-log pacing assertions.

---

## What is explicitly out of scope

- AGEZT does not ship a prebuilt Grafana dashboard. Build one from `/metrics`
  + CLI JSON outputs.
- AGEZT does not provide built-in alerting. Wire the metrics/probes into your
  existing monitoring stack (Prometheus, Grafana, Datadog, etc.).
- AGEZT does not auto-rotate vault passphrases. The operator must run
  `agt vault rotate` on a schedule.
- AGEZT does not auto-backup. The operator must schedule `agt backup` (cron,
  systemd timer, etc.).
