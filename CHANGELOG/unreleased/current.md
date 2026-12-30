# Changelog — current

This file holds the active `[Unreleased]` working set.

### Security

- **Tenants work in a home of their own.** With `AGEZT_MULTITENANT=on`, a tenant's agents got the
  very tools of the owner. They read and changed the files in the owner's workspace, saw and could
  steer the owner's agents and runs, and could plant a schedule that then ran as the owner. Now
  each tenant has its own set of tools over `tenants/<id>`, with a workspace, artifacts, schedules
  and all else of its own. **This changes existing installs:**
  - A tenant starts with an empty workspace, also when `AGEZT_WORKSPACE` is set. What tenants wrote
    before is still in yours. If you do not trust them all, look through your workspace, artifacts,
    schedules, standing orders, workflows, agents, skills, forged tools, MCP servers, workboard,
    tables and settings. The journal in `tenants/<id>/journal` has every call as `tool.invoked`.
  - Tenants' agents no longer have `schedule`, `standing`, `notify`, `send_media`, `board` and
    `config`: these work for the owner only.
  - `agt tenant rm` deletes the tenant's files along with the rest of its home.
  - Tenants' agents start no programs of their choice: `shell`, `code_exec`, `coding`,
    `acp_agent`, `mcp` and `tool_forge` are off for them. Programs run as the daemon's user and can
    reach whatever that user can, your files included. If you trust your tenants with that, set
    `AGEZT_TENANT_PROGRAMS=on` and restart.
- **A tenant cannot loosen the rules you gave it.** A tenant's own token could remove a deny rule
  that you had added for that tenant, raise a capability to "allow", turn the approval mode off, and
  start a run with `auto_approve_caps` or `prompt_injection_trust`. In the guarded profile that got
  round every question. Now a tenant's token can only make its rules stricter; loosening takes your
  token, with `agt edict ... --tenant <id>`. That holds for a rule the tenant set itself, too.
  - What a tenant loosened before stays as it is. `agt edict overlay --tenant <id>` lists every
    changed level, rule and mode. From now on the journal names who changed it: `tenant` or
    `operator`.

- **Your deny rules stay, and stay deleted, over restarts.** In the guarded profile (and with
  `AGEZT_EDICT_DURABLE=on`) a restart numbered the rules you had added anew, but the journal knew
  them by their old numbers. After you had removed one rule and restarted, the next rule you added
  could silently push out an older one at the following restart, and a removed rule could come
  back. Now a rule keeps its number for good. Rules that an older version lost this way are
  found again in the journal where it shows them; look at your rules once with `agt edict`.

- **A rule you set in the open profile outlives a restart.** Installs from before the guarded
  profile forgot every `agt edict` change when the daemon restarted, also "always refuse this",
  and did not say so. Now deny rules, stricter levels and a stricter approval mode stay. What
  loosens the policy still ends with the restart, unless `AGEZT_EDICT_DURABLE=on`; with `off`
  nothing stays. Rules that an earlier version has forgotten do not come back: look with
  `agt edict` whether yours are there, and add them once more if not.

- **An agent changes only settings that are its own.** With the `config` tool an agent could
  choose the open policy, add an approver or set the console's password, and a page it read
  could talk it into that. Now the tool writes the model settings and those of skills, whose
  names begin with `AGEZT_X_`. **This changes existing installs:** all other settings are for
  the owner, in the console and with `agt config set`.

- **The guard against planted instructions holds over a restart and another attempt.** Right
  after a page that says something like "ignore your instructions", AGEZT asks before the
  next action. A restart or an error at that moment forgot it, and the action passed. And an
  error that an MCP server or a website answers with counts as text from outside too. It also
  holds when the model says nothing, or is cut off, right after such a page.

- **"Only report" really only reports.** The console saved a standing order set to "Only
  report" without a mode, and the daemon takes that as "act". Such an order could use every
  tool. Now the mode is stored by name. An order without a mode is shown as what it is: one
  that acts. A new order starts with "Act, ask when unsure", which is what new orders did
  before under the wrong name. Open older orders that should only report and choose it again.

- **What you set to "ask" is asked.** In the open profile, with `agt edict mode prompt`, a
  built-in list of automatic approvals answered for you, while `agt edict test` said that
  you would be asked. Now only what you leave free passes, and an order on "ask first" asks
  before all but reading. `AGEZT_AUTO_APPROVE_CAPS=all`
  still says yes to everything. `agt edict level <name> ask` says so when asking is off.

- **A forged email no longer drives the agent.** With an inbox configured, any mail whose
  From line named an allowed address was taken as that person's. Now it needs a valid
  DKIM signature of the address's domain over who wrote, what about, when and to whom, it
  must be written to the bot, and it counts once. **This changes existing installs:** mail from a domain that
  does not sign is refused. The owner of the address is told, at most once a day; turn
  DKIM on at the provider, or set `AGEZT_EMAIL_INBOX_VERIFY=off` to have it as before.

- **Agent resolutions are recorded in the operation audit.** Pausing, retiring,
  delegating or forcing a routing chain through agent resolve now journals the
  operation and its outcome, including refused resolutions.

- **World mutations require successful operation audit before effects.** Add,
  edit, relate and forget now run through typed app operations; unavailable audit
  prevents graph changes. World log retains tenant journal isolation and the
  other graph commands remain primary-only, with five unaudited reads.

- **Memory mutations require successful operation audit before effects.** Add,
  revise, forget, promote, bulk forget, prune, tidy, clean, consolidate and profile
  rebuild now use the shared typed dispatcher. Unavailable audit prevents service
  effects; audit/clean/log keep tenant isolation and six read operations remain
  unaudited. Native schemas retain legacy dry-run, day/log and ID normalization.

- **Provider OAuth RPC changes require operation audit before effects.** Login
  start, token import and logout now use the shared typed dispatcher; unavailable
  preflight audit prevents OAuth state/listener/vault/reload effects. Status
  remains a read-only operation and preserves the account's reported model
  surface, including an empty catalog; tokens remain outside responses/audit.

- **Provider catalog/key changes now require audit before mutation.** Connect,
  reload, key add, activation and removal run through the shared typed dispatcher.
  Unavailable preflight audit prevents catalog/vault writes and reload; invalid
  known input types fail before effects. Key listing remains read-only and exposes
  only labels, active flags and last-four fingerprints; key values remain outside
  responses and operation audit.

- **Catalog refresh now requires operation audit before fetching or writing.**
  Sync and local discovery run through the shared typed operation dispatcher;
  unavailable preflight audit prevents fetch, persistence and provider reload.
  Catalog success/failure events share the operation's correlation. The list
  remains read-only, and invalid known argument types fail before effects.

- **Security: file snapshot rollback now obeys file policy and leaves audit records.**
  The console sends a checkpoint ID to a primary-only operation; the daemon reads
  its own catalog and restores through the shared invoker. Content restoration
  checks file.write; restoring absence checks file.delete. Denial or unavailable
  audit leaves the file and applied marker unchanged. Snapshot bytes stay out of
  journal payloads; successful restores mark the checkpoint inside the audited
  operation, and already-applied checkpoints remain no-ops.

- **Security: File Manager writes now obey configured file policy and leave audit records.**
  Folder creation and rename check file.write; deletion checks file.delete.
  The console calls primary-only control-plane operations through the kernel's
  shared invoker, recording correlated operation, policy and tool events. A
  denial or unavailable preflight audit prevents disk effects, including creation
  of a missing workspace root. Existing default permissions, path safety and
  HTTP result/error contracts remain; explicit policy denials return 403.

- **Security: agent tool panics and cancellations now leave terminal audit.**
  These failures previously ended the task with unmatched tool invocation records;
  a panic also skipped cleanup of its per-call timeout context. The loop now uses
  the shared safe invocation primitive and records the whole admitted batch before
  failing the task. Sequential panic still prevents later code/tools from running;
  those results are marked as not executed and excluded from execution latency in
  tool logs/stats. Terminal turns do not trigger result bookkeeping hooks or another
  model call, including when cancellation arrives during audit. Journal failures preserve the original panic/cancellation cause.

- **Security: Conductor code verification now obeys execution policy.** It
  previously ran worker-written code and could pass verification despite an
  explicit `code.exec` denial, agent tool restriction or trust ceiling. It now
  waits for configured approval and records policy decisions, invocations and
  results under the run. Refused code is marked as not run in both the result and live events, and fails verification.
  Workflow code nodes use the same invoker and audit, including canvas tests and
  retries. Sandbox errors and panics fail with a terminal record; an unavailable
  preflight journal prevents execution. Existing sandbox/network settings remain.

- **Security: Council web grounding now obeys tool policy.** Its optional search
  previously ran even when `web.search` was denied, the agent forbade the tool,
  or its trust ceiling prohibited it. Search now uses the common governed
  invoker, journals decisions/results under the Council run, and waits for live
  approval when configured. A refusal or failed search leaves the Council with
  today's date and its usual deliberation; failed results are not used as evidence.

- **Security: workflow tool executions now leave a policy and tool audit trail.**
  Tool, HTTP, pipeline and canvas-node calls use the shared direct-tool invoker;
  allowed calls record the decision, invocation and result, while denied calls
  record a failed result without executing. Policy now sees the resolved tool
  definition, so an explicitly denied parameter-dependent capability cannot run
  under a static allow mapping. Execution stops if its preflight audit cannot be
  written; tool errors and panics produce terminal records. Approval prompts carry
  the correct run and agent identity. Direct tool calls now resolve active forge
  and MCP tools through the same policy checks. Retry attempts get distinct audit
  IDs; tool logs/stats no longer mix inputs or latency across runs reusing an ID.
  Council grounding and workflow/Conductor code execution are covered by the
  subsequent fixes above; agent-loop/app invoker convergence remains open.

- **Security: many control-plane changes left no audit record.** About forty operations changed
  state without writing anything to the journal, including adding, removing or activating provider keys,
  ChatGPT sign-in import and logout, channel accounts, config-center entries and their access lists,
  routing, chains, persona, prompts, schedules, data-lake writes, and artifact and sandbox deletion. The
  control plane now journals every state-changing operation itself, whether it comes from `agt` or the
  web console: `op.invoked` (operation, caller, arguments with secrets redacted) and then `op.completed`
  or `op.failed`. Read-only operations are not journaled.
- **Security: running an agent directly ignored its tool restrictions.** `agt run --agent X`
  and the console's run-as-agent applied only part of X's profile: the model was still offered
  tools the profile's `tool_deny` forbids (or that its `tool_allow` omits), and the run had no
  trust ceiling. Its standing instructions, lifecycle, retry and noise policy and config
  overrides were dropped too. Standing orders, schedules, the workboard, wakes and delegation
  always applied the whole profile; a direct run now does as well, and `--dry-run` lists the
  tools the agent can actually use.
- **Security: config-center secrets were stored in plaintext.** Every value agents can read
  through the config center, secret-rated ones included, was written to
  `configcenter/entry_*.json` in plaintext. The files were 0644 in a 0755 directory,
  written non-atomically, next to a SHA-256 of the value; the audit log was 0644 too.
  Secret-rated values now live in the daemon's encrypted vault as `configcenter:<key>`,
  and their files keep neither the value nor its hash. Plaintext secrets left by older
  versions move into the vault on the next boot. Files are written atomically, 0600 in a
  0700 directory. Tenant kernels keep their secrets in their own 0600 files.
- **Security: agents' config reads were not in the audit chain.** The config center logged
  accesses only to its own files. Every access is now also journaled as `config.access`:
  key, agent, run, decision, policy and reason, but never the value (the journal cannot be
  purged).

- **Security: several child processes inherited the daemon's entire environment** —
  every provider API key, channel token and the vault passphrase — because Go's
  `os/exec` treats an unset `Cmd.Env` as "inherit". Affected: git under the `coding`
  tool (a hostile repository's hooks ran with the keys), the toolbox's
  install/detect/outdated commands (npm/pip install scripts), tunnel binaries and ACP
  version probes. Every child outside warden is now built by `kernel/platform/sandbox`,
  whose `Command` presets a non-inheriting environment:
  - agent-steered children (git, ACP agents, browser driver, MCP servers) get a launch
    allowlist plus explicit grants;
  - operator-triggered helper CLIs get everything except secret-shaped names, so
    toolchain settings (`GOPATH`, `CARGO_HOME`, `NVM_DIR`, …) keep working;
  - tunnels are granted their own token variables.

  The launch allowlist now also carries proxies (`HTTP(S)_PROXY`, `NO_PROXY`,
  `ALL_PROXY`), `SSH_AUTH_SOCK`, `USER`/`LOGNAME`/`SHELL`/`TERM`/`TZ`/`LANGUAGE` and the
  XDG directories; until now scrubbed children behind a corporate proxy could not reach
  the network. `tools/archcheck` keeps the exec allowlist empty.
- **Security: secrets passed into a warden container were visible in the process list.**
  The container backend passed child variables as `docker|podman run -e NAME=VALUE`,
  putting granted secrets in argv. Secret-shaped variables now go as `-e NAME`, with
  the value in the runtime CLI's own environment.

- **Security: `fetch` ignored the http tool's host allowlist.** `fetch` is governed as
  `http.get`, the same capability as the `http` tool's GET, but it never read
  `AGEZT_HTTP_ALLOWED_HOSTS` (or `AGEZT_HTTP_ALLOW_LOOPBACK/PRIVATE`). With `http` pinned
  to one host, an agent could still download from any host through `fetch`. Both tools
  now take one egress posture computed from the same settings, and the allowlist is
  re-checked on every redirect hop. **Behaviour change:** the http tool's `*.example.com`
  now matches exactly one subdomain level, as its documentation always said; it used to
  also match `a.b.example.com`, which the browser tool never did.
- **Security: operator-configured endpoints would dial the cloud metadata service.**
  Provider, image and rerank adapters, the 22 HTTP channels, outbound webhooks, peer nodes,
  STS/SSO and the ACP registry used bare `http.Client`s, so a configured or catalog-synced
  URL resolving to 169.254.169.254 (or any link-local address) was dialled. They now use
  `netout.OperatorClient`. It behaves like `http.DefaultTransport` (HTTP(S)_PROXY,
  connection pooling, HTTP/2, timeouts) on one shared transport, but its dialer refuses
  link-local / metadata and the unspecified address. Loopback and private networks stay
  reachable (local Ollama, LAN chat servers). Only AWS IMDS and the GCE metadata token
  source, whose job is to ask the metadata service, use the named `netout.MetadataClient`.
  `tools/archcheck` keeps the http-client allowlist empty, so a new bare client fails CI.

- **Security: the daemon's JSON stores were world-readable.** memory.json (distilled
  conversation content), worldmodel.json, roster.json, workboard.json, board.json and the
  other single-file stores were written 0644 in 0755 directories, while the journal
  recording the same material had already been hardened to 0600/0700. The shared store
  layer (now `kernel/platform/filestore`, formerly `kernel/jsonstore`) writes 0600 files in
  0700 directories and tightens existing installs in place, best-effort like the journal:
  a filesystem that refuses chmod degrades, never fails boot.

- **Security: out-of-process plugins received the daemon's entire environment** — every
  provider API key, the vault passphrase, channel tokens — because the plugin host was given
  `Config.Env = nil` ("inherit everything"); `docs/PLUGIN-SECURITY.md` claimed a minimal env
  was passed. Plugins now start with the scrubbed base (`kernel/envscrub`) plus exactly the
  variables `AGEZT_PLUGIN_ENV=prefix=VAR+VAR` grants them (malformed = refuse boot; checked
  by `agt doctor`). **Behaviour change:** a plugin that read a daemon variable implicitly
  needs a grant.
- **Security: eight wrong console passwords from anyone locked everyone out for five
  minutes.** The lockout counter was one daemon-wide number. It is now per client address,
  with a global backstop of 64 failures per window against guesses spread over many
  addresses.
- **Security: a per-tenant REST token read the primary kernel's data.** `/metrics` (daemon-wide
  spend and activity) now requires the admin token; `/api/v1/health` and `/api/v1/models`
  answer from the tenant's own engine.
- **Security: the branch protection required a status check that has never existed.**
- **Security: there are two rulesets on `main` and they disagree about what this workflow is
  called — `main protection` (22200577) requires the status check `ci.yml`, `main ruleset`
  (22206739) requires `CI`.** Neither context was ever produced, so neither ruleset's status
  check was enforcing anything. This is the correction to the entry above: adding a single job
  named `CI` satisfied one ruleset and left the other still waiting. GitHub's own merge error
  is what named both:

  ```
  Required status check "ci.yml" is expected.
  Required status check "CI" is expected.
  At least 1 approving review is required by reviewers with write access.
  ```

  The workflow now emits both contexts from one verdict: a `CI` job that needs all seventeen
  real jobs, and a `ci.yml` job that needs only `CI`. Two small jobs rather than editing a
  ruleset to match the workflow — a ruleset is a governance decision, and the two of them
  disagreeing is the bug, not the thing to paper over. The pair can fail for exactly one
  reason: something upstream did not pass.
  `main` is governed by ruleset `22206739`, which lists a required status check with the
  context `CI`. `ci.yml` sets `name: CI` at the top, but a *workflow* name is not a *check
  context* — Actions creates one check-run per **job**, and every job in this file is named
  after what it does (`test (linux)`, `frontend-test`, `deps-check (...)`). Measured on the
  branch head: zero check-runs named `CI`, and `gh pr checks --required` answers *"no
  required checks reported"* on a branch with twenty-two green checks. The status-check half
  of "main is protected" enforced nothing.

  This is the same shape as the runner-pool finding: a protection that looked configured
  and applied to nothing. A comment in `ci.yml` even reasons about what it would mean to
  "turn the required `CI` check red on every PR" — a premise the file did not satisfy.

  Fixed in the workflow rather than in the ruleset: `ci.yml` gains a single job named
  exactly `CI` that `needs` all seventeen, runs `if: always()` so it reports even when a
  dependency failed, and exits non-zero naming every job that did not pass. `skipped`
  counts as pass, since several jobs are legitimately conditional. **One aggregator, not
  twenty-two required contexts** — naming every job in the ruleset would rebuild the same
  hole, because renaming one job would silently unprotect it again with nothing failing.
- **Security: the HTTP router's fail-fast guard could not fire for the case it
  existed to catch.** `httpserver.RouteOpts` carries a required `Tier`, and
  `Handle` panics when the tier is not `Valid()` — a guard whose entire job is to
  stop a route being registered with no declared authority. It could not do that
  job, because `TierPublic` was the **zero value** of `Tier` and `Valid()`
  accepted it. A `RouteOpts{...}` literal that omitted `Tier:` therefore got
  `TierPublic` — the *most permissive* tier — passed validation, and registered
  with no authentication and no diagnostic of any kind. Not even the panic the
  author expected. The dangerous value was a valid one, so no check on validity
  could ever find it.

  **No route relied on this.** Measured across the tree: 24 named opts variables
  reach `Handle`; 13 are copies of a variable that declares its tier and inherit
  it, and the 11 that are literals all state `Tier:` explicitly. Zero rely on the
  zero value. So this was a latent hole with no live exploit — found by measuring
  the boundary, not by chasing an incident.

  `Tier` now has an explicit `TierUnset` at 0, so forgetting the field fails
  `Valid()` and the existing panic catches it. The shift is free: `Tier` is
  compared symbolically throughout and is never persisted, parsed or sent over
  the wire — verified by search before changing it. `kernel/auth/tier_test.go`
  pins the property, so the guard cannot silently stop guarding again.

- **Security: the frontend's dependency pins had drifted past their own
  purpose — one pinned a version that no longer exists, the other pinned one
  inside a vulnerable range.** `frontend/package.json` carried
  `overrides` for `dompurify` and `undici`, added in 2026-06 to move Web UI
  auth tokens out of fetch URLs. Neither pin could be honoured by the time it
  mattered.

  `undici` was pinned to **8.19.4**, a version that is not in the registry —
  `registry.npmjs.org/undici/8.19.4` returns *version not found*, and the newest
  published 8.x is **8.11.2**. It sorts above 8.11.2 by semver but was published
  earlier, which is what an unpublished-then-superseded version looks like.
  `npm ci` therefore failed outright with ETARGET, and since every frontend CI
  job installs before it builds, `frontend-test` and `frontend-dist-in-sync`
  could not start.

  `dompurify` was pinned to **3.4.14**, which `npm audit` places inside
  3.4.13–3.4.15 — vulnerable to an `IN_PLACE` `afterSanitize` hook leaving a
  detached subtree event handle, reached here through monaco-editor.

  Both are now pinned where they were meant to be. The highest patched 8.x floor
  across the undici advisories is **8.10.2** (CVE-2026-84890, CVE-2026-84933,
  CVE-2026-84961) and the current 8.x is **8.11.2**, above every one of them;
  dompurify's patched release is **3.4.16**. `npm ci` and `npm install` both
  succeed, and `npm audit` reports **0 vulnerabilities** where it previously
  reported two.

  Which advisory each pin was originally added for is not recorded anywhere in
  the repository. The replacements satisfy every advisory these packages
  currently carry, which is the strongest claim available without that record.

- **Security: the update service trusted the wrong thing.** `verifySignature` chose its trust anchor
  from `s.cfg.Source`. With the shipping default — `SourceGitHub`, no embedded signing key — it
  accepted *any* manifest, on the reasoning that GitHub's TLS pipeline was the anchor and the
  manifest's SHA256 was merely informational.

  The premise silently failed. Both `POST /api/v1/update/apply` and its control-plane twin build an
  `UpdateInfo` entirely from a request body, so the GitHub anchor was being asserted for a URL that
  never came from GitHub, and the downloaded binary was checked against a hash the same caller
  supplied. An admin-token holder could stage an arbitrary executable over `<baseDir>/bin/agezt`,
  persistent across restart and token rotation.

  Provenance now travels *with* the manifest — set only by `checkGitHub` and `checkEndpoint`, never
  by a caller. The zero value is the untrusted one, and that is the whole fix: `Source` has
  `SourceGitHub` at `iota` 0, so adding a `Source` field to `UpdateInfo` would have made every
  hand-built struct inherit the trusted origin by default and reproduced the bug somewhere new.

  **This closes self-update on stock builds** — `Apply` now refuses without a signing key. It was
  never open by a legitimate route: `checkGitHub` populates neither `SHA256` nor `Signature`, and
  `validateSHA256` rejects an empty hash, so `Check → Apply` could not complete either. The only
  functioning path was the unverified one. Wiring the signed path end to end is release engineering.

- **Security: boot cleared the console's strict-password flag one line after raising it.**
  `SetAllowedHosts` auto-raises strict mode (token AND password) for any non-loopback host, because
  the console is then reachable beyond localhost and a guessed password alone must not open data
  routes. Boot then called `SetPasswordStrict(env)` unconditionally, and the env default is false.

  An operator who set `AGEZT_WEB_PASSWORD` and bound beyond loopback believed they had two factors
  and had one; the password alone then opened `/api/run`, `/api/files/*` and `/api/config/set`. A
  wildcard bind was worse still: `webAllowedHosts` skips unspecified IPs, so `0.0.0.0` registered no
  allowed host and the auto-raise never even evaluated — while `hostAllowed` accepts any IP literal,
  leaving the console LAN-reachable. Both paths are fixed, and the env var remains an explicit
  override in *both* directions; it is simply only applied when actually set.

  Boot now reads the effective value back rather than re-deriving it from the environment, since
  re-deriving is what went wrong. That value also feeds the boot banner and the tunnel URL, which
  were therefore describing the wrong posture too.

- **Security: the SDK socket default could not reach the daemon, and failed open.** Both the
  TypeScript and Python SDKs default to `@agezt/agentgw.sock` and passed it straight to `connect`.
  Go maps a leading `@` to the Linux **abstract** namespace; neither Node nor CPython does — both
  copy the string into `sun_path`, making it a CWD-relative *file path*. So the SDKs could never
  reach the daemon on Linux, and an agent subprocess whose working directory an attacker can write
  to would hand `Authorization: Bearer <capability token>` to whatever was planted at that path.
  Both SDKs now translate to the platform's abstract form on Linux and leave the literal alone
  elsewhere, where Go binds the literal too.

- **Security: `npm ci` ran install scripts on the self-hosted runners.** Dependabot opens weekly npm
  bumps for `frontend/` and `sdk/typescript/`; those branches live in this repo, so they pass every
  fork guard and run the full pipeline on persistent, non-ephemeral runners. Six `npm ci`
  invocations lacked `--ignore-scripts`, so an install script from a freshly-bumped transitive
  package executed there before any human read the diff. The flag costs nothing here: the only
  package in either lockfile declaring an install script is `fsevents`, which is optional and
  darwin-only.

- **Security: auto-repair's cooldown and attempt cap never bound.** Both guards key on a fingerprint
  that is supposed to identify the repair *target*, but all six builders embedded the incident's live
  metrics — `failures=%d`, `count=%d`, a generation counter that increments on every forced re-route
  — plus the newest error string. Every one of those changes on recurrence, so the fingerprint
  differed each time, the cooldown never matched, and the attempt count was always zero. An agent
  could be auto-repaired with no delay and no limit. Fingerprints now carry only stable identity;
  the detail lives on in the journaled reason string.

- **Redaction extended to the Perplexity (`pplx-…`) and Fireworks (`fw_…`) key
  formats** — the two OpenAI-compatible vendors made first-class in this release
  whose keys the earlier rule set didn't catch. (Cerebras `csk-…` is already
  covered by the `sk-…` rule matching its substring.)

- **Plugin stderr is now redacted before it reaches the daemon log.** A
  third-party plugin's stderr is captured and written to the operator's log via
  the plugin logger — a direct path the bus redactor (journaled events only)
  never covered. A plugin that printed a secret (its own API key, etc.) leaked it
  in the clear. Each line now passes through pattern-based redaction first; the
  `[plugin:<name>]` prefix is preserved.

- **Secret redaction now covers the formats agezt's own integrations handle.**
  Added high-confidence patterns for Telegram bot tokens (`<id>:<35-char>`, the
  Telegram channel), Slack app-level tokens (`xapp-…`, complementing the existing
  `xox…`), and Groq (`gsk_…`) and xAI (`xai-…`) API keys — both first-class compat
  providers whose keys the broad `sk-…` rule did not match. Without these, such a
  secret appearing in a log line, tool output, or journal payload would have gone
  out in the clear. False-positive-guarded against ordinary text.

### Added

- **Agents use the browser that you have.** "Let agents use a browser" did nothing in an
  installed AGEZT: it looked for a driver in the source code, and needed Node and
  Playwright. Now it drives the Chrome, Edge, Chromium or Brave on the computer, without a
  window and with nothing to install. `agt doctor` and the console say when none is found;
  `AGEZT_BROWSER_PATH` names another one. A step that cannot be done says why and where the
  page is. The browser's traffic passes AGEZT's network guard, so that a page cannot lead it
  into your network. A sign-in in a browser session lasts until the session is closed.
  Playwright is used only when `AGEZT_BROWSER_ACTION_DRIVER` names its driver.

- **Pictures in the chat of the console.** Choose, paste or drop up to three with a message, and
  ask about them; a follow-up question sees them too. The browser makes them small before they
  are sent and does not keep them: after a reload the conversation says that there was one.

- **Sign in with ChatGPT the way OpenAI offers it.** "Continue with ChatGPT" now registers
  this install at OpenAI and uses the plan (Go, Plus, Pro or Business) at the documented
  address, instead of passing itself off as the Codex CLI. Signing out also ends the session at
  OpenAI. A connection made before goes on working; Models & keys and
  `agt provider chatgpt status` say that it is the old kind, and one new sign-in replaces it.
  Pictures sent through a channel reach the model on both, and when the plan's limit is
  reached the next model of the chain takes over at once. `agt quickstart` knows `chatgpt`.
  The answer shows while it is written, as with the other services.

- **Send your agent a file in Telegram.** A PDF, a table or any other file up to 20 MB is kept
  in the workspace under `inbox/`, and the agent is told where. Before, the answer was that
  files cannot be opened. A picture sent as a file is shown to the model like a photo.
- **An agent can send you a file it wrote.** The `send_media` tool takes the path of a
  workspace file, such as `report.pdf`, and sends it under its own name. Before, only content
  from the artifact store could be sent, so a table or report an agent had written could not
  reach your phone. A path outside the workspace is refused, and so is every path where the
  `file.read` rule or the agent's tool list keeps it from reading files.

- **Your own agents through both APIs.** `POST /api/v1/runs` takes `"agent"`, the SDKs for
  Python, TypeScript, Rust and Go take it too, and any OpenAI client finds each of your agents
  as the model `agent:<name>`. Its own model, memory, tools and limits apply. A name that does
  not exist, or an agent that is paused or retired, is refused before anything runs.

- **Approve from Matrix.** The bot makes a room of its own for each person named in
  `AGEZT_MATRIX_APPROVERS`, invites them, and takes `yes 1234` or `no 1234` there. It
  sends nothing while anybody else is in that room, or if it is encrypted. Messages to
  Matrix now also wait a few seconds and go out again when the homeserver limits the
  rate; before, they were lost.

- **The Rust SDK joins the generated catalog.** `tools/sdkgen` now renders the
  REST contract into `sdk/rust/src/generated.rs`: the path constants (plus
  `paths::ALL`) and one flat struct per wire row, each with `from_value` and
  `to_value`. The Rust SDK has no runtime dependency at all — standard library
  only, with its own HTTP client and its own JSON codec — so the generated
  Rust leans on the crate's own `json::Value` instead of serde. `client.rs`
  now calls the generated paths and rows and spells no path and no wire field
  of its own.

- **The server's own answers, recorded (`sdk/fixtures/`).** The SDKs parse what
  this daemon answers, but until now each SDK test wrote its own payload and
  called it a contract — so a change in the daemon's wire shape (a renamed
  field, a different envelope) could pass every SDK test and still break every
  SDK. `sdk/fixtures/` holds the bytes the daemon's **real handlers** answered,
  recorded by `kernel/restapi`'s golden test (a deterministic engine and a
  deterministic board driving the real routes) and compared byte-for-byte with
  the committed files. `manifest.json` names, for every SDK-contract endpoint,
  the id, the verb, the contract's path TEMPLATE, the concrete request, the
  status and the fixture's file. `AGEZT_UPDATE_GOLDEN=1 go test ./kernel/restapi/`
  regenerates them.

- **Architecture codemap + target architecture (`architecture/`).** `00-README.md` … `12-*.md`
  map every package and file of the current system (purpose, persistence, events, wiring,
  gotchas) with a findings register; `20-target-architecture.md` defines the clean layering
  (L0 foundation … L7 root, three pipelines: operation / run / tool) and
  `21-migration-roadmap.md` the module-by-module strangler plan (waves W0–W5, owner
  decisions recorded).
- **`tools/archcheck` — layer-architecture ratchet (W0.1).** `tools/archcheck/layers.json`
  places every package in a layer (and L3 packages in a module); four rules (upward,
  cross-module, adapter-bypass, plugin-reach) are evaluated over `go list`. The 200
  pre-existing violations (88 plugin-reach, 70 cross-module, 34 adapter-bypass, 8 upward —
  including the only kernel→plugins edges, `kernel/controlplane` and `kernel/selfrepair` →
  `plugins/tools/overseertool`) are recorded in `tools/archcheck/allowlist.txt`. The check
  fails on a new forbidden edge, on an allowlisted edge that no longer occurs (fixed debt
  must be deleted from the list), and on a package no rule places. Wired as `make
  arch-check` and a CI step.
- **archcheck forbidden-call rules (W0.2).** Starting a child process (`os/exec`), building
  an HTTP client (`http.Client{}`, `http.DefaultClient`, `http.Get/Post/...`) and raw file
  writes (`os.WriteFile`/`os.Create`) are only legitimate in the platform package that owns
  the guarantee (warden / netguard / jsonstore, declared in `layers.json`). The 85
  pre-existing sites (13 exec, 58 http-client, 14 raw-write) are counted per package in
  `tools/archcheck/calls-allowlist.txt`; counts may only go down. Both archcheck ratchets
  analyse the union of linux/windows/darwin `go list` output, so the verdict does not
  depend on the host the check runs on.

- **Added: a gate that fails when the console's documented surface stops matching
  the shipped one.** `README.md` claimed 64 views across 36 rows and
  `docs/CONSOLE-IA.md` claimed 67, for a `nav.tsx` that ships 39 views across
  28 — and the two documents disagreed with each other. `nav-docs.test.ts` now
  measures the surface from `NAV_GROUPS` and fails when a doc attaches a number
  to *views*, *rows*/destinations/sidebar entries, or *sections* that the nav
  does not ship. It asserts a non-empty surface first so it cannot pass
  vacuously — the failure mode `tools/sdkparity` had for seventeen days.

- **Added: `tools/docclaimscheck`, a gate for this audit's own record.** Four
  passes through this work found its numbers stale, each time because a document
  was written while the work was in progress and never re-measured. The tool
  compares the claims in the three `.project/` documents against the branch and
  exits non-zero on a mismatch. Two numbers are deliberately never quoted — the
  commit count and the `--shortstat` totals — because any number written into a
  document goes stale the moment the next commit lands, including the commit that
  would fix it.

  Extended to check the frontend's test-file count, measured from the tree rather
  than by running vitest: the file count is what a reviewer navigates by, and
  running the suite inside this gate would add half a minute to `make check` to
  learn nothing the filesystem does not already say. It agrees with vitest's own
  report (162). The probe is scoped to the current-state lines on purpose — the
  audit report also quotes two *earlier* counts, "159 files" in the
  where-it-started gate table and "161 files / 1449 tests" mid-report, and those
  describe a past state correctly. A looser probe would flag both as drift, which
  is how a gate teaches people to ignore it. Negative-tested: a deliberately wrong
  claim fails with the file and line, and the real claim passes.

  Applying it immediately found two more stale numbers in the audit's own record
  — a test count three commits out of date, and two live commit counts that the
  entry above this one explicitly forbids writing. The commit counts are removed
  rather than corrected, since correcting them only moves the expiry date.

  **And it was wired into CI, which it had never been.** `doc-claims` existed
  only as a `make check` target, and nothing runs that automatically — the same
  gap this audit found and closed for `structure-md -check`, still open for the
  tool this audit added afterwards. So the gate had never once run in CI, and
  the numbers it exists to protect had already drifted twice. It now runs in the
  `deps-check` job beside `structure-md`, because both answer the same question
  and both need history; that job's checkout gained `fetch-depth: 0` for it.

  Wiring it up exposed a defect that would have made it worthless in exactly
  that job. `gitField` returns `""` when a git command fails, and an
  unmeasurable fact is *skipped* rather than reported as a mismatch — right for
  a genuinely absent input, and a silent no-op for a ref that does not exist.
  Measured: with an unresolvable `-base`, eight of the ten facts were skipped
  and the tool still printed `OK` and exited 0. A shallow checkout has no
  `origin/main`, so that is one `fetch-depth` regression away from being a green
  CI gate that checks nothing. `resolveBase` now refuses to run, exits 2, and
  says which checkout setting is missing. Pinned by a test.

- **Added: `gofmt` to `make check`, and `tools/structure-md -check` to CI.**
  `structure-md` was the only project gate with no CI job at all, which is how
  three stale generated documents sat on `main`. The `fmt` target is the local
  mirror of CI's existing gofmt gate, scoped to the Go roots so a scratch
  directory cannot trip it.

- **`docs/COMPARISON.md`** — positions AGEZT against generic agent frameworks without unverifiable
  competitor claims: durable identity, governance as runtime enforcement, typed schedules,
  auditable wake causality, and plugin trust. Includes a related-documentation cross-reference
  table and a priority roadmap. Linked from the README top status block.

- **`docs/THREAT-MODEL.md`** — T1–T10 threats with repo-grounded controls and explicit limitations:
  prompt injection, tool misuse, process/code-exec isolation (with Windows/macOS caveats), secret
  exposure, control-plane/API tokens (including query-string and tunnel caveats), inbound channel
  abuse, plugin/marketplace compromise, tenant boundary, network egress/SSRF, and workspace escape.
  Includes a trust-boundary diagram and an operator deployment checklist.

- **`docs/OPERATIONS.md`** — day-2 operations guide: health/readiness probes, metrics, cost
  management, policy/governance triage, event audit/forensics, backup/restore with a drill
  runbook, vault management, halt/resume/shutdown, live monitoring, five incident triage runbooks,
  and a monitoring checklist.

- **`docs/PLUGIN-SECURITY.md`** — P1–P8 plugin trust model: BLAKE3-256 binary pinning, process
  isolation + crash recovery, tool allowlists, frame/callback/tool-count bounds, host/invoke
  governance, registry install verification, MCP bridge security, and environment/secret isolation.

- **`docs/API-STABILITY.md`** — public/private surface stability matrix, versioning policy for
  REST/OpenAI/control-plane/plugin/SDK surfaces, and SDK parity rules. Links to the generated
  parity report and a release checklist for API changes.

- **`docs/SDK-PARITY.md`** (generated by `tools/sdkparity`) — static `/api/v1` route coverage
  matrix across Go, Python, TypeScript, and Rust SDKs. CI checks staleness via
  `go run ./tools/sdkparity -check docs/SDK-PARITY.md`.

- **`docs/index.md`** — documentation index linking all positioning, security, operations, API,
  SDK, and demo docs. Linked from README.

- **Four runnable positioning demos** under `examples/autonomous/`:
  - `policy-denial-audit/` — governance is runtime-enforced and auditable.
  - `mailbox-delegation/` — durable identity, authority, wake causality, agent hierarchy.
  - `typed-schedule-system-task/` — typed schedules, not cron-wrapped prompts; prompt-smuggling
    resistance.
  - `plugin-governance/` — governed tools, plugin pin hashing, audit surfaces.

- **`agt agent authority <slug> [--json]`** — effective runtime policy proof: merges agent profile
  with live Edict policy snapshot into a single view (tool allow/deny, trust ceiling, capability
  levels with ceiling-cap annotations, hard-deny floor, approval mode, memory scope, config
  access). Client-side; no control-plane protocol change.

- **High-risk approval visibility in agent diagnostics.** The approval log (`/api/v1/approvals_log`
  and `agt approvals log`) now includes `actor` and `correlation_id` per row, so approvals are
  attributable to specific agents. `agt agent show <slug>` surfaces a per-agent approval summary
  (total, pending, granted, denied, timeout, last status). The Web UI Diagnostics tab renders a
  per-agent human-approval list alongside existing policy denials.

- **SDK parity CI check.** `tools/sdkparity` extracts `/api/v1` routes from the REST handler and
  checks route-string presence across all four SDK source trees. CI fails if the report is stale.

- **Dependency/docs alignment.** `README.md`, `DEPENDENCIES.md`, `Makefile`, `docs/ARCHITECTURE.md`,
  and `docs/ARCHITECTURAL-REPORT.md` updated to match current `go.mod`, `frontend/package.json`, and
  `frontend/.nvmrc`. `tools/depscheck/allowlist.txt` expanded to cover the full resolved module
  graph.

- **OAuth connect flow for Slack and Mastodon channels** — `frontend/src/views/Channels.tsx` adds
  OAuth client id/secret entry and start/poll flow; `plugins/builtinchannels/builtinchannels.go`
  switches Slack from `token` to `oauth` connect method and adds Mastodon OAuth setup steps.

- **`agt skill hygiene [--idle-days N] [--json]`** — surfaces idle/unused skills (epistemic
  hygiene) from the existing `CmdSkillHygiene` control-plane command: total, active, idle counts
  plus per-skill name, use count, and last-used timestamp. Operators can now see which skills are
  collecting dust before they mislead the agent.

- **`agt world audit [--json]`** — world-model health summary: entity/relation counts, untyped
  entities, decayed entities (30-day staleness), superseded entities, and a kind distribution
  table. Client-side aggregation over `CmdWorldList` so no new protocol command was needed.

- **SDK behavioral parity tests closed.** Python and TypeScript SDK tests now assert all four
  `health` fields (`status`, `version`, `default_model`, `model_count`) and the `getRun`
  `correlation_id` field, matching what Rust already asserted. All three SDKs now have identical
  behavioral coverage across 20 dimensions: health, models, runs (sync/stream/failure), get_run,
  auth, tenant header, and the full mailbox surface.

- **OpenAI-compatible `GET /v1/models/{id}` (retrieve model).** The OpenAI surface
  already listed models at `GET /v1/models`; it now also answers a single-model
  retrieve — what the official SDKs' `models.retrieve(id)` calls for capability
  probing. A routable id (the default model or a catalog id, the same set the list
  advertises) returns the model object; an unknown id returns a `404` with an
  OpenAI-shaped error, so a client distinguishes "unknown model" from "endpoint
  missing" (SPEC-15 §3 / SPEC-16 §1.1).

- **Import agentskills.io / ClawHub `SKILL.md` files.** `agt skill import` now
  accepts a `.md` file written to the open agentskills.io standard (YAML-ish
  frontmatter — name/description/triggers/tools_required — plus a Markdown body),
  parses it with a dependency-free frontmatter reader, and installs it as a fresh
  draft skill (content-addressed, journaled, never auto-active). The hundreds of
  existing community skills load into Agezt without rewriting — and gain
  versioning, shadow-testing, and reversibility on top (SPEC-13 §1.2). A Agezt
  `.skill.json` export bundle still imports as before (content-address verified).

- **`agt provider check --caps` advertises prompt caching.** The capability
  report (and its `--json` `prompt_cache` field) now shows whether a model
  supports prompt caching — derived from its catalog cache-read price, the same
  signal the cache-aware billing uses. Completes the SPEC-15 §1.2 advertised
  capability set (tool-use / reasoning / vision / JSON-mode / prompt-caching);
  free/local models report `no`.

- **Web UI: context inspector in run detail.** Each `llm.request` row in the
  run-detail arc now shows a compact context summary (`N ctx chars · system …,
  user …`) and expands (▸/▾) to a full per-source breakdown — answering "how big
  was the context and where did it come from" right in the Live Monitor
  (SPEC-07 / SPEC-10 §3.5). Renders the `context_by_role` field added this
  release; XSS-safe by construction (textContent only).

- **Context size is recorded on every LLM call.** The `llm.request` journal
  event now carries `context_chars` (the assembled context size) and
  `context_by_role` (a per-source breakdown: system / user / assistant / tool) —
  the SPEC-10 §3.5 context-observability foundation. An operator (or `agt why`)
  can now see how big each call's context was and where it came from — the #1
  driver of cost and "lost in the middle" quality loss. Image attachments are
  excluded (a separate modality).

- **Point-in-time restore: `agt restore --at <seq|timestamp> --to <dir>`.** The
  journal is a time machine — this replays the source home's journal up to a
  sequence or RFC3339 timestamp into a fresh `--to` home, "branching a recovered
  state" (SPEC-09 §5). Non-destructive: the source journal is opened read-only
  and untouched; the cutoff prefix is chain-verified before write and the
  resulting home is confirmed to boot. A cutoff past the head restores
  everything; a target that already has a journal is refused.

- **Anomaly auto-halts appear in the system changelog.** `agt changelog` (the
  tamper-evident system timeline, SPEC-08 §4.2) now surfaces a `system.anomaly`
  event as "anomaly auto-halt" with its reason, alongside the `halt` it triggers
  — so an operator sees *why* the daemon stopped itself, not just that it did.

- **Anomaly auto-halt: a runaway circuit breaker.** A new always-on safety
  guard (SPEC-06 §5) watches the global tool-call rate across every run, channel,
  and Pulse; if it exceeds a ceiling within a window — the signature of a runaway
  or looping agent — it auto-engages `halt` (cancelling in-flight runs, blocking
  new ones) and journals a `system.anomaly` event explaining why. This is a
  daemon-wide backstop above the per-run loop guard. On by default (>120 tool
  calls / 10s); tune with `AGEZT_ANOMALY_MAX_TOOLCALLS` (0 disables) and
  `AGEZT_ANOMALY_WINDOW`. The boot banner shows the active setting.

- **`agt why` now shows causation provenance.** Alongside the events sharing a
  correlation, `agt why <event>` renders a "caused by (provenance, root first)"
  section that walks the `causation_id` chain back to the root cause — the
  provenance graph SPEC-01 §7.1 describes. This crosses correlation boundaries
  the correlation list cannot: e.g. a Pulse initiative carries its own
  correlation but links to the originating tick (a different correlation) only
  via `causation_id`, so the tick is now reachable. The chain is also in the
  `--json` output (`causation_chain`). Read-only; the daemon omits trivial
  single-event chains.

- **Web UI: config inspector panel.** A new "Config" panel answers "what is this
  daemon actually running with?" — the resolved model, system-prompt-set flag,
  tool/plugin counts, ask-policy, base paths, and which `AGEZT_*` env vars are
  set. Privacy-safe by construction: env vars are shown by **presence only**
  (never their values), and the system prompt is a set/unset flag (never its
  text). Backed by the existing `config` control-plane command (also available as
  `agt config`); the web panel makes it visible without shelling in.

- **Web UI: full tool I/O in run detail.** The run-detail modal's event arc now
  lets you expand any `tool.invoked` / `tool.result` row (▸/▾) to reveal the full,
  untruncated tool input (pretty-printed JSON) and output (or error) — the
  actionable half of debugging a run, straight from the browser instead of dropping
  to `agt journal`. Non-tool rows are unchanged. (Assistant message *text* remains
  unshown — it is deliberately not journalled; only tool I/O is.)

- **Email channel (outbound).** Agezt can now deliver Pulse briefs and `agt send`
  messages to operator inboxes over SMTP (stdlib `net/smtp`, no new dependency).
  Enable with `AGEZT_EMAIL_SMTP_ADDR` + `AGEZT_EMAIL_FROM` (+
  `AGEZT_EMAIL_USERNAME`/`_PASSWORD` for SMTP AUTH and `AGEZT_EMAIL_RECIPIENTS` for
  the fail-closed recipient allowlist). Outbound-only — inbound email (IMAP/MX) is
  out of scope. The recipient allowlist means a misconfigured brief can't mail
  arbitrary addresses; credentials are never logged.

- **Generic webhook channel.** A vendor-neutral inbound/outbound HTTP channel
  (SPEC-04): any external system can drive an Agezt agent by POSTing a signed JSON
  message (`{channel_id, sender, text, id, ts_ms}`) and receives the agent's reply
  synchronously in the response — the generic counterpart to the Slack/Discord
  channels, no platform SDK. Enable with `AGEZT_WEBHOOK_SECRET` +
  `AGEZT_WEBHOOK_ADDR` (+ `AGEZT_WEBHOOK_CHANNELS` allowlist); set
  `AGEZT_WEBHOOK_OUTBOUND_URL` for async/proactive delivery (Pulse briefs,
  `agt send`). Security mirrors the other channels: HMAC-SHA256 signature
  (`X-Agezt-Signature`, same scheme as outbound webhooks — empty secret fails
  closed), a timestamp freshness window + id de-duplication for replay protection,
  a fail-closed allowlist of channel ids, and bounded request bodies. The agent's
  tool calls still pass through Edict.

- **`agt pulse --text` shows live content.** The human event tail can now append a
  one-line excerpt of each event's text — the streamed answer tokens and a
  reasoning model's chain of thought — so an operator can watch *what* the agent is
  producing live, not just event kinds. Off by default; the structured one-line
  format is unchanged without the flag. This rounds out reasoning visibility:
  reasoning now reaches editors (ACP), API clients (`reasoning_content`), and the
  operator's own `agt pulse`.

- **DeepSeek-R1 on Bedrock — with its reasoning.** `deepseek.r1-*` models (and
  regional profiles like `us.deepseek.r1-v1:0`) now work through Bedrock. The
  adapter renders DeepSeek's chat-template prompt and splits the model's chain of
  thought (the `<think>…</think>` block) from the answer, feeding the reasoning
  into the same pipeline as every other reasoning model — so it surfaces in
  `agt pulse`, the ACP thought-chunk relay, and the OpenAI-compatible API's
  `reasoning_content`. Token usage comes from the Bedrock response headers.

- **Amazon Nova models on Bedrock.** Agezt's Bedrock provider now speaks the Nova
  `messages-v1` body shape, so `amazon.nova-*` models (Micro / Lite / Pro /
  Premier) and their regional cross-inference profiles (`us.amazon.nova-*`, …)
  work alongside the existing Anthropic, Mistral, Cohere, Meta-Llama, and AI21
  Jamba families. Nova returns token counts inline, so the governor sees real
  spend. The legacy `amazon.titan-*` text models stay intentionally unwired (Nova
  is the current family). Chat-only — like the other non-Anthropic Bedrock
  adapters, tool use is not wired on this path.

- **Reasoning models' chain of thought is now captured.** For DeepSeek-R1 and
  other openai-compatible reasoning models that return `reasoning_content`, the
  reasoning streams live as ephemeral `llm.reasoning` events (visible in
  `agt pulse`) and its size is recorded on the `llm.response` event — previously
  it was discarded. The durable journal stays lean (the reasoning text isn't
  persisted); ordinary models are unaffected.

- **Claude extended thinking** is supported (opt-in via
  `AGEZT_ANTHROPIC_THINKING_BUDGET=<tokens>`). When enabled, the Anthropic
  provider requests extended thinking and captures Claude's chain of thought into
  the same reasoning pipeline (live `llm.reasoning` events). Off by default
  (thinking costs extra tokens).

- **Gemini thinking** is supported (opt-in via
  `AGEZT_GOOGLE_THINKING_BUDGET=<tokens>`; `-1` lets Gemini pick a dynamic
  budget). When enabled, the Google provider requests thought summaries
  (`includeThoughts`) and captures them into the same reasoning pipeline. Gemini
  reports thinking tokens separately from answer tokens but bills them as output,
  so they're folded into the run's output-token count for accurate cost. With
  this, all three major reasoning families — DeepSeek-R1, Claude, Gemini — flow
  through one pipeline. Off by default.

- **Gemini thinking on Vertex AI** is supported too (opt-in via
  `AGEZT_GOOGLE_VERTEX_THINKING_BUDGET=<tokens>`; `-1` for a dynamic budget), so
  the thinking capability now spans *both* Gemini surfaces — the Generative
  Language API and Vertex AI — with the same reasoning capture and output-token
  accounting. Separate env var because Vertex is a distinct billing/credential
  surface. Applies to native-Gemini models on Vertex; off by default.

- **Claude extended thinking on Vertex AI** is supported as well. The same
  `AGEZT_GOOGLE_VERTEX_THINKING_BUDGET` opt-in now drives extended thinking for
  `claude-*` models served through Vertex (`:rawPredict` / `:streamRawPredict`),
  with the budget clamped to Anthropic's 1024-token floor and `max_tokens` bumped
  above it — matching the direct Anthropic adapter. Claude's chain of thought is
  captured into the same reasoning pipeline. With this, *every* reasoning-capable
  provider Agezt speaks — direct Anthropic, direct Gemini, Vertex Gemini, Vertex
  Claude, and openai-compatible DeepSeek-R1 — surfaces its reasoning uniformly.
  Off by default.

- **Reasoning reaches the editor (ACP).** When Agezt runs as an ACP agent (`agt
  acp`, e.g. inside Zed), a reasoning model's chain of thought is now relayed as
  `agent_thought_chunk` session updates — distinct from the answer's
  `agent_message_chunk` — so the editor renders it in its dedicated "thinking" UI.
  Previously the reasoning was captured but dropped at the ACP boundary; only the
  answer streamed through. Non-reasoning runs are unchanged.

- **Reasoning reaches OpenAI-compatible API clients.** When you point a client at
  Agezt's OpenAI-compatible endpoint (`/v1/chat/completions`) and the model
  reasons, its chain of thought is now surfaced as `reasoning_content` — on
  `message.reasoning_content` for non-streaming responses and as
  `delta.reasoning_content` chunks when streaming — the DeepSeek-R1 convention
  many clients already render. Non-reasoning runs omit the field entirely (the
  response is byte-identical to before). With ACP above, the captured reasoning
  now reaches both of Agezt's external surfaces.

- **Reasoning on the Responses API too.** The newer `/v1/responses` surface now
  carries a reasoning model's chain of thought as a `reasoning` output item (with
  a `summary_text`), and streams it as `response.reasoning_summary_text.delta` /
  `.done` events — the Responses-API shape, distinct from the answer's
  `output_text`. Non-reasoning runs are unchanged. Reasoning now spans both
  OpenAI-compatible endpoints (Chat Completions + Responses).

- **OpenAI-compatible vendors work with just an API key — no `custom.json` URL.**
  Groq, xAI, Cerebras, Together, DeepInfra, Perplexity, Fireworks, and OpenRouter
  are vendors agezt already classifies (`catalog.FamilyFromNPM`), but their base
  URL had to be supplied by hand or the build was refused (to avoid silently
  routing to `api.openai.com`). compat now carries each one's stable
  OpenAI-compatible base URL, so configuring one of them needs only its key. An
  explicit catalog `api` still wins, and an *unrecognised* compat vendor is still
  refused with the `custom.json` hint.

- **`agt plugin new <name>`** — a plugin scaffolder (the ROADMAP's
  `create-agezt-plugin`). It generates a complete, buildable Go tool plugin on
  top of the SDK: a gofmt-clean `main.go` with one example tool (the output is
  run through `go/format`, so it is always valid, formatted Go), a `go.mod`
  requiring the agezt SDK with a local-dev `replace` hint, a README with build
  and `AGEZT_PLUGINS` wiring instructions, and a `.gitignore`. Refuses to write
  into a non-empty directory. Flags: `--dir`, `--module`. Turns the SDK from
  "copy the example by hand" into "one command to a working plugin" — verified
  end-to-end by building a scaffolded plugin against the real SDK and driving
  its protocol.

- **Go plugin SDK** (`plugins/sdk`) — the official authoring kit for tool
  plugins. `sdk.Serve(sdk.Tool{...})` implements the entire line-delimited JSON
  protocol on the author's behalf: initialize/invoke/shutdown dispatch, frame
  demux, goroutine-safe write serialisation, progress streaming (`Emit`),
  host callbacks (`CallHost`), and panic containment (one bad call returns a
  tool error instead of crashing the plugin). A plugin shrinks from the ~260
  lines of hand-rolled protocol in `testdata/echoplugin` to just its tool
  logic. The package is stdlib-only and imports no kernel package, preserving
  the rule that plugins never compile against the daemon (DECISIONS B0). A
  complete runnable example lives at `plugins/sdk/example/greet`; an
  integration test compiles it and drives it through the real kernel plugin
  host (initialize, invoke success/error, progress, host callback). First
  post-1.0 step toward the polyglot SDK story (ROADMAP §5).

- **The changelog gates now run in CI** (closing the second item of the note above).
  `changelog-lint` and `changelog-split --verify` existed as tools but appeared in zero
  workflow files, which is precisely how root `CHANGELOG.md` could lose its
  `## [Unreleased]` section and stay red unnoticed, and how a doubled-prefix release
  filename emitted by the sibling tool validated green. Added a `changelog` job to
  `.github/workflows/ci.yml` with the linter as a blocking step and the verifier as an
  advisory one.
  - `--verify` is advisory **on purpose, not by omission**: the committed tree is
    unadopted, so it reports four drifts today. Because the required status check is the
    workflow-level `CI` context — which aggregates *every* job, and which ruleset
    `22206739` enforces with `enforce_admins` and no bypass actors — making that step
    blocking would turn unrelated pull requests red rather than protect the changelog.
    Flipping `continue-on-error` to false is gated on a content migration that absorbs the
    hand-held lines into the generators or into root's version block; CI must never pass
    `--discard-working-set`, the flag that discards the canonical working set.
  - The job runs on `ubuntu-latest` rather than the house `[self-hosted, Linux, X64]`
    label, and the contradiction this entry first recorded is now settled with `gh api`
    evidence rather than argument. The header comment at the top of the same file claimed
    hosted minutes were blocked by Actions billing, and that claim was stale: across the
    twelve most recent runs (measured 2026-09-06) the workflow's one pre-existing hosted
    job, `race-depth (linux, cgo)`, concluded **success six times, failure five, cancelled
    once**, while all twenty self-hosted jobs were cancelled in every one of those runs —
    240 job-cancellations, with zero runners registered. Hosted Linux minutes therefore
    do execute, so the header was corrected to say that instead of moving this job onto a
    label that currently cannot run it; a gate that never gets a runner enforces nothing.
    Hosted macOS and Windows remain unproven, because the demonstrated job is Linux-only,
    so the test matrix legs stay parked. Measurement note, since it bit twice: filtering
    that job by the name `race-depth` matches nothing, because the API reports the display
    name with its ` (linux, cgo)` suffix — aggregate on the verbatim name.
  - A `needs` entry was deliberately *not* added: `needs` orders jobs inside a workflow and
    has no bearing on whether a failing job reddens the `CI` check, so aggregating this job
    into another one would have been churn.
  - Verified with a real YAML parser rather than grep: the file parses, the `on:` trigger
    survived (a bare `on` folding to boolean `true` is a YAML 1.1 parser quirk, not a
    workflow error), seventeen jobs are intact with no duplicate key, every step has
    `uses` or `run`, the referenced local composite action exists, and the only
    `continue-on-error` step in the file is this job's verifier. Both gate commands were
    re-measured as the job invokes them: linter exit 0, verifier exit 1 with four drifts,
    which is exactly the pair the job encodes.

- **Every nav view is now mounted against a real daemon.** `frontend/e2e/views.spec.ts` walks all
  eight sections, opens every view the nav offers, and asserts each renders a non-empty `<main>` and
  logs no console error, attributing errors to the view that produced them. Item labels are read from
  the DOM, so a view added to `src/nav.tsx` is covered the day it lands. 66 views, 0 blank, 0 errors.

  It exists for a regression that already happened: a design sweep left `ui/tab-nav.tsx` uncontrolled
  and Dashboard, Runs and Status Overview shipped a blank panel while every unit test passed. The
  components were correct in isolation; only mounting them in a browser against a live daemon showed
  it. The spec prints its own coverage count and guards a floor, because a breadth test that quietly
  stops covering things is worse than one that fails.

- **Console: pages that carry information at rest.** Mission Control's rolling rates were all zeros
  when idle — it now also shows active runs (click-through to Runs) and a recent-activity panel of
  notable events. Jarvis ended at the pillar row, leaving half a screen empty: the initiative feed is
  permanent and explains *why* it is empty in terms of the switch that governs it (off vs paused vs
  disarmed vs armed-quiet), and the distilled operator profile gets a full panel. Council gained a
  "Past convenings" strip — every deliberation is journaled but was unreachable once the live stream
  moved on, and re-opening one folds its events through the same reducer as the live path, so it
  renders identically; a single-seat council now says it is a monologue instead of quietly degrading.

- **Console: connect-a-channel wizard.** A new guided flow leads with the five channels operators
  wire first, searches the full ~34-channel tail, and drills into the existing Channels connect form
  (reused, not reimplemented) — completing the journey the Inbox empty state now starts with a
  "Connect a channel" button. The Channels page itself orders live/configured first, then the popular
  five, and offers a start-here hero when nothing is connected. Models sorts keyed providers first,
  so the one provider you can actually use is not buried among ~180 catalog entries.

### Changed

- **The health and stuck guardians cost nothing when nothing happened.** They asked a model twice
  a day each, also on an idle machine. Now the daemon looks first: a run that failed or has been at
  work for over ten minutes, a provider that failed over, a halt, a channel error and the like
  wake them; without any of it the model is not asked. A shutdown and a run you canceled do not
  count. **This changes existing installs**, by the same rules as the code review below. The stuck
  guardian of a first install also no longer hears of a memory that guardians do not have.
- **The nightly code review costs nothing when no code changed.** The code guardian asked a
  model every night, also when no agent had written a line. Now the daemon looks first: without a
  new, changed or removed tool or file of code since the last review, the model is not asked, and
  the run's answer says so. **This changes existing installs.** A review you start with
  `agt schedule run` always runs, and so does a guardian whose soul or task you rewrote.
- **A model uses the tool before the skill.** With browser tools at hand it read the long
  skill about installing a browser first. The list of skills now says that they are for work
  that no tool does, and a skill that a tool replaces stays out.

- **What few people use is marked experimental.** Telegram, WhatsApp, Slack, Discord, email and
  webhooks lead the Channels page; the other channels wait in a fold and say what they are, and
  so do the execution profiles for SSH, Kubernetes, Modal and Daytona. It is a label only:
  nothing was removed, and what you have set up works as before.
- **A smaller console.** The sidebar has 17 places instead of 31. What belongs together is now
  one place with tabs: Automations (workflows, schedules, standing orders, autonomy), History
  (timeline, live stream, analyst, reflect), Agents (agents, roster, overseer). Every page
  kept its name and its address, so bookmarks and the search (⌘K) work as before.

- **`/v1/models` and `/api/v1/models` list what you can use**: the models of the providers that
  are set up. Before, they listed every model of the catalog, more than ten thousand.

- **A run through an SDK may take 10 minutes** before the client gives up; it was 30 seconds,
  which most work with tools does not fit in. A timeout that you set counts as before.

- **An unknown address of an API answers in JSON**, as its other errors do.

- **`agt shutdown` waits until AGEZT has ended**, which takes up to a quarter of a minute when
  an agent is at work. `--no-wait` returns at once, as before.

- **`agt journal verify` answers in words**, and names parts of the history that were damaged
  and set aside. **Scripts:** use the exit code, or `--json` for the answer as it was.

- **The board and workflows in plain words.** `agt workboard` and `agt workflow` say what a
  thing is and what to do next. An agent that gets a task reads its title, what it is about
  and the points that its answer is checked against; before, nobody told it about those.

- **A workflow made from a template does not start by itself** until you turn it on:
  a template still has the addresses of its example. `--use` shows how to try it.

- **The console asks what a workflow starts with** when one of its steps reads that, and offers
  the example of the template. Before, "Save and run" always started it with nothing.

- **Agents in plain words.** `agt agent list` shows yours first, what each is for and
  whether it works. `agt agent add "Weekly Report"` makes the agent weekly-report, and every
  command takes the name as you wrote it. **Scripts need a change:** `agt agent remove`
  deletes only with `--yes`, and names `retire`, which can be undone.

- **The budget guardian wakes at 80 %** and tells you who spends the most. Before, it woke
  only when the money was gone and no agent could work, itself included.

- **The `http` tool also sends PUT, PATCH, DELETE and HEAD**, in workflows too. What
  changes something needs the same permission as POST. An address without `https://` works,
  and pages come back without `\u003c` escapes, which cost several times the tokens.

- **Sign in to a site yourself, instead of giving an agent your password.** When a site
  wants a sign-in, the agent asks you, and after your OK a browser window opens on the
  computer on which AGEZT runs. You sign in, with a code from your phone if the site wants
  one, and close the browser. The agent goes on in that session, signed in. AGEZT is not
  connected to the window while you type, and the browser does not save the password there.
  You are asked every time, also in an install that allows everything. It needs a screen:
  on a server without one, on a Mac for now, and with a Playwright driver, agents do not have it
  (`browser.sign_in`).

- **See where agents are signed in, and end it.** Connections, Integrations has a new page,
  Browser Sessions: each browser session that agents keep, the sites you signed in to there
  and when it was last used. **End** deletes it with its cookies. In the terminal:
  `agt browser` and `agt browser end <session> --yes`. A session that a browser has open is
  left whole and says so. Before, closing it at that moment could delete half of it.

- **Sign in for your agents before they need it.** Browser Sessions has a button, **Sign in
  to a site**: a window opens on the computer on which AGEZT runs, you sign in and close it.
  So a job at night does not have to wait for you. An agent that opens the site as a stranger
  is told that you signed in there, and in which session, also when it begins with a session
  name of its own. **Sign in again** renews a sign-in that the site has ended.
- **The browser reads a page when it is filled.** Many pages arrive empty and fetch what they
  show; agents read "Loading" and had to look again. Now the browser waits until nothing more
  comes, three seconds at most. It adds about a third of a second to a page that is
  complete at once. And `browser.open` says what its steps look like, so an agent does not
  have to guess (the Playwright driver reads as before).
- **Setup keeps what you chose.** When you had taken every kind of work off the stand-in
  models and AGEZT answered late, it ticked them all again and saved that.
- **Tenants have their own browser sessions.** With several tenants on one daemon, an agent
  of a tenant could use or end a browser session of the owner if it guessed its name, and so
  act as the owner at a site. Now each tenant's sessions are in its own folder, and sign-in
  windows are for the owner's agents only.
  Sessions that tenants had before stay in the owner's list; end those you do not know.
- **Tenants no longer reach your own browser.** `user-attached` and `remote-cdp`, which you
  can switch on to lend agents your browser, now work for your agents only. If a tenant relied
  on one of them, it has to use a session of its own.
- The audit journal keeps an address in the arguments of a command without its name and
  password, and without what follows the `?` or `#`. Those can hold a secret.

- **Every step costs much less, because rarely used tools are only listed.** The full
  description of over 30 tools went with every step, and most tasks need three of them. Now
  the model gets the common ones in full and a line for each of the others, and loads one
  when it needs it (`more_tools`). A plain question sends 4,100 tokens instead of 7,600. No
  tool is gone, and an agent with 20 tools or fewer sees them all in full.
  `AGEZT_TOOL_DISCOVERY_MAX` is now the number of tools above which this happens (20), and
  `0` shows everything in full. It replaces `tool_search`, which chose tools by the words of
  the task and missed the right one in a third of our questions.

- **Long work costs less.** Every step sends the whole conversation again, and what a provider
  has just read is much cheaper, as long as it is the same from the start on. When a
  conversation got too long, one old result was shortened in every step, and the rest was
  paid in full each time. Now room is made for many steps at once. With Claude (Anthropic,
  Bedrock, Vertex) only the tools and the instructions came from the cache. Now the
  conversation does too. The cost limit of a run (`--max-cost`) counts cached text at its
  lower price, like the daily limit does.

- **A long run no longer dies because the conversation is too long.** Older results of tools
  are now shortened when a conversation reaches half of what the model can read. It was
  possible before, but off. `AGEZT_CONTEXT_BUDGET=0` turns it off again.

- **A question costs a quarter less, and a provider can read the tools from its cache.** The
  definitions of the tools go with every request, and were nine tenths of it. They are
  shorter now, with every field and choice still there: a plain question went from 10,050 to
  7,540 tokens on a real model, and with the browser tools on from 14,720 to 10,120. Asked to
  do 45 different things, the model picked the same tool as before or one as fitting. They also went out in a new order with every run, so that no provider
  could read them from its prompt cache; now they are the same from run to run. With a
  ChatGPT plan the instructions come first in the conversation, where the newest models can
  read them from the cache too; how often they do is up to OpenAI.

- **The system prompt is half as long.** It no longer repeats the list of tools that goes
  with each request anyway.

- **`code_exec` programs find the workspace** in `AGEZT_WORKSPACE`, and `tool_forge` takes
  its schema and test input as JSON or as a string.

- **The command line speaks plainly.** `agezt` starts with the address of the console and
  what is wrong, in five lines in place of seventy; `agezt --verbose` prints the state of
  every setting. `agt run` shows what the agent does (`→ shell: go test ./...`) in place of
  event numbers, and prints the answer without a heading. `agt runs`, `agt memory`,
  `agt schedule`, `agt skill` and `agt journal` list when nothing follows them. A mistyped
  command is answered with the nearest one first. Errors say what to do, without the names
  of parts of the program. `agt approve` and `agt deny` answer in a sentence in place
  of JSON, and `agt approvals` shows all of what a yes allows and how long there is to answer. `agt status` lost its lines on AWS and
  on the limits of delegation; both are in `agt status --json`.
- **`agt run` says when it waits for you.** A run that needed an approval stood still
  without a word. Now it names what it wants to do and the command that answers, also when
  a helper of the run asks. The answer is printed once, and a refusal too.
- **The first setup finds local models.** `agt quickstart` offered `ollama-local` and then
  said it was not in the catalog; it now asks Ollama on this computer for its models, or
  says how to get one. A mistyped provider is asked again in place of the end of the setup.
- **A model that fails is asked four times, not twelve.** Two parts of the program repeated
  a refused request, each without knowing of the other, so a backup model waited up to
  twenty seconds longer. When there is no backup, there is one more round after a pause of
  ten seconds. `agt run` shows each new try and each change to a backup model.
- **Why a model did not answer, in plain words.** "the provider does not accept the key
  (status 401)" in place of a line of JSON, for every provider. An address that answers with
  a web page is named as such. The messages about the budget, the limit of calls in a minute
  and a missing model follow. Whether a refusal is worth a new try is decided by its status,
  no longer by numbers that happen to stand in its text.
- **An empty answer is asked for once more**, in `agt run`, the chat and the APIs. A model
  that ended its turn without a word left the person with nothing.
- **The chat shows when a backup model took over.** The note was there, but the news of it
  never reached the page, and it knew one of three kinds of chains.
- **`agezt` prints events only with `--verbose`.** `agt shutdown` says that work under way
  gets a moment to finish.
- **A fallback chain that does not exist** is refused, with the names of those that do. Its
  name used to go to the provider as if it were a model.
- **A lost connection is explained.** `agt run` says that the run goes on when AGEZT is back.
- **Commands that ruin a computer are refused in every spelling.** `rm -rf /` was refused,
  `rm -fr /`, `rm -rf ~`, `Remove-Item -Recurse C:\` and `format c:` were not. The rules read
  the command now, on Windows too: deleting a whole disk, a system folder or a home folder,
  formatting a disk, and turning the computer off. It is a net for accidents: a command
  that hides what it does still passes.
- **What agents may do has three answers: without asking, after asking, never.** "Ask the
  first time" and "Ask once for each target" stood in the console, but AGEZT asked every
  time. `agt edict` (also `agt policy`) lists by what happens, and `agt edict test` says in a
  sentence what a call would meet.
- **A key that a provider repeats in its refusal** is masked before it is shown.
- **`agt memory add --replace <which>`** puts a new memory in place of an old one, and `add`
  shows what is remembered about the same thing already.

- **Schedules and standing orders in plain words.** `agt schedule` and `agt standing` list
  yours first, with the next time and how the last one went. A word of the task or name is
  enough in place of the id: `agt schedule pause news`. New: `agt standing run`. An unknown
  option is refused and no longer becomes part of the task.

- **Telegram feels like a chat.** The bot shows "typing…" while it works. Bold text, lists,
  links and code look like that, in place of stars and backticks. When Telegram asks it to
  slow down it waits, and the rest of a long answer is not lost. A file or a video, which it
  cannot open yet, gets an answer and no silence.
- **Commands in a chat:** `/new` starts a new conversation, `/help` says what to write, and
  `/stop` ends the work at once where approvals are answered in the chat. On Slack and IRC,
  which keep the slash for themselves, they are `!new`, `!help` and `!stop`. In Telegram the
  bot's own menu shows them; it replaces a menu set with BotFather.
- **Bold text and links on Slack and WhatsApp** use the marks of those services.
- **`agt channel list` shows the channels that are set up**; `--all` adds the rest.
- **Repairs and places to work, in plain words.** The page of a repair says who is being
  repaired, how it stands and what you can do, with one list of what happened in place of
  three. The checks on Execution Profiles, and `agt exec-profile`, say what is missing and
  how to turn it on. Their ids and states are the same as before. The page of an agent,
  Directory, and the alerts and desktop notices about repairs say it the same way. On the
  page of an agent, "In general", "Agreed on" and "Latest" are gone from Diagnostics; in
  Directory "Authority" is now "Trust". The activity of an agent, "Who can wake it",
  and the titles of alerts, on a channel too, are sentences as well; the codes of the
  wake contract left the activity and stay in `autonomy_runbook`. In the console an alert
  uses the name of the agent, and an activity shows its event kind on hover.
- **Every page of the console is rewritten in plain words and a calmer order.** Lists
  that read as sentences take the place of most tables; an agent is always its face and
  its name; ids, raw data and rare settings are one fold away; a badge shows only when
  something is off. First-run setup asks one thing at a time, chat lists its
  conversations by day, a run shows the answer before the steps, and prices are written
  as prices ($0, $0.42).
- **A yes needs the whole request in front of you.** Home and the approvals bell show the
  input, what it will change and touch, the tool and who asks, and let you approve only
  what they can show in full. What cannot be undone or only made good afterwards, what
  carries a warning, and what has an effect class the console does not know opens on the
  Approvals page.

- **The console looks new, on every page.** Type, colour, corners and spacing are
  drawn again for both themes: a clear day and a night sky. The header with its
  twelve buttons is gone; everything it held is at the top and the foot of one
  sidebar with words in place of small icons. Every page starts at the same left edge,
  nothing is written smaller than 13 px or in capitals, and a zero is no longer
  painted as an alarm. Agents have faces: shape and colour say who, the eyes say
  whether it works or sleeps. The thin inspector bar at the bottom shows only in
  advanced mode.
- **The console opens on the day.** Home takes the place of Mission Control at the same
  address: the day in a sentence, a strip of its twenty-four hours with every agent's
  work at the hour it was done, what waits for your decision, what happened, what comes
  next, and a box to ask for the next thing. Spending, the daily limit and the
  system's numbers are in one fold at the end.
- **The sidebar has seven sections instead of eight**, named after what is in them: Home,
  Chat, Work, Agents, Knowledge, Connections, Settings. Approvals and alerts are one row,
  Needs you. Every address, bookmark and search word works as before.

- **The channel family has one request row per operation.** The **channel**
  family — the two account writes, the send, the three OAuth operations, the two
  gateway reads, the inbox and the two inventories — declared its request shape
  **twice**, across five files: a JSON Schema literal in the app layer and a
  request struct beside it, with every field read **raw** by five hand-written
  readers (`accountText`, `sendText`, `oauthText`, `gatewayText`,
  `InboxRequest.input()`) that unpacked the body to find out what it was — and
  the five read it five different ways: some refused a non-text, some tolerated
  it. Those rows now live in the contract, the app layer keeps no copy of them,
  and the contract's row table grows from **130** to **140** — all **eleven** of
  the channel family's operations now have a row, and **ten** rows serve them:
  the two gateway reads ask for **the same session in the same shape** (one
  answers whether the session is logged in, the other hands out the login QR),
  and every other operation asks for its own shape; the two inventories ask for
  **nothing at all**. The contract needed **no new word**: a **text** for the
  kind, the label, the name, the value, the channel, the recipient, the text,
  the client id, the client secret, the redirect uri, the instance url, the
  state, the url, the backend, the session and the key, and a **`Limit`** for the
  inbox's page (a limit knows whether it was sent at all, so *no page was asked
  for* and *a page of zero* stay different answers). The family's rules stayed in
  the family: the inbox's page is **twenty** rows unless a number was asked for
  (never fewer than one, never more than a thousand), the gateway's url is
  **required** and must be **http(s)** (its SSRF guard and its default session
  stay too), the accounts service keeps its own validation and the sender keeps
  its own refusal. The inbox's delayed cursor error is **gone** — it could only
  ever be an "args.cursor must be a string" for a body the door had already
  refused. The daemon's behaviour did not change — the door already refused the
  mistyped bodies with the same words and the same types, so the seven
  app-level type refusals became unreachable and the door's own wording is the
  one that is spoken now. The published document moved only in **form**: the
  channel routes render their request bodies, so it was regenerated, and the
  semantic comparison reports **0 changed paths** — the key order and the
  `"required": null` are all that differ.

- **The steering family has one request row per operation.** The **steering**
  family — the targeted cancel, the pause, the resume, the step, the directive
  injection and the intervention — declared its request shape **twice**: a JSON
  Schema literal in the app layer and a request struct beside it, in one file,
  with every field read **raw** by hand-written readers (`rawValue`,
  `optionalString`, `requiredString`) that had to unpack the body to find out
  what it was. Those rows now live in the contract, the app layer keeps no copy
  of them, and the contract's row table grows from **124** to **130** — all
  **six** of the steering family's operations now have a row, and **four** rows
  serve them: the pause, the resume and the step act on **the same run**, and
  the cancel, the steer and the intervention each carry their own shape. The
  contract needed **no new word**: a **text** for the correlation, the tenant,
  the directive, the mode, the primitive, the scope and the idempotency key,
  and a **`Limit`** for the lease (a limit knows whether it was sent at all, so
  *no lease was asked for* and *a lease of zero* stay different answers). The
  correlation is **not** trimmed — it names the run as it was given. The
  family's rules stayed in the family: a **blank correlation is required** and
  passes untrimmed, a **blank directive** is refused the same way, the mode is
  the family's own spelling (**"note"** is the soft BTW, anything else is a
  forceful steer), the **routing tenant** is only carried, and only a
  **positive** number of milliseconds is a lease. The daemon's behaviour did not
  change — the door already refused the mistyped and the null bodies with the
  same words, so the app-level type refusals became unreachable and the door's
  own wording is the one that is spoken now. The published document did **not**
  move: the steering routes render their query arguments and their answers, not
  their request bodies.

- **The journal family has one request row per operation.** The **journal**
  family — the head, the tail, the grep, the export, the changelog, the cache
  statistics, the statistics and the trace — declared its request shape
  **twice**, across four files: a JSON Schema literal in the app layer and a
  request struct beside it, with every field read **raw** by hand-written
  readers (`rawValue`, `optionalString`, `lenientInt64`, `cutoff`) that had to
  unpack the body to find out what it was. Those rows now live in the contract,
  the app layer keeps no copy of them, and the contract's row table grows from
  **116** to **124** — all **eight** of the journal family's operations now
  have a row, and **seven** rows serve them: the head and the statistics ask
  for **nothing at all**, and each of the six reads that do ask carries its own
  shape. The contract needed **no new word**: a **text** for the pattern, the
  kind, the subject, the actor, the correlation and the event's id, a
  **`Limit`** for the count and the window (a limit knows whether it was sent
  at all, so *no count was asked for* and *a count of zero* stay different
  answers), and an empty row for the two plain reads. The **cache statistics
  kept their own row** — the changelog's window row also carries a page, and a
  caller that sent one to the statistics would have been told it was the wrong
  shape, a question the statistics cannot answer. The family's rules stayed in
  the family: the tail reads **twenty** events unless a number was asked for
  (clamped to **1..10,000**), the grep keeps **a hundred** matches, the
  changelog **twenty** entries, the window is now minus the number the row
  carries, and a blank event id is still refused with the daemon's own words.
  The daemon's behaviour did not change — the door already refused the
  mistyped and the null bodies with the same words, so the app-level type
  refusals became unreachable and the door's own wording is the one that is
  spoken now. The published document did **not** move: the journal's request
  bodies are not rendered in it.

- **The tenant family has one request row per operation.** The **tenant**
  family — the operator's tenant registry: the create, the list, the release,
  the remove, the token and the activity summary — declared its request shape
  **twice**: a JSON Schema literal in the app layer and a request struct
  beside it, with the tenant's id read **raw** by a hand-written reader
  (`rawValue`, `requiredID`) that had to unpack the body to find out what it
  was. Those rows now live in the contract, the app layer keeps no copy of
  them, and the contract's row table grows from **110** to **116** — all
  **six** of the tenant family's operations now have a row, and **two** rows
  serve them: the four registry changes act on **the same tenant**, and the two
  reads ask for **nothing at all**. The contract needed **no new word**: a
  **text** for the tenant's id, and an empty row for the reads. The family's
  rules stayed in the family: a **blank id is required**, the id passes
  **untrimmed** (a tenant's name is the name it was given, and the registry is
  the one that validates it), and the **disabled check comes before the
  arguments** — a daemon with no tenant registry says so whatever the body
  asked for. The daemon's behaviour did not change — the door already refused
  a mistyped id with the same words, so the app-level "args.id must be a
  string" refusal became unreachable and the door's own wording is the one
  that is spoken now. The published document did **not** move: the tenant
  family's routes are not in the console's route table.

- **The memory family has one request row per operation.** The **memory** family —
  the records, their hygiene, the log and the distillation — declared its request
  shape in **two** places in the app layer: **seven** operations carried a
  hand-written schema literal and the other **nine** carried a request struct
  whose shape was derived from the app, with every field read loosely (`any`
  fields, `json.RawMessage` dry-run flags, `requestText`-style readers that
  never refused anything). Those rows now live in the contract, the app layer
  keeps no copy of them, and the contract's row table grows from **94** to
  **110** — all **sixteen** of the memory family's operations now have a row,
  and three rows are shared because the operations really are the same one: the
  get, the forget and the promote act on **the same record**, the tidy and the
  clean are **the same hygiene**, and the consolidate and the profile rebuild
  **ask for nothing at all**. The contract needed **one** new word — a **map of
  texts**, because a plain Go map derives "an object, or null" and that null
  would have loosened the door for a body the old literal refused — and the
  dry-run flag grew two readers, because a flag that was **not sent** means
  *only report* and the flag's own spelling ("false" and "0" are off, "False"
  is on) is the family's rule, not the contract's. The rest the contract
  already had: a **text**, a **`Limit`** for the page and the window, a
  **`TextArray`** for the records to forget, a **`NumberFlag`** for the age and
  a **`BoolFlag`** for the dry-run flag. The daemon's behaviour did not change —
  the door already refused the mistyped and the null bodies with the same words
  and the same types — and the published document moved in **shape** only: a
  semantic comparison of the whole document finds **zero** changed paths, and
  the generated client and the browser's generated types are unchanged.

- **The okr family has one request row per operation.** The **objective** family —
  the list, the show, the create, the key result, the link, the unlink and the
  archive — declared its request shape **twice**: a JSON Schema literal in the app
  layer and a request struct beside it, with every field read as **`any`** by
  hand-written readers (`requestText`, `requestNumber`, `requestLimit`,
  `requestCorrelation`) that never refused anything. Those rows now live in the
  contract, the app layer keeps no copy of them, and the contract's row table
  grows from **87** to **94** — all **seven** of the objective family's
  operations now have a row, and the link and the unlink share one, because they
  are the same mutation turned around. The contract needed **no new word** for
  them: a **text** for the status, the tenant, the objective, the title, the
  owner and the rest, a **boolean** for the archived flag, and a **`Limit`** for
  the page and the key result's target — a limit knows whether it was sent at
  all, so *no page was asked for* and *a page of zero* stay different answers.
  The family's rules stayed in the family: a page is **two hundred** rows unless
  a number was asked for, and two hundred again when that number is below one;
  the text is trimmed; the title and the objective's id are required; the
  correlation is the caller's own, or the one the context carries. The daemon's
  behaviour did not change — the door already refused the mistyped and the null
  bodies with the same words and the same types, so the app-level readings were
  unreachable anyway — and the published document did **not** move: the
  objective family's routes are not in the console's route table, and the
  derived schemas say exactly what the old literals said.

- **The runs family has one request row per operation.** The **runs** family —
  the governed run, its two reads, the plan surface the run answers with and
  the plan authoring — declared its request shape **twice**: a JSON Schema
  literal in the app layer and a request struct beside it, spread over
  **seven** files, with every field read **raw** by hand-written readers
  (`rawValue`, `optionalString`, `requiredString`, `lenientInt64`, `argString`,
  `argInt64`, `argBool`, `argStringList`, `argText`, `argTruthy`,
  `parseCapList`). Those rows now live in the contract, the app layer keeps no
  copy of them, and the contract's row table grows from **79** to **87** — all
  **eight** of the runs family's operations now have a row. The contract needed
  **one** new word for them: a **strict list of texts** — the auto-approve
  grant is a list of texts *or* the one comma-separated string a caller sends
  instead, and its members must be texts, so the open `TextList` was not
  enough — plus a reader for the trust flag's own spelling, because "on" is on
  and that is the family's rule, not the contract's. The rest the contract
  already had: a **text** for the intent and the rest, a **`Limit`** for the
  page, the cost cap and the window, a **`TextArray`** for the images and the
  tools, and a **`BoolFlag`** for the injection trust. The family's rules
  stayed in the family: a page is **twenty** rows, never fewer than one, never
  more than a thousand; a window is truncated toward zero; a tool list drops
  its blank members and a list that was sent is a list even when it is empty;
  the auto-approve grant splits on commas **and** spaces; the trust flag reads
  "on", "true", "yes" and "1". The daemon's behaviour did not change — the
  door already refused the mistyped and the null bodies with the same words and
  the same types, so the app-level type readings were unreachable anyway. The
  published document moved in **shape** only — the run's and the plan's bodies
  now carry the derived form, and a semantic comparison of the whole document
  finds **zero** changed paths; the generated client and the browser's
  generated types are byte-identical.

- **The edict family has one request row per operation.** The **edict** family
  — the policy reads, the policy writes, the overlay and the decision log —
  declared its request shape **twice**: a JSON Schema literal in the app layer
  and a request struct beside it, spread over **four** files, with every field
  read **raw** by hand-written readers (`rawValue`, `checkTenant`,
  `optionalString`, `requiredString`, `lenientInt64`, `scope`). Those rows now
  live in the contract, the app layer keeps no copy of them, and the contract's
  row table grows from **68** to **79** — all **eleven** of the edict's
  operations now have a row, the overlay's two sharing one because they are the
  same read. The contract needed **no new vocabulary** for them: a **boolean**
  for the denied flag, a **text** for the tenant, the tool, the capability, the
  rule, the name, the level and the mode, and a **`Limit`** for the page and
  the window — the convention the workboard already set, and a limit knows
  **whether it was sent at all**, so *no page was asked for* and *a page of
  zero* stay different answers. The family's rules stayed in the family: a page
  is **twenty** rows, never fewer than one, never more than a thousand; a
  window is truncated toward zero; a capability is required and is **not**
  trimmed; a blank rule never reaches the engine. The daemon's behaviour did
  not change — the door already refused the mistyped and the null bodies with
  the same words and the same types, so the app-level type readings were
  unreachable anyway. The published document did **not** move: the edict's
  routes are the daemon's own, and the derived schemas say exactly what the
  old literals said.

- **The roster family's write half has one request row per operation.** The
  roster's **write half** — the capability patch, the profile writes, the
  removal, the repair, the resolve, the enable, the retirement, the task update
  and the wake — declared its request shape **twice**: a JSON Schema literal in
  the app layer and a request struct beside it, and every field was read **raw**
  by hand-written readers that tolerated whatever arrived. Those rows now live in
  the contract, the app layer keeps no copy of them, and the contract's row
  table grows from **57** to **68** — every one of the roster's **nineteen**
  operations now has a row. The contract grew the missing vocabulary for them:
  a **text that knows whether it was sent** (a field that was not sent and a
  field that was sent empty are different answers — one says *leave it alone*,
  the other says *clear it*), a **strict list of texts** (a list, and nothing
  else — not the `TextList`, which also accepts the one comma-separated string
  a caller sends instead), an **integer that knows whether it was sent**, and an
  **object that knows whether it was sent**. The schema package learned
  **three** more structural markers for them — a method is enough, so it needs
  no import from the contracts — and the object's numbers are read as they were
  written, so a count that does not fit in a float still reads as itself. The
  family's rules stayed in the family: a patch touches only the fields that
  were sent, the task update reads **presence** rather than value, and the
  enabled flag keeps its lenient spelling. The daemon's behaviour did not
  change: the door already refused the mistyped bodies with the same words, so
  the app-level type readings were unreachable anyway. The published document
  moved in **shape** only — the roster's eight write-half endpoints now carry
  the derived form the read half already had, and a semantic comparison of the
  whole document finds **zero** changed paths; the generated client and the
  browser's generated types are byte-identical.

- **The roster family's read half has one request row per operation.** The
  roster — the board of agents — declared its request shape **twice**: a JSON
  Schema literal in the app layer and a request struct beside it, spread over
  **fifteen** files, with every field read raw by hand-written readers. The
  family's **read half** — the activity, the escalations, the repair status,
  the impact, the tombstone, the permissions, the listing and the graveyard —
  now reads **four** contract rows: the ones that name one agent, the ones that
  read one agent's page, the listing, and the graveyard's age. The app layer
  keeps no copy of them, and the contract's row table grows from **49** to
  **57**. The rows carry the **reading**, not just the shape: the page size
  knows **whether it was sent at all** (a fraction truncates to *no rows at
  all* here — the roster's own rule, which differs from the board's and the
  workboard's), the ref is required and is **not** trimmed, and the graveyard's
  age is a number **or the string a query string carries for one**, read
  leniently. The schema package learned **one** more structural marker for
  that union — a method is enough, so it needs no import from the contracts.
  The daemon's behaviour did not change: the door already refused the mistyped
  bodies with the same words, so the app-level type readings were unreachable
  anyway. The published document and the SDK catalogs did **not** move — the
  REST surface's own rows already said what the roster's rows now say. The
  roster's **write half** (eleven operations) is the next slice's work.

- **The workboard family has one request row per operation, and the counts and
  lists keep their rules.** The workboard's twenty-one operations declared their
  request shape **twice** — as a JSON Schema literal in the app layer and as a
  request struct beside it — so **fifteen** request structs and **fifteen**
  hand-written schemas served the family, and every field was `any`, read by
  hand-written readers that tolerated whatever arrived. Those rows now live in
  the contract (`kernel/contract/opapi/requests.go`), the app layer keeps no
  copy, and the twenty-one operations bind through **fifteen** contract rows —
  the lanes read what the listing reads, the heartbeat carries what the claim
  carries, and the five reasoned mutations (block, fail, unblock, complete,
  archive) are one reasoned mutation. The rows carry the **reading**, not just
  the shape: a count that knows **whether it was sent at all**, so "no count
  asked" and "a count of zero" stay different answers; and a `TextList`, which
  is a list of texts **or the ONE comma-separated string a caller sends
  instead**, whose members stay unconstrained because the family filters the
  ones it cannot use rather than refusing the body. The schema package learned
  one more structural marker for it — a method is enough, so it needs no import
  from the contracts — and it derives the same union the old literal said. The
  family's own rules stay in the family: the listing's default of 100, the
  lanes' 500, the sweep's cap of 1000, the watch's cap of 200, the stale
  claim's ten minutes, and the sweeper's own name. The published document and
  the SDK catalogs did **not** move — the family's rows already said what the
  rows now say.

- **The board family has one request row per operation, and the page size
  keeps its rules.** The board's seven operations declared their request shape
  **twice** — as a JSON Schema literal in the app layer and as a request struct
  beside it — and the board's **send** row was already a contract row
  (`boardapi.Draft`), which made the family look finished when it was not: six
  request structs and four hand-written schemas still lived in the application
  layer. Those six rows now live in the contract beside the send row, the app
  layer keeps no copy, and the seven operations bind through the contract's
  rows. The page size was the sharpest edge: the board reads it as a **number
  that may be a fraction**, and its rules were spread over three places — the
  literal said "number", the struct said `any`, and the reader knew that a
  fraction is not a page (so the store reads every message) but that a zero is
  no answer at all (so the family's default of 50 stands). The number now
  carries **whether it was sent at all**, so "no limit asked" and "a limit of
  zero" stay different answers, and the board's own rules — the default, the
  fraction, the cap of 500 — stay in the board, because they are the board's
  vocabulary. The published document and the SDK catalogs did **not** move:
  the board's rows already said what the board's rows say. Measured: request
  rows held by the contract **21 → 28**; board operations with a row **0 → 7**
  (of 7); hand-written input schemas in the board family **4 → 0**; hand-written
  request structs in the board family **6 → 0**. **Five** reverted mutations
  prove it. The daemon's behaviour did not change — the board's page sizes,
  defaults, cap and refusals are the same.

- **The workflow family has one request row per operation, and the shared
  schema is retired.** The family's thirteen operations shared **two**
  hand-written declarations — one fourteen-field JSON Schema literal and one
  fourteen-field struct — so **every** operation declared **every** field:
  `workflow_list` published a `secret`, a `node` and a `payload`, and the
  eleven operations that shared the schema declared **154** fields between them
  while the family's real vocabulary is **25**. Nothing said so, because the
  shape was one shape. The eleven missing rows now live in the contract
  (`kernel/contract/opapi/requests.go`), bound to their operations in one
  table, and the app layer binds each operation through its own row — the
  shared struct and the shared literal are **gone**. The rows also carry the
  **reading**, not just the shape: a `BoolFlag` says a boolean *or the string a
  query string carries for one* (the schema derives the same union the old
  literal had) and keeps both readings the family always had — the strict one
  that refuses a typo and the lenient one that reads an unknown spelling as
  off; an `Object` says "a JSON object" and **not** "an object or null"; a
  `Limit` knows whether it was sent at all, so "no limit asked" and "zero" stay
  different answers. The schema package learned three structural markers for
  this — a method is enough, so it needs no import from the contracts. The
  published document narrowed on purpose: each operation now publishes **its
  own** body, and the family's declared request fields went from **170** to
  **25**. The daemon's behaviour did not change — the door refuses the same
  mistyped bodies in the same words, before the graph is read. Measured:
  request rows held by the contract **10 → 21**; workflow operations with a row
  **2 → 13**; hand-written input schemas in the family **1 → 0**; the family's
  shared request struct **1 → 0**; request fields the family declares **170 →
  25**. **Five** reverted mutations prove it.

- **The console's ten operations take their request row from the contract, and
  the schema is derived from that row.** The ten operations the console calls
  had their request shape written **twice** — as a JSON Schema literal in the
  app layer and as the console's own request struct or hand-written argument
  map — and **nine of the ten** carried a hand-written literal. Two spellings of
  one row drift, and the guard could not see it happen: it compared the
  console's list with the registry's list, and both could move together. One
  had already drifted: `config_set`'s published schema was the settings
  **family's** schema (name, value, section, id, force) while the operation is
  only ever asked for name and value, and the browser's generated type for it
  was an alias of the **wrong** row. The request rows now live in the contract
  (`kernel/contract/opapi/requests.go`), bound to their operations in one
  table, and both sides read them: the app layer **derives** the declared input
  from the row instead of writing it, and the console **passes the row** to the
  daemon through `opapi.Args` instead of spelling a map by hand — its own body
  structs became aliases of the contract's rows. The guard now holds three
  rules instead of comparing two spellings: a call must pass the operation's
  own row through `opapi.Args`, the row must be the operation's own, and the
  registry's declared input must **be** the schema derived from the row — so a
  hand-written schema beside a row is a failure, not a second copy. Measured:
  hand-written argument maps in the console **10 → 0**; arguments spelled by
  hand **20 → 0**; request rows held by the contract **0 → 10**; operations
  whose input schema is written by hand in the app layer **9 → 0**. **Five**
  reverted mutations prove it. The daemon's behaviour did not change; the
  published document's `config_set` body is now the row it always meant.

- **The console's operation arguments are checked against the registry's
  declared request rows: the catalogue says what it forwards, the console says
  what it keeps, and a guard holds both to the registry.** The console sent
  **388** arguments across the **203** routes of the operation catalogue, plus
  **10** argument maps its own handlers spelled out by hand — **407** arguments
  in all — and **nothing** compared them with the operation registry that says
  what each operation accepts. One had already drifted: the chat route
  forwarded **`history`**, a field the `run` operation's request row does not
  declare, because the console folds the prior turns into the intent and keeps
  them. The catalogue said "forwards … history", the published OpenAPI document
  repeated it, and the daemon only tolerated it because its schema allows
  unknown input — the argument was a promise nobody made. The route row now
  says **two** things: `Args` (the operation's arguments) and `Consumed` (the
  console's own inputs), and the chat route's `history` is `Consumed`. The
  console reads the browser's body in **two halves** — the forwarded arguments
  and the consumed ones never share a map, so a consumed argument cannot reach
  the daemon by accident. A new guard
  (`kernel/webui/operation_args_test.go`) holds the console to the registry: an
  argument must be **declared** by the operation's request row, a **required**
  field must be **sent**, and a consumed argument must not be the operation's
  field — one row, two homes. Measured: arguments checked against the registry
  **0 → 407**; forwarded arguments the request row does not name **1 → 0**;
  required fields the console never sends **0 → 0**. **Five** reverted mutations
  prove it. The daemon's behaviour did not change; the published document now
  tells the truth about the chat route.

- **The console's error envelope has one home: one row, one helper, and the
  browser reads it from the catalogue.** Every refusal the console writes
  carried the same envelope — and the console spelled it **by hand,
  thirty-seven times**, across seven files (`map[string]any{"error": …}`). The
  envelope was a **shape**, not a row: no declaration, no name, no home, and
  nothing to say that the thirty-seven spellings were the same shape — so
  nothing could say that one of them had drifted. The envelope is now a row in
  the console's own contract (`kernel/contract/consoleapi`), the console
  writes it through **one helper**, the catalogue renders it
  (`ConsoleErrorResponse`), and the browser's **four** reads of it — the
  transport's error message, the chat's and the marketplace's stream failures
  and the voice uploader's refusal — name the catalogue's row instead of
  guessing. The console's guard now watches the envelope too, with a floor of
  **one** member (a floor of two would never have seen a one-member row), and
  the envelope's bytes are pinned. Measured: the console's hand-written
  envelopes **37 → 0** (one helper); error envelopes in the browser's
  catalogue **0 → 1**; contract-owned rows the console's guard watches
  **15 → 16**; browser reads bound to the catalogue's row **0 → 4**. **Five**
  reverted mutations prove it. The served bytes did not move.

- **The console's file-tree answer has one home: the row is declared, the route
  names it, and the browser binds to it.** The file manager was the **last**
  console-native answer without a row — the console answered
  `/api/files/tree` itself, so the row was spelled by hand on **both** sides of
  the wire: a `fileNode`/`fileTreeResponse` struct pair in the console and a
  `FileNode`/`FileTreeResponse` interface pair in the browser, with nothing to
  say they were the same row — and two drifts already in them (the browser
  promised a `children` member the daemon never sends, and narrowed `type` to
  `"dir" | "file"`, a promise the daemon's row never made). The row now lives
  in the console's own contract (`kernel/contract/consoleapi`), the console
  serves it by **alias** (so a copy cannot grow next to it), the native route
  **names** it — **nine** routes name their row now, and the console's ratchet
  drives every one — the catalogue renders it, and the browser binds to the
  catalogue's row and says which one member (`children`, the browser's own
  on-demand structure) is its own. The browser's view is **pinned** to the
  catalogue's row, so a hand-written copy cannot come back without the
  compiler saying so, and the answer's bytes are pinned on the console's side.
  Measured: browser declarations that spell the row **2 → 0**; the console's
  own spellings **2 → 0** (and **2** aliases); native routes that name their
  row **8 → 9**; file-tree rows in the browser's catalogue **0 → 2**. **Five**
  reverted mutations prove it. The served bytes did not move.

- **The browser's console-native views come from the catalogue: the auth gate,
  the voice card and the event feed's token name no field of their own.** The
  console's own answers were already declared in the contract and already
  carried by the browser's catalogue, but the **browser** still spelled them by
  hand in four places — the auth gate's `AuthMeta`, the voice card's and the
  voice readiness's `ServerVoiceStatus`, and the event feed's inline
  `as { token?: string }` cast: **seven** member names for rows the console
  already publishes. One of them was **fiction**: the voice card rendered a
  `provider` name, and the console's voice row carries **no provider at all**
  (it deliberately exposes no endpoint, model or credential) — and two of the
  card's own tests asserted the fiction. The views now bind to the catalogue
  (the event feed binds the **path** to its row), the provider render is gone,
  and the browser's ratchet grew a second arm: a type that names a row's
  **whole** vocabulary is that row, whatever its size — which is how a
  one-member row like the SSE token is caught too. A new catalogue test holds
  the console-native paths to their rows. Measured: browser copies of a
  console-native row **4 → 0**, members spelled by hand **7 → 0**, browser
  fields the console never sends **1 → 0**. **Five** reverted mutations prove
  it.

- **The browser's catalogue carries the console's rows: the browser's rollback
  view is pinned, and it works again.** The console's own answers are Go
  **structs** in the contracts, and the browser's catalogue is rendered from
  **schemas** — `tools/openapi` now has the step between the two, and every
  native route that names the row it answers with is rendered into the
  catalogue and bound to its path in a **native response map**. The rules are
  the contract's own: a member without `omitempty` is required, one with it may
  be absent, and a **pointer** says *may be null*. The browser's rollback view
  was a hand-written copy of the daemon's row, and it had drifted: **six of its
  nine members were fields the daemon never sends** — including `reversible`,
  which decided whether the operator could act at all
  (`disabled={!cp.reversible}` meant the **Restore button was permanently
  disabled**, the timestamps rendered as "—" and the daemon's working rollback
  apply endpoint could not be reached from the browser). The view is now the
  catalogue's row, it reads the daemon's real fields (`created_ms`,
  `subject_name`, the snapshot's path, `before_status`), and the **Restore
  button** follows the **daemon's** rule: a checkpoint that carries `applied_ms`
  has already been restored and the daemon refuses it, so the button is
  disabled for exactly those. A **second** copy of the same row — in
  `components/RunDetail.tsx`, this one spelled correctly — became an alias of
  the catalogue's row too, and its pin (which bound it to the *artifact* row
  because the rollback row was not in the catalogue) was deleted. The
  browser's own ratchet caught that second copy the moment the row entered the
  catalogue, and the compiler now refuses a view that names a field the daemon
  does not send. Measured: console rows in the browser's catalogue **0 → 8**;
  native paths bound to a row **0 → 8**; browser views that copy the daemon's
  rollback row by hand **2 → 0**; browser members the daemon does not send
  **6 → 0**. **Five** reverted mutations prove it. The published OpenAPI
  document did not move — it describes the operation-bound surface, and the
  console's own endpoints are not operation bindings.

- **The native route names the row it answers with: the console's answer side
  is declared.** The console's own endpoints — the **native** routes, the ones
  that are not operation bindings — declared their **request** side (the body
  schema) and said nothing about their **answer** side, so the browser had to
  guess the shape of the answer. The guess went wrong: the browser's rollback
  view reads the daemon's row through its **own** hand-written interface, and
  six of its nine members are fields **the daemon never sends** — including
  `reversible`, which decides whether the operator can act at all (the Restore
  button is `disabled={!cp.reversible}`, so it was **permanently disabled**:
  the timestamps rendered as "—" and the daemon's rollback apply endpoint, which
  works, could not be reached from the browser). `opapi.NativeRoute` now
  carries an `Answer` — the **row** the endpoint answers with (the zero value
  of the contract's row, so the field names live in one place), nil when the
  endpoint answers with no row at all. **Eight** routes name their row (the
  auth meta, the login, the logout, the SSE token, the voice status, the
  rollback list, the rollback apply and the workflow hook); the other thirteen
  answer with the **daemon's** rows, with bytes or with HTML, and those are
  named where they belong. The workflow hook's **two** answers became **one**
  row — a route can name one row, and the row is the thing that says what the
  endpoint answers — the way `restapiapi.RunResult` serves six answers with one
  struct; the served bytes did not move. A new ratchet drives every named
  route and checks the answer against the row in **both** directions: a member
  the console sends that the row does not carry fails, and a member the row
  always carries that the console never sends fails too; a route that names a
  row but is not checked fails, and a route that is checked but names none
  fails. **Five** reverted mutations prove it. The SDK catalogs and the
  generated OpenAPI catalog are byte-identical.

- **The console's own answers have one home: the console spells no answer by
  hand.** W5.26 gave the console's **rollback answers** one home — the console's
  **other** answers were still written by hand, one `map[string]any` per answer:
  the auth meta, the login, the logout, the SSE token, the voice status, the
  workflow hook's two answers and the stream's frames. **14** hand-written views
  of a contract-owned row and **34** field-name spellings, in an
  *implementation* package, for rows **nobody had declared** — and the browser
  reads all of it (`Login.tsx` reads `password_required` and `authed` by hand).
  The stream frames were the worst of them: **one** frame shape spelled
  **three** times, once per proxy (the run stream, the toolbox install stream,
  the marketplace stream), and the run stream's frame carried a **fourth**
  field the others did not. The rows now live in a new pure contract
  (`kernel/contract/consoleapi`) — the console's own contract, for the same
  reason the REST surface's rows live in `restapiapi`: a surface's own rows
  have no other home. `AuthMeta`, `Login`, `Logout`, `SSEToken`, `VoiceStatus`
  (+ `VoiceHalf`), `WorkflowReply`, `WorkflowAccepted` and the stream's frames
  (`StreamOpen`, `StreamEvent`, `RunStreamEvent`, `StreamError`,
  `StreamResult`) are declared in the order the wire speaks them, so the served
  bytes did not move — and **five tests now pin** them, because a struct's
  member order **is** the member order of the JSON. Two rows say *absent* with
  a **pointer** (the login's `password_required`, the workflow's
  `correlation_id` and `workflow`), so the console forwards the daemon's own
  absence instead of inventing an empty string. The console's guard now
  watches **16** contract-owned rows, and the **pinned bytes** are a guard of
  their own: a row that reorders its members moves the wire, and nothing else
  would have noticed. Measured: hand-written views of a contract-owned row in
  the console **14 → 1** (that one is the declared exception — the skill
  restore's operation **arguments**); hand-spelled names **34 → 2**; map
  literals with two or more keys **23 → 9**, and all nine are operation
  arguments. **Five** reverted mutations prove it — three answers going back to
  hand-written maps, a field the contract drops, and a row that changes its
  member order. The SDK catalogs and the generated OpenAPI catalog are
  byte-identical.

- **The console's rollback answers have one home: the console spells no
  rollback row by hand.** W5.22 gave the board's **message row** one home and
  W5.25 the REST surface's **own** rows — the console's **rollback answers**
  were still written by hand, one `map[string]any` per answer: **3**
  hand-written views and **8** field-name spellings (**6** distinct names),
  in an *implementation* package, for a row the **platform** owned. The
  checkpoint — with its eleven fields — lived in the platform's store, and the
  store is the wrong place for it: the **console** serves that row on the
  wire, the store merely writes it, and a row two packages name must be
  declared once. The rows now live in a new pure contract
  (`kernel/contract/rollbackapi`): `Checkpoint`, `List` and `Applied`,
  declared in the order the wire speaks them, so the served bytes did not
  move — and three tests now **pin** them. The platform's own type is an
  **alias** (`type Checkpoint = rollbackapi.Checkpoint`), so the store writes
  the contract's row by construction and a copy cannot grow there; the guard
  against a copy is written as a **function type**, because an assignment
  would accept one. The console's own guard now watches the surface: a map
  literal that spells a contract-owned row's field names fails, and a
  **declared exception** that no longer matches fails too — there is exactly
  one (the skill restore's operation **arguments**, which are forwarded to the
  daemon and are not an answer). Measured: hand-written views of a contract
  row in the console **3 → 0** (that one is the declared exception);
  hand-spelled names **8 → 0**; contract-owned rows the console's guard
  watches **0 → 3**. **Five** reverted mutations prove it. The SDK catalogs
  and the generated OpenAPI catalog are byte-identical.

- **The REST surface's own rows have one home: the surface spells no row by
  hand.** W5.22 gave the board's **message row** one home, W5.23 the envelopes
  around it, W5.24 the artifact and update answers — the REST surface's **own**
  rows were still written by hand, one `map[string]any` per answer: **11**
  hand-written views and **28** field-name spellings (**15** distinct names) for
  rows the contract already declared (`health`, `models`, `probe_status`,
  `api_error`, `run_result`, `run_arc`). The run family was the worst of them:
  **one** row spelled **six** times, and the run result's *failed* answer spelled
  the row's names with `error` where the row says `answer`. The rows a **domain**
  contract owns live in that domain's contract (the board's in `boardapi`, the
  artifact index's in `remoteapi`, the update surface's in `updateapi`); the
  surface's own rows have no other home, so they live in the surface's own
  contract (`kernel/contract/restapiapi/served.go`), beside the vocabulary the
  SDKs speak, and the ratchet holds the two lists together. The run row is now
  **one** struct serving **six** answers: its optional fields are **pointers**,
  which is how a row says *absent* — the successful answer carries an answer
  even when the model returned an empty string, the failed answer carries an
  error and no answer, and the stream's frames carry only their part. The
  ratchet grew a rule to match (a field the contract calls a string may be
  carried as a string or as a pointer to one), and the run arc's events are
  carried as the bytes the daemon already marshalled (the contract may not name
  the platform's event type). Measured: hand-written views of a contract row in
  the REST surface **11 → 1**, and that one is the declared exception (the
  watch stream's fallback frame for a message evicted from the store);
  hand-spelled names **28 → 0**; rows the stable-subset ratchet covers
  **9 → 15**; rows the surface guard watches **12 → 18**. **Five** reverted
  mutations prove it. The served bytes, the SDK catalogs and the generated
  OpenAPI catalog are byte-identical.

- **The artifact and update answers have one home, and the surface guard covers
  the whole surface.** W5.22 gave the board's **message row** one home and
  W5.23 gave the **envelopes around it** one home; two more surfaces were still
  writing their answers by hand — one `map[string]any` per answer, spelling
  the row's field names a second time, in an *implementation* package, while the
  contract declared the same shapes for the SDKs. **6** hand-written views and
  **15** field names, and the update surface spelled the **same four release
  fields** (version, sha256, url, notes) inside a nested map of its own. The
  domain contracts were already there, holding the rows: `remoteapi` owns the
  artifact row and `updateapi` owns the release and the check outcome — the
  surface simply did not use them for its answers. They do now:
  `remoteapi.ArtifactList`, `updateapi.Release`, `updateapi.Check` and
  `updateapi.Applied`, declared in the order the wire speaks them, so the
  served bytes did not move. The contract's `artifacts` row is checked against
  the row the daemon serves, and the contract's `update_apply` row (the
  release the client sends) against the release the daemon reports back — by
  name **and** by type; one rule was added for it, that a free-form array
  (`any[]`) is served by **any** slice, which is what lets the artifacts row's
  `entries` be `[]remoteapi.Artifact`. And the surface's own guard now covers
  the **whole surface** (**11** files, **12** contract-owned rows) instead of
  the mailbox's three — a map literal that spells a contract-owned row's field
  names fails, and a declared exception that no longer matches fails too.
  Measured: hand-written views of a contract-owned row **6 → 0**; the guard's
  reach **3 files → 11**. **Five** reverted mutations prove it. The SDK
  catalogs and the generated OpenAPI catalog are byte-identical.

- **The mailbox's envelope rows have one home: the surface serves the contract's
  rows.** W5.22 gave the board's **message row** one home — the contract owns
  `Mail` (the wire row) and `Draft` (the request row) — but the **answers
  around the messages** were left behind: the mailbox surface wrote its six
  envelopes by hand, one `map[string]any` per endpoint, and decoded its ack
  body from a hand-written struct. **15** field names, spelled in **7** places,
  in an *implementation* package, while the contract declared the same six
  envelopes and the same ack body for the SDKs — so each envelope had two
  answers and nothing said they were the same list: the surface renames
  `waiting` to `pending`, the SDKs keep reading `waiting`, and nothing fails.
  The rows now live next to the message row they carry
  (`kernel/contract/boardapi`): `MailboxList`, `MailboxSent`, `MailboxReplies`,
  `MailboxInbox`, `MailboxTopics`, `MailAcked` and the `Ack` body, and the
  surface serves them — **7 hand-written views → 0**, **15 hand-spelled names →
  0**. The contract's envelope rows are now **checked** against the rows the
  daemon sends: every field the contract names must be on the served row, under
  the same name **and** a type the contract allows (the wire row may carry more
  — that is the rule, not a drift — and the send's answer does, with the
  `correlation_id` the board event carries). The contract already knew the mail
  row's *types* (`TypeMail`, `TypeMailSlice`) without pointing at anything; now
  they point at `boardapi.Mail` and `[]boardapi.Mail`. And the surface itself
  is measured: **a map literal that spells a mailbox row's field names fails**,
  and a **declared exception that no longer matches fails too** — there is
  exactly one, and it is a frame that is deliberately not the mail row (the
  watch stream's fallback for a message evicted from the store). Measured:
  hand-written views of a mailbox row **7 → 0**; rows checked **1 → 7**; the
  served bytes **unchanged**. **Five** reverted mutations prove it — a renamed
  envelope field, a drifted type, a dropped field, the surface going back to a
  hand-written map, and a stale exception. The SDK catalogs and the generated
  OpenAPI catalog are byte-identical.

- **The board's mail row has one home: the contract owns the wire row and the
  request row.** The board's **mail row** (the row the daemon serves on the wire)
  and its **mail-draft row** (the row a client sends) were spelled out by hand in
  **several** places, and each place was its own answer to "what are the mail
  row's fields?": the REST contract's declaration, the app layer's copy, the
  REST surface's hand-written map (`mailMsgView`), the REST surface's
  hand-written request struct, and — worst of all — the **SDKs'** mail
  constants, which `tools/sdkgen` derived from the *app layer's* copy, so four
  published SDKs rested on a struct in an application package. **54** field
  names were spelled by hand; the response row alone had **3** answers, and
  nothing said they were the same row, so nothing could say they had drifted.
  The rows now live in the contract (`kernel/contract/boardapi`): `Mail` (the
  wire row) and `Draft` (the request row), with one **pure** projection
  (`MailOf`) between the stored row and the wire row; the app layer keeps its
  names as **aliases** (`type Message = boardapi.Mail`), so a copy can no longer
  grow there. The REST surface's two hand-written spellings are gone and the
  SDKs derive their constants from the contract's row. The contract's own
  `RowMail` stays — a response row is the **stable subset** of the payload — and
  is now **checked** against the wire row by name **and** by type: every field
  it names must be on the wire row, and the wire row may carry more (that is
  the rule, not a drift). The request row is checked in both directions by
  W5.10's ratchet, which now reads the contract's row. Measured: the response
  row's independent homes **3 → 1** and the request row's **4 → 1**; the
  hand-spelled names **26 → 9** and **28 → 7**. **Five** reverted mutations
  prove it — a renamed wire field, a drifted type, a contract field the wire
  does not carry, a copy in the app layer (which compiles everywhere else and
  only the identity guard refuses) and a renamed field only the SDKs name. The
  REST mailbox's bytes did not move (the golden fixtures are byte-identical);
  the control plane's board row now serves its members in the same alphabetical
  order the REST surface always served, and the published OpenAPI for
  `/api/board/send` now says `text` is required — as the daemon has always
  required it, as the REST contract's row has always said it and as the SDKs
  have always generated it.

- **The browser pins its payload views: a renamed daemon field is now a compile
  error in the browser too.** W5.1's open end is closed. The daemon's rows live
  in one place — the generated catalog (`frontend/src/app/api/types.generated.ts`,
  rendered from the operation registry) — but the browser's **68** payload views
  spelled the daemon's field **names** by hand, and a view that names a daemon
  field by hand is a **second contract**: the daemon renames `status` to
  `state`, the browser keeps reading `status`, and nothing fails. A pin is one
  compile-time assertion — `Pick<Row, "history">` is a compile error if the
  daemon's row no longer has a `history` — and the same assertion holds the
  daemon's field type and the browser's to each other (the browser may narrow;
  the `null`/`undefined` arms are ignored, because the daemon may send `null`
  and the browser may read the field as absent). **164** hand-named daemon
  fields are now pinned in **45** pins over **28** daemon rows and **30**
  browser files; the browser's own vocabulary — the badge summaries it builds,
  its fleet model, its navigation, its tabs, its MCP preset catalogue, its
  voice catalogue — is **declared** in a **ledger** of **23** entries, each
  with the reason it is not a daemon row. The pin is a **ratchet in both
  directions**: a view that names a daemon field with no pin fails, and a pin
  whose fields are no longer named by hand fails too, because a stale pin is a
  lie about the code. Sixteen payload views were file-local and became named
  exports so a pin can name them; three views were re-derived to the
  catalog's own types. Measured: **341** browser type declarations with an
  object body, **68** of them payload views, **148** of their shared fields
  derived and **246** named by hand — **164** pinned and **82** declared. Four
  reverted mutations prove it, two of them **the daemon's own renames** — one
  of which no earlier ratchet caught. No daemon code changed and the generated
  catalog is byte-identical.

- **Every request body is behind a door, and the list of exceptions may only
  shrink.** The programme's sentence — *every surface's request body is named
  in a contract, and every surface answers a mistyped body in the registry's
  words* — had become true, slice by slice: the `/api/v1` surface, the
  console, the OpenAI-compatible surface, the agent gateway, the **fifteen**
  channel webhook members and the ACP server. But it was a **document**, and a
  document does not fail a build: a new surface could read a body with no
  contract and no door, and a surface that **had** a door could grow a second,
  unguarded body beside the measured one. `tools/bodydoor` is now the gate.
  It walks the tree and asks, per **function**, whether it reads an inbound
  request body and whether a **door** is in reach — a call to the shared core
  (`httpserver.DecodeJSONBody`, `httpserver.CheckJSONBody`,
  `httpserver.RefuseJSONBody`), directly or through a same-package function
  that does. A **read** is a use of `<request>.Body` where `<request>` is a
  `*http.Request` parameter, so an outbound client's **response** body is
  none of its business. A body read with no door in reach must be **declared**
  in `tools/bodydoor/exceptions.txt` with the reason it is not measured — the
  shared door core itself, the body-cap wrapper, the console's audio upload,
  its forwarding proxy, its opaque workflow hook, the SMS member's **form**
  and the WeCom member's **XML** callback — and the list is a **RATCHET**: a
  declaration whose file no longer reads a body **fails** the check, so a
  fixed file must be deleted in the same change. Measured: **22** functions
  read an inbound request body, **15** of them behind a door and **7**
  declared; a probe handler injected into `kernel/restapi` was named with its
  file, line and function and failed the build. **Six** guards hold the gate
  to its own question, and **eight** reverted mutations prove them. Wired as
  `make body-door-check` and as a step in CI's `deps-check` job. No
  production code changed.

- **The ACP surface gets a contract and a door.** The daemon's ACP server
  (`kernel/acp`) — the **stdio** JSON-RPC surface an IDE drives — read its
  `params` into whatever struct the handler happened to use, so a mistyped
  body was answered by Go's `encoding/json` and the answer named a **private Go
  type** of an implementation detail (*"invalid params: json: cannot unmarshal
  number into Go struct field newSessionParams.cwd of type string"*), and a
  **null** was accepted: it became the field's zero value. The surface has
  **one home** now (`kernel/contract/acpserverapi`): every method names the
  wire method, the **operation** the refusal carries and the JSON Schema of
  the params it takes — and the door measures an arriving params object
  against it with the **same validator the registry uses**:
  `operation session_new input: $.cwd has wrong type: got number, want string`,
  `operation session_prompt input: $.prompt[0].text has wrong type: got null,
  want string`. The surface keeps its own **voice** — a JSON-RPC error with the
  `invalid params` code — and the door checks **types, not presence**, so a
  missing field is still the handler's business. The three methods that read
  no params (`initialize` and the two cancellation notifications) are named in
  the contract as methods that take none. The contract and the server are
  held together **at boot**: the server asks the contract whether they still
  agree on the params' shape, and a contract that mistyped a field, dropped
  one or named one the server does not read **stops the daemon**. The shape
  vocabulary itself is now **shared** (`kernel/contract/jsonshape`) with the
  channel webhook family's contract, so the two cannot drift. Measured:
  methods the contract names **0 → 5**; methods it names a shape for **0 →
  2**; request fields measured before the handler reads them **0 → 5**;
  probes refused with the registry's sentence **0 → 16**; answers naming a
  private Go type **11 → 0**; nulls refused **0 → 5**; methods behind a door
  **0 → 2**; methods holding the contract to themselves at boot **0 → 2**.
  Fourteen new guards hold the line, and ten reverted mutations prove them.

- **The channel webhook family gets a contract and a door.** The **15**
  plugins under `plugins/channels` that serve an inbound webhook each open
  their **own** HTTP server for one route, and each read the body into
  whatever struct it happened to use — **nine of the thirteen** JSON bodies
  into an **anonymous** struct. So what happened to a mistyped body was the
  plugin's own plain text (*"bad json"*) and never the registry's words, and a
  **null** was mostly **accepted**: measured on the family's generic member,
  **four of the six** nulls were **delivered** with a 200 (a null sender, a
  null id, a null timestamp, null attachments). The family has **one home**
  now (`kernel/contract/channelhookapi`): every member's body is a JSON
  Schema, and the door measures an arriving body against it with the **same
  validator the registry uses** — a mistyped body is refused as `operation
  webhook input: $.text has wrong type: got number, want string`, in the
  member's own plain text. The family keeps its own voice (*"bad json"*,
  *"bad signature"*, *"channel_id and text are required"*), the signature is
  still verified **before** the body is read, and the allowlist and the replay
  guards are untouched. The **contract and the member are held together at
  boot**: the member asks the contract whether they still agree on the body's
  shape — the **names and the types** — and a contract that mistyped a field,
  dropped one, or named one the daemon does not read **stops the daemon**
  instead of quietly disagreeing. One member of the fifteen is wired in this
  slice — the **generic** one, whose body is Agezt's own shape and whose
  plugin the other twelve follow. Measured: members the contract names a body
  for **0 → 1**; members behind a door **0 → 1**; request fields checked
  before the plugin reads them **0 → 6**; probes refused with the registry's
  sentence **0 → 12**; nulls refused **2 → 6**; nulls accepted **4 → 0**.
  Nine guards hold the line, and six reverted mutations prove them.

- **The channel webhook family's vendor members get their contract and their
  door.** Six vendor members of the family — `slack`, `discord`, `whatsapp`,
  `line`, `imessage` and `zalo` — had **no contract row and no door**: what
  happened to a mistyped body was Go's `encoding/json` and the plugin's own
  plain text (*"bad json"* in Slack, Discord and WhatsApp; a **200 and
  silence** in LINE and the iMessage bridge, which swallowed the body and told
  the vendor the delivery had succeeded; a **403** in Zalo, whose signature
  covers the timestamp *inside* the body, so an unreadable body had nothing to
  sign), and a **null** was accepted everywhere — it became the field's zero
  value. Three of the six bodies were read into an **anonymous** struct, which
  cannot be held to a contract by name. The contract now names all six, in the
  **vendor's** own field names, and each member measures its body against it
  with the **same validator the registry uses**: `operation slack input:
  $.event.text has wrong type: got number, want string`, `operation line
  input: $.events[0].message.text has wrong type: got number, want string`, and
  so on — in the member's own plain text. Two type words are new and both are
  earned: **"any"** names a field the daemon reads as raw JSON (Discord's
  option value, which the vendor sends as a string or as a number) and is
  **only** allowed there, and a **map's value shape** is now named and checked
  (Discord's resolved attachments). The three anonymous bodies get **named
  types**, so the **boot-time ratchet** can hold them: the member asks the
  contract whether they still agree on the body's shape — the names and the
  types — and a contract that mistyped a field, dropped one, named one the
  daemon does not read, or left a map's values unmeasured **stops the daemon**.
  The signature is still verified **before** the body is read, each member
  keeps its own voice and its own replies, and the allowlist and the replay
  guards are untouched. Measured: members the contract names a body for
  **1 → 7**; request fields checked before the plugin reads them **6 → 62**;
  probes refused with the registry's sentence **12 → 124**; nulls refused
  **6 → 62**; members behind a door **1 → 7**; the family's members with a
  contract row **1 of 15 → 7 of 15**. Thirty-seven new guards hold the line,
  and eight reverted mutations prove them.

- **The channel webhook family is complete: every member has a contract and a
  door.** The family's **last six** vendor members — `chatwebhook`,
  `dingtalk`, `feishu`, `nextcloudtalk`, `onebot` and `whatsappgw` — had **no
  contract row and no door**: each read its inbound body into whatever struct
  it happened to use, so a mistyped body was answered by Go's `encoding/json`
  and the plugin's own plain text — a **200 and silence** in `dingtalk`,
  `nextcloudtalk`, `onebot`, `whatsappgw` and `chatwebhook` (the body was
  swallowed and the vendor was told the delivery had succeeded), a **403** in
  `feishu`, whose token is inside the body — and a **null** was accepted
  everywhere, becoming the field's zero value. Two of the six needed a
  decision rather than a transcription: a route that carries **two** bodies
  (`feishu`'s handshake and its event, `whatsappgw`'s two gateway backends)
  becomes **one** body type that holds both shapes and therefore one member —
  the plugin reads both in the same struct anyway — and a **numeric id**
  (`onebot`'s `message_id`, `user_id`, `group_id`, read as `json.Number`) is
  now what the registry's words call it: the shape guard has learned that a
  `json.Number` is read as a **number**, not as the string it is underneath.
  The contract now names **thirteen** members with a JSON body and the door
  measures them with the **same validator the registry uses**: `operation
  onebot input: $.user_id has wrong type: got string, want number`, `operation
  dingtalk input: $.text.content has wrong type: got number, want string`, and
  so on. And the family's roster is **one table**: the two members that take
  **no** JSON body — `wecom` (an **XML** callback) and `sms` (a **form**) — are
  named in the contract as members that take none, and each says so **when it
  is built**, so a contract that grew a JSON body for them would stop the
  daemon. The signature is still verified **before** the body is measured —
  including the two members whose credential lives inside the body, whose token
  is read from the raw bytes first — and the allowlist, the dedup rings and
  the freshness windows are untouched. Measured: members the contract names a
  body for **7 → 13**; request fields checked before the plugin reads them
  **62 → 108**; probes refused with the registry's sentence **124 → 216**;
  nulls refused **62 → 108**; members behind a door **7 → 13**; members
  holding the contract to themselves at boot **7 → 15**; the family's members
  in the contract **7 of 15 → 15 of 15**. Forty new guards hold the line
  (eighty across the family), and eight reverted mutations prove them.

- **The OpenAI-compatible surface gets a contract and a door.** The
  OpenAI-compatible surface is the daemon's door to any OpenAI client, SDK or
  IDE, and its **5 routes** were registered by hand in
  `kernel/openaiapi/openaiapi_server.go` while its **2** JSON bodies —
  `POST /v1/chat/completions` and `POST /v1/responses` — had **no contract and
  no door**. The bodies were typed structs (`chatRequest`,
  `responsesRequest`), but what happened to a mistyped body was decided by
  Go's `encoding/json`, and the answer named a Go struct (*"invalid JSON body:
  json: cannot unmarshal number into Go struct field chatRequest.model of type
  string"*); for a body that was not an object it printed the handler's
  **private struct name** into the wire (*"…Go value of type
  openaiapi.chatRequest"*). A **null** was not refused at all: it became the
  zero value and the request went on — **15 of the 18** measured nulls were
  **accepted** (`{"model":null,…}` was a run against the default model,
  `{"stream_options":null,…}` a run without usage). The surface now has **one
  home** (`kernel/contract/openaiapi`): every route names its path, its method
  and the body it takes, and the server registers **from** that table — so a
  route in the contract without a handler fails at boot instead of at the call
  site. The two bodies are JSON Schemas and the surface checks an arriving
  body against them with the **same validator the registry uses**: a mistyped
  body is refused as `operation chat_completions input: $.model has wrong type:
  got number, want string`, and a null is refused instead of becoming the zero
  value. The surface keeps its own **voice** — the OpenAI error envelope every
  OpenAI client already reads (`{"error":{"message":…,"type":
  "invalid_request_error"}}`) — and the OpenAI field names are the vendor's and
  stay as they are; only what the daemon expects of them is now written down.
  **One union**, and it is the vendor's: a chat message's `content` is either
  the text itself or an array of typed parts, and the Responses `input` is
  either the text itself or an array of message items, so those two fields
  name both shapes (`string|array`). The surface's own refusals are untouched
  (a message list with no usable content is still *"no usable message
  content"*), the valid bodies behave exactly as before, and the multipart
  audio route is left alone. Measured: bodies the contract names a shape for
  **0 → 2**; endpoints behind a door **0 → 2**; request fields checked before
  the handler reads them **0 → 18**; probes refused with the registry's
  sentence **0 → 36**; nulls refused **3 → 18**; nulls accepted **15 → 0**;
  answers naming a private Go struct **18 → 0**; routes registered from the
  contract **0 → 5**. Eight guards hold the line, and six reverted mutations
  prove them.

- **The agent gateway's surface gets a contract and a door.** The gateway is
  the daemon's door to agent subprocess code — the bus, the memory, the log,
  the token mint and the config center — and its **16 routes** lived as string
  literals in `kernel/agentgw/gateway.go` while its **5** request bodies were
  read into whatever the handler happened to use: four of them into an
  **anonymous struct**. A mistyped body was therefore refused with a Go
  decoder's sentence (*"json: cannot unmarshal number into Go struct field
  .event of type string"*) — and, for a body that was not an object, the
  answer printed the handler's **private struct definition** into the wire. A
  **null** was not refused at all: it became the zero value, and **two** of
  the measured nulls then answered a **500** (*"event: subject required"*,
  *"memory: empty content"*) while a third was **accepted** and logged as an
  empty message. The surface now has **one home** (`kernel/contract/agentgwapi`):
  every route names its path, method, capability, query arguments and body,
  and the gateway registers **from** that table — so a route in the contract
  without a handler fails at boot instead of at the call site. The five bodies
  are JSON Schemas and the gateway checks an arriving body against them with
  the **same validator the registry uses**: a mistyped body is refused as
  `operation eventbus_publish input: $.event has wrong type: got number,
  want string`, and a null is refused instead of becoming the zero value. The
  four anonymous structs are **named** now, and the gateway keeps its own
  voice — the `{"error":{"code":"INVALID_REQUEST","message":…}}` envelope its
  subprocesses already read. The gateway's own refusals are untouched: a
  missing key is still `MISSING_KEY`, a missing capability still `FORBIDDEN`,
  and the config route's ACL fields are still refused with **403**.

- **The self-update body gets its row and its door, and the SDK catalogs carry
  the SDK contract's rows.** `POST /api/v1/update/apply` was the one body on
  `/api/v1` the contract did not describe: the endpoint read
  `{"version","sha256","url","notes"}` into a struct of its own, so the
  daemon's request door had no schema to measure it against — a mistyped body
  was refused with a Go decoder's sentence (*"invalid JSON body: json: cannot
  unmarshal number into Go struct field updateApplyArgs.version of type
  string"*), and a **null** was not refused at all: `{"notes":null}` was an
  update that was **applied**. The REST contract names that body now
  (`update_apply`), and the door measures an arriving body against it with the
  **same validator the registry uses**: a mistyped body is refused as
  `operation update_apply input: $.version has wrong type: got number, want
  string`, and a null is refused instead of silently becoming the zero value.
  The **SDK catalogs carry the SDK contract's rows** now: the contract
  publishes a row to the SDKs (`Row.SDK`), so the self-update body — the one
  request body the SDKs deliberately do not expose — stays in the contract and
  out of three SDKs' public API, and **not a line** of Python, TypeScript or
  Rust moved. The endpoint's own answers are kept: an empty body is still
  `empty_body`, a missing field is still `missing_fields`, a disabled
  self-update still answers `update_disabled` before it reads a body, and a
  body over the route's cap now answers the surface's 413
  (`request_too_large`) like its siblings.

- **The console's own endpoints get a request door.** The console's **own**
  endpoints — the ones that are not operation bindings: the login surface, the
  rollback surface, the file manager, the voice surface — answer the
  **browser**, and their request bodies were read into whatever the handler
  happened to use. The console's own endpoint list names **21** endpoints with
  their path, method, tier and mutation flag; **6** of them take a request
  body, and **none** of those six said what the body looks like. Three of
  them read their body into a free-form `map[string]any`, so a mistyped field
  was not decided at all: the handler read `body["path"].(string)` and a
  number became the **empty string**, silently, and the mutation was sent to
  the daemon anyway. Measured on the tree at `origin/main`: of seven mistyped
  bodies, **3** were accepted with a silent default
  (`{"path":5}` → the path became `""`; `{"parents":"yes"}` → the flag became
  `false`; `{"recursive":"yes"}` → the flag became `false`), and the other
  four were refused in **four different voices** — none of them the operation
  registry's. The console's own endpoint list now names each body's shape, and
  the console checks an arriving body against it before the handler reads it,
  with the **same validator the registry uses** and in the same words:
  *operation files_mkdir input: $.path has wrong type: got number, want
  string*. The refusal has **one home** now (`schema.InputError` in
  `kernel/platform/schema`): the registry wraps its own input failures with
  it, the REST door uses it, and the console uses it — so a caller learns one
  language whichever surface the mistake was made on. The **check** moved to
  one place too (`kernel/httpserver.DecodeJSONBody`): one place where a
  request body becomes a value, so both surfaces read the same bytes the same
  way. The file manager's three bodies are **typed** now (named structs, not
  a map), so the *"a wrong type became a zero value and the caller was never
  told"* pattern is gone from the console. The console answers the refusal in
  its JSON envelope, so the browser can show the sentence instead of a bare
  status line. **Preserved**: the status codes (a body over the cap is still
  a 400, the console's convention), each endpoint's own malformed-body
  message, the early answers (the login and the voice surface still answer
  without reading a body), the valid bodies' behaviour, and the generated
  client (byte-identical). **Six guards** hold the line: every body the list
  names is a schema the door can check (every property declares a type, no
  `required` list, an undeclared field stays allowed); the console's structs
  and the contract's schemas name the **same fields with the same type**, in
  both directions, and every schema belongs to an endpoint the console reads a
  body for; a mistyped field — and a null — is refused with the registry's
  words; and a body that fits the contract still gets through. Proved by **5**
  reverted mutations — **2** of which escaped the first run, which is how the
  test's own free loop (an expectation derived from the schema it checks) was
  found and fixed.

- **The `/api/v1` surface gets the registry's request door.** The daemon's native
  REST surface still decoded its request bodies into its **own** structs, so what
  happened to a mistyped body was decided by Go's `encoding/json` and not by the
  contract: a wrong type was refused with a Go decoder's sentence about a Go
  struct field (*"invalid JSON body: json: cannot unmarshal number into Go
  struct field runRequest.intent of type string"*), and a **null** was not
  refused at all — `{"help":null}` was a message that quietly asked for nothing,
  because `encoding/json` accepts a null for a bool and leaves the zero value.
  The REST contract now renders each request row as a JSON Schema, and the
  daemon checks an arriving body against it with the **same validator the
  registry uses**, before the handler reads it. The refusal carries the
  registry's own words — `operation run input: $.intent has wrong type: got
  number, want string` — so one caller learns one language whichever surface
  the mistake was made on. Measured on the tree at `origin/main`: endpoints
  behind a contract-checked door **0 → 3** (`run`, `mailbox_send`,
  `mailbox_ack` — the three the contract describes with a request row), request
  fields checked against the contract before the handler **0 → 11**,
  mistyped fields refused in the registry's words **0 → 11**, null fields
  refused **0 → 11**. Two rules keep it the registry's door: it checks
  **types**, not presence (an absent intent is still the handler's *"intent is
  required"*, not a schema error), and it measures the **contract's** row, not
  the daemon's struct — the check is bound to the one home for the request
  vocabulary. The bytes on the wire did not change, the handlers still read
  their own structs, the empty and malformed bodies keep the surface's own
  errors, and the SDKs did not move a line (the contract's rows did not move,
  so the generated catalogs did not either). One refusal moved with it: the
  **ack** endpoint's oversized body answers `413 request_too_large` now, like
  its two siblings, where it answered `400 invalid JSON body: request body too
  large` before — it was the only one of the three that did not read the cap's
  error. One gap is named rather than
  papered over: `POST /api/v1/update/apply` takes a body the contract does not
  describe, so there is no schema for the door to measure against. **Six guards**
  hold the line: every field of every request row is refused when mistyped; a
  null is refused instead of silently becoming the zero value; the door's answer
  **is** the registry's wrapper applied to the same schema error; a body that
  fits the contract — and a body carrying a field the contract does not name —
  still gets through; the surface's own refusals are still its own; and every
  row of the vocabulary renders a schema the door can check. Proved by
  **5** reverted mutations.

- **The SDKs' request rows get one home.** W5.8 gave the **browser's** request
  bodies their types and W5.9 gave the **daemon's** request side the same
  truth; the half that was left was the **SDK's own** — the Python, TypeScript
  and Rust clients that speak the daemon's native REST surface. The REST
  contract already named **3** request rows and the generated catalogs already
  carried them, but the **clients did not use them**: Python and TypeScript
  wrote **8** request bodies out by hand, naming **24** fields between them, so
  a field renamed in the contract was renamed **again** by hand in every client
  and the declared row sat unused beside it. (Rust already held the line — its
  client has always built its bodies from the generated rows — so the
  measurement corrected the handoff note rather than the code.) Every request
  body is now built from the contract's row and serialized by the catalog:
  a `toWire` function per row in TypeScript, a `to_wire` method per row in
  Python, and the rule is one rule in all three — a **required** field is
  always written, an **optional** one only when it holds something, because an
  absent optional field and an empty one are not the same request. **The bytes
  on the wire did not change.** The catalog also carries each row's
  local-name map, so the difference between the wire name and the name a
  language calls it lives in one place. **One daemon bug the binding found**:
  the daemon read a `correlation_id` the contract never named, so no SDK could
  send it and no type could describe it — the contract names it now. The
  proof is the golden fixture: the contract renders its own request rows into
  `sdk/fixtures/requests.json`, and the Python, TypeScript and Rust SDKs each
  check that their row serializes to **exactly those bytes**. **Five guards**
  hold the line: an SDK client may not spell a request body of its own, every
  request row is built by every SDK, the contract's rows and the daemon's
  request structs name the **same** fields in both directions, the three SDKs
  agree byte-for-byte, and the TypeScript compiler checks the client's row.
  Proved by **4** reverted mutations.

- **The registry's own request side gets its types.** W5.8 gave the
  **browser's** request bodies their types; the daemon's own surface — the
  operations a CLI or an SDK calls, the ones no console route names — was the
  last one still reading "anything goes". Measured over the whole registry
  (**324** operations), **122** of them declared **418** request properties
  with **no type at all** (`{}` says "anything"), so a mistyped field reached
  the handler as a **silent default**: a text page size became the default
  page, a number where a title belongs became an empty title, a text approval
  flag became *false*, a null tool became an empty tool that was then drafted.
  Every property of every request body the daemon accepts now names the type
  its handler reads it as — the type is the field's **read** type, a union
  appears only where the handler genuinely accepts two meaningful shapes (the
  pulse approval flag: a boolean, or the text a form sends; the seats' model
  chain: a list, or the one comma-separated string the reader splits), and
  **no** null or junk arms are added — across **29** daemon packages. A
  mistyped body is refused at **admission**, before the handler runs and before
  the audit sees it, and the refusal names the field and both types:
  `operation workboard_create input: $.max_attempts has wrong type: got
  string, want number`. The dispatcher was not touched and the wire protocol
  is unchanged — only the *declared* type of a field moved. The types were
  checked against the real callers first (the CLI sends numbers as numbers and
  the pulse approval as a boolean; the Go SDK sends the board's limit as a
  number), and one gap that binding found is closed: the console's query proxy
  did not coerce the **day windows** the reaper and the skill hygiene read, so
  a query-carried day count arrived as text and was silently the default — the
  proxy coerces `idle_days` and `stale_days` now. Two guards hold the line:
  the daemon's own rule (every property of every request body the daemon
  accepts declares a type) and the door's own test (a mistyped body on the
  CLI/SDK surface never reaches the handler or the audit — 24 bodies over
  **13** packages). Proved by **3** reverted mutations. The registry's request
  surface is now **122 → 0** untyped bodies and **418 → 0** untyped
  properties; **324 of 324** operations carry a fully typed request body.

- **The request side gets one home.** The daemon's **response** rows already
  had one home (the operation registry); the **request** side did not. The
  console's route catalogue has **70** routes that take a JSON body — the
  contract the browser sends against — and **56** of those bodies declared
  **337** properties with **no type at all** (`{}` says "anything"). The
  browser's generated request rows therefore carried `any` for **162** of
  their **205** fields, and a mistyped field reached the handler as a
  **silent default**: a boolean sender became an empty one, the text "TRUE"
  became a disabled standing order, a string cost ceiling became zero. Every
  property of every body the browser can send now names the type the handler
  reads it as — the type is the field's read type, a union appears only where
  the handler genuinely accepts two meaningful shapes (a boolean, or the text
  a form sends), and no null or junk arms are added. **19** daemon packages
  carry the change. A mistyped body is refused at **admission**, before the
  handler runs and before the audit sees it, and the refusal names the field
  and both types: `operation board_send input: $.from has wrong type: got
  boolean, want string`. The wire protocol is unchanged — only the *declared*
  type of a field moved — and the presence of a field (absent vs null) stays
  the handler's business. The OpenAPI renderer now publishes **every** arm of
  a union (it took the first arm it understood, so `["string","array"]` was
  published as `string[]`), and the browser became null-aware about the
  daemon's nullable chain map, which it had read as if it could not happen.
  Two guards hold the line: the daemon's own rule (every property of every
  body route declares a type) and the browser's (no request row carries a
  bare `any`, and the browser may not spell a request row of its own).

- **The console's own endpoints get one home.** The console's HTTP surface has
  two halves: the operation-bound routes (owned by the catalogue since W3.82)
  and the console's **own** endpoints — the SPA shell, the auth surface, the
  event feed, the file manager, the voice surface, the rollback surface and the
  workflow hook. The second half was **named** in one place, but the console
  still registered every one of the **21** by hand: the path was written twice
  (the contract's list, and 21 `router.Handle("/api/…")` literals), and the
  method, the tier and the mutation flag lived in a local variable nobody else
  could see. The generated client published the 15 console-native paths as one
  flat union that `getJSON`, `postJSON` **and** `postAction` all accepted — so
  the browser could compile a `GET /api/login` and a `POST /api/authmeta`,
  both of which the console answers **405**. The contract now states the whole
  promise — name, path, method, tier, mutation flag — and the console binds a
  handler to each **by name**, so it writes no path at all (the last three
  console path literals are gone). The client publishes the paths **split by
  verb** (`NativeReadPath` / `NativeWritePath`), so the wrong verb is now a
  compile error; the browser's 15 components that carried the verb-blind union
  name the verb they can actually use. The console answers at the same paths,
  with the same methods, tiers, mutation flags, timeouts and body caps — and
  a route nobody routes now stops the daemon at start-up instead of 404ing
  later.

- **The browser's payload types come from the daemon's registry.** The console
  described every payload in its operation registry, and the browser described
  the same payloads **again**, by hand: **352** hand-written `interface`
  declarations and **217** call sites naming their payload type themselves.
  The types are now **generated** from the registry's own JSON Schema
  (`tools/openapi` writes `frontend/src/app/api/types.generated.ts`: 358
  interfaces, 143 aliases, 203 response paths, 65 request paths), the client
  answers with the shape the **path** carries (`ResponseOf<P>` /
  `RequestOf<P>`), and every type argument at the call site is gone. The
  browser's own **views** survive — which fields it reads, and whether it reads
  them as required — but every field's *type* is now the daemon's. A field the
  daemon renames breaks the browser at compile time, on the view and at the
  call site. Nine real bugs died on the way: the build row that read "—"
  forever, the roster that said "0 agents" on a fleet of twelve, the approvals
  history that was always empty, the skills that all read "never used", the
  bundled files that rendered as blank lines, and the Research panel that was
  empty in every section. The registry's exact nullable contract is not lost —
  `docs/openapi.json` is generated from the same schemas and keeps every null
  arm; the browser's view folds `null` into absent, which is what its code has
  always done.

- **The self-repair module holds capabilities, not the daemon.** The agents
  module's doctor asked the kernel handle for **eleven** verbs over
  **twenty-two** call sites — the bus, the journal, the provider, the reaper's
  scan, the roster's reads and writes, the run engine, the correlation and the
  two run-context doors. It now holds a **Ports** struct
  (`kernel/modules/agents/selfrepair/ports.go`) with one field per capability,
  and the composition root fills them (`cmd/agezt/selfrepair_port.go`). Every
  port answers for a host that supplied nothing: no roster means "no such
  agent", no scanner means "an empty fleet", no journal means "no repair
  history". The one exception is the wake — a wake without the run engine, the
  correlation or the profile binding **refuses**, because a wake that ran
  without a profile would run somebody else. The daemon's own doors for the
  run context (`WithAgentProfile`, `WithMaxCost`) stayed the daemon's, and the
  module asks for them through a port instead of importing the run context's
  vocabulary, so no second spelling was created. Auto-repair behaves the same:
  the same claims, the same cooldown, the same escalations.

- **The console's module boundaries are lint-enforced, and the debt is zero.**
  A new `frontend/src/boundaries.test.ts` resolves the whole import graph and
  fails on two crossings: a feature importing another feature, and the shared
  layer (`components/`, `lib/`) reaching up into a feature. The ratchet has two
  teeth — an unlisted crossing fails, and so does a listed crossing that no
  longer happens — and its debt ledger is **empty**: the 67 crossings that
  existed (35 feature-to-feature, 32 shared-layer-to-feature) were paid by
  moving the shared pieces down into `src/lib/` and `src/components/` and each
  feature's own view into its feature. The two feature cycles that existed are
  gone with them.

- **The design-system guard now sees the views.** `designsystem.test.ts`
  scanned `src/components/` only, so the thirty-odd views in `src/features/`
  were unpoliced. It now scans both, and it found two real copies of the stat
  tile — a local `Metric` in Mission Control and a local `Stat` in Jarvis.
  Both are the shared `<StatTile>` now.

- **The Rust SDK reads the daemon's own answers.** `sdk/rust/tests/golden.rs`
  parses `sdk/fixtures/` — recorded from the daemon's REST handlers — with the
  SDK's own types, and checks that the SDK's generated path constants and the
  server's path templates are one set. A renamed field in the daemon now
  fails the Rust suite the same way it fails the Python and TypeScript ones.
  The SDK's ratchets cover Rust too: no Rust source outside the catalog may
  spell a REST path, and every contract path must be reached through the
  generated constant.

- **The SDK tests now assert against the daemon's own bytes.** The Python and
  TypeScript suites read `sdk/fixtures/` and parse it with the SDK's own types
  (7 and 4 new tests); both also check that the SDK's generated path constants
  and the server's path templates are **one set**, so a path the server serves
  but the SDK does not know — or the other way round — fails there. The
  mailbox **watch** has no fixture on purpose: it is an open-ended SSE stream,
  and a recorded frame would be a snapshot of a race rather than a contract.

- **The SDK surface has one home.** The daemon's `/api/v1` REST contract moved
  into `kernel/contract/restapiapi`: every route, tier, query parameter and
  wire row is data. The daemon now registers its routes FROM that table, and
  `tools/sdkgen` generates the Python and TypeScript SDK catalogs (paths and
  wire-row types) from it. The Python and TypeScript clients call the
  generated paths and use the generated types; the Go SDK's board wire names
  are derived from the app layer's own rows. New gates: `tools/sdkgen -check`
  (the catalogs are in sync with the contract), plus ratchets that fail when
  an SDK source spells a REST path of its own, when a contract path is not
  reached by an SDK, and when the daemon's registered routes and the contract
  disagree. `docs/API-STABILITY.md` and the SDK codemap describe the new
  arrangement.

- **The console's API is written down once, and the browser reads it.** The
  daemon's operations and the console's route table already said what every
  path accepts and returns; the browser's client said it a third time, in
  string literals, and the two could disagree. The API document
  (`docs/openapi.json`) and the browser's client are now generated from those
  two sources: a path the console does not answer no longer compiles in the
  browser, and neither does a route called with the wrong verb or with a
  parameter the route does not forward. Three real defects died on the way —
  eight console calls sent a JSON body to a route that read the query string,
  so their arguments never reached the daemon; two reads dropped the
  parameter their operation declares; and one bulk-forget tried to send a list
  of ids in a query string, which a query string cannot carry. The console's
  own endpoints (login, files, voice, rollback, the event feed) keep working
  and are now named in one place instead of a test file. The browser's token
  handling, error shape and event feed are unchanged.
- **The workflow engine's lifecycle moves into the workflows module.** The daemon
  held eight forwarders over the workflows module's own engine operations — a
  second spelling of every engine verb — and the contract had named the family
  twice, in two spellings. There is one vocabulary now: the widest port's
  spelling is the family's, and the narrow port is a subset of it. The run's
  provenance — why the run exists — became a port, because the wake context is
  the host's own and a module may not read it. The daemon keeps the library's
  file, the engine's wiring and the module's face; the application and the
  plugin bind the module's engine. The daemon's public verbs: **173 → 166**;
  its production lines: **5,899 → 5,813**.
- **The script forge's lifecycle moves into the extensions module.** The daemon
  held seven forwarders over the extensions module's own forge operations — a
  second spelling of every forge verb, and a second copy of the whole forge
  surface for the application layer and the plugin to call through. The
  contract already named that surface, so the **module** answers in the
  contract's names now, and the daemon keeps two things: the forge's file and
  the module's face. The application binds the module's face — and a daemon
  with no forge holds no writer at all, so the application refuses with the
  contract's row instead of calling into nothing — and the `tool_forge` plugin
  binds the module's runner too. The daemon's public verbs: **179 → 173**; its
  production lines: **5,979 → 5,899**.
- **The task board's runner moves into the work module.** The daemon held
  sixteen forwarders over the work module's own board operations — a second
  spelling of every board verb, and a second copy of the whole board surface
  for the application layer and the plugin to call through. The contract
  already named that surface, so the **module** implements the contract's
  runner port over its own service now, and the daemon keeps three things:
  the board's file, the board's wiring (the bus, the judge, the model, the
  artifacts, the journal) and the module's face. The application binds the
  board's runner — `kernel/app/workboard` no longer imports the daemon — and
  the workboard plugin binds the module's runner too. The daemon's public
  verbs: **194 → 179**; its production lines: **6,107 → 5,979**; the
  application packages that name the daemon: **41 → 40**.
- **The objective library's lifecycle moves into the work module.** The
  library's *file* is the daemon's (it opens `okr/okr.json` and hands over the
  contract's store port), but its *lifecycle* — the goals, the key results and
  the rollup rule — belongs to the work module, and the daemon held six
  forwarders over the module's own operations (`CreateObjective`,
  `AddObjectiveKeyResult`, `LinkObjectiveTask`, `UnlinkObjectiveTask`,
  `ArchiveObjective`, `Rollup`) plus the two wiring doors. Every objective
  write ran *application → daemon → module*, and the application package had
  to import the daemon to say so. The application now binds the **module**
  (`kernel/app/okr` holds the work module's `ObjectiveService` and no longer
  imports `kernel/runtime`), the daemon keeps the file and the module's face,
  and the composition root hands over the builder that names the module. The
  daemon's public verbs: **201 → 194**; its production lines:
  **6,121 → 6,107**; the application packages that name the daemon:
  **42 → 41**. The daemon's surface ceiling follows the floor now
  (**220 → 194**), because a ceiling that stays put while the surface shrinks
  permits exactly what this programme exists to remove.
- **The resume handshake's vocabulary moves into the resume module.** The owned
  marker and the seeded conversation describe the resume module's ticket, so
  they live in `kernel/modules/runs/resume` now and the run engine — which
  lives next to that module — reads them from there. The daemon's two readers
  and its two context keys went with them: **203 → 201** public verbs,
  **6,162 → 6,121** production lines, and the run engine's port **47 → 45**.
  The host keeps the handshake's state (the checkpoint callback, the resolved
  model), not its words.
- **The run engine's dead port promises die.** Thirteen of the run engine's
  port entries were promises nobody kept: nobody in the runs module ever
  opened `Approvals`, `ArtifactIndex`, `CatalogStore`, `ConfigCenter`,
  `DataLake`, `Edict`, `Reflect`, `RunAssured`, `Schedules`, `Standing`,
  `StandingList`, `Voice` or `Warden`. A port entry is a promise to *this*
  module and a public verb is the host's face to everyone else, so the
  promises went while the daemon kept every one of those verbs for its other
  callers. The run engine's port carries **47** entries now (**60 → 47**),
  and the daemon's public verbs are unchanged at **203**.
- **The run engine asks the agents module for the roster.** The roster's
  operations are the agents module's, and the run engine — which retires an
  agent whose run completed and advances a cycling agent's cycle counter —
  was still asking the host for them. It asks the module now: the run engine
  may import another module's api package, so the hop through the host bought
  nothing. The port's roster entries split by their measurement — two writes
  that belong to the module, two that nobody in the runs module ever opened,
  and one read that stays because a read over the contract's port is the
  host's own state. The run engine's port carries **60** entries now
  (**64 → 60**), and the daemon's public verbs are unchanged at **203**.
- **The roster's operations move into the agents module.** The roster is the
  agents module's, and its data was already there — the store, the
  normalization, the validation and the row — while its operations were the
  daemon's: `kernel/runtime/accessors_roster.go` held the store, applied the
  write, published the event and knew that a shipped guardian may be paused or
  retired but never removed. The module now owns a service over the contract's
  port, and the daemon keeps the names — `AddProfile`, `UpdateProfile`,
  `RemoveProfile`, `SetProfileEnabled`, `SetProfileRetired` — and forwards.
  The reads stayed with the host (they are the nil-safe view over the
  contract's port) and so did `AgentImpact`, whose answer comes from another
  domain's rows. The refusal moved to the contract as
  `agentapi.ErrNoRoster`, and the composition root hands the kernel the
  module's builder (`cfg.RosterService`) the way it already does for the MCP
  registry, the script forge and the skill curator. The daemon's public verbs
  are unchanged at **203**; its roster accessor file shrank **163 → 121**
  lines, the agents module grew **4,035 → 4,291**, and the host's wiring
  costs 43 lines — which is where the wiring lives.
- **The run engine's last two context doors.** The tail of the run context's
  move out of the host: `AgentSlugFromCtx` and `AgentRetryPolicyFromCtx` were
  pure forwarding copies of the runs module's own names, entries of the
  host's port, and read only by the run engine — which lives inside that
  module. The engine reads them through the module now, the two daemon copies
  and the two port entries are gone, and the host's port carries no run
  context vocabulary at all. The daemon's public verbs **205 → 203** and the
  run engine's port **66 → 64** methods; since the dead-surface slice the
  daemon is down to **203** verbs from **238**, and the run engine's port to
  **64** methods from **81**. The doors that stay are the ones whose state is
  the host's — the effective configuration, the live collaborators, the resume
  ticket — and the distinction is pinned by the daemon's ratchet and by the
  run engine's own.

- **The run engine reads its own context from its own module.** The run
  context's vocabulary — the wake's provenance, the images, the json mode, the
  cost ceiling, the model chain, the agent's daily ceiling, the actor —
  belongs to one package (`kernel/modules/runs/runctx`), and the daemon kept
  fifteen forwarding copies of it. The run engine asked the host for those
  values through its port, but the run engine lives inside the module that
  owns the vocabulary: the hop bought nothing and cost a duplicate spelling.
  The daemon keeps `WithAgentProfile` and `WithMaxCost` — a module that binds
  a run must not name the runs module — while the application, which already
  named the module for the writers, now agrees with it on the read side. The
  fifteen daemon copies and the fifteen port entries are gone; what stays on
  the port is the host's own state (the effective config, the resume ticket,
  the seed, the checkpoint callback). The daemon's public verbs **220 → 205**
  and the run engine's port **81 → 66** methods. Both sides are pinned: the
  daemon's ratchet now requires the absence of the forwarding copies, and the
  run engine's own ratchet requires that it reads the run's context through
  the module.

- **The daemon's dead surface dies.** The daemon's public verbs are the host's
  doors, and a door nobody opens is a second, unreachable copy of a surface —
  so the runtime's dissolution now shaves the kernel as well as moving
  families out of it. The daemon held **238** public verbs; **eighteen** of
  them had no caller and are gone: the artifact-store getter and the
  scheduler getter (the run engine's port listed them; the engine never
  asked), the bus publisher the deleted accessor sub-package owned, the
  daemon's two forwarding copies of the runs module's vocabulary (the run
  timeout and the auto-approve merge), the daemon's six unread memory
  operations (the memory family is the knowledge module's), its second
  spelling of the two distill operations, the OKR rollup-by-id verb (the OKR
  family is the work module's), the two wiring setters the composition root
  replaced with the config builders, and the daemon's own two MCP readers
  (the row surface above them answers the same rows). The daemon keeps the
  port over the memory, the count the app layer reads and the two distill
  doors it calls — it keeps the port of a family it does not own and does not
  keep a verb per operation of that family. The run engine's port loses the
  four verbs it never opened. The daemon's public surface is now **220**
  verbs, and none of them is dead: every one is a door somebody opens or a
  door the daemon opens itself. The surface is pinned by a ratchet that fails
  if a retired name comes back or if the verb count grows back over 220.

- **The agent loop moves into the runs module.** The single-agent tool loop
  used to be a top-level package, `kernel/agent`; it is now
  `kernel/modules/runs/agent`, the runs module's own subtree. The package
  name stays `agent`, so every caller (`agent.Run`, `agent.LoopConfig`) is
  unchanged, and the behaviour is unchanged: the
  daemon's line count, its public verbs (238) and the contract's rows do not
  move. The address is deliberately **not** `modules/runs/internal/loop` yet,
  because the loop is imported from outside the runs module — the daemon's
  run engine, the scheduler, `cmd/agezt` and the module's own delegation,
  loop-configuration and steering packages — and `internal/` means
  importable only from inside the tree. That address becomes reachable when
  the daemon is dissolved. The layer classifier's hand-written rule for the
  old path is gone: the tree now says which module the loop belongs to by
  itself.

- **The run engine moves into the runs module.** The thing that executes a
  run — it registers the run, stamps the context, frames the intent, builds
  the system prompt, assembles the loop's configuration, claims the resume
  ticket, calls the loop and then does the post-run work — lived in a
  sub-package of the daemon. It now lives in `kernel/modules/runs/runner`,
  with the runs module, and the daemon keeps the doors: `Run`, `RunAssured`,
  `RunWith`, `RunWithRetry` and the run-state setup are unchanged, and the
  daemon's public surface did not change by a single verb. The engine speaks
  to its host through the same port it always used, so the seam — and every
  rule behind it — is untouched.

- **The loop no longer re-exports the provider and tool contracts.** The
  single-agent loop used to publish a block of aliases so a caller could
  write `agent.Provider` or `agent.Tool` and never import the contract
  packages. Those rows live in `kernel/contract/llm` and
  `kernel/contract/toolapi`, and the tree now names them there and only
  there — one spelling of every row, in the whole repository. The loop's own
  API is unchanged: `agent.Run`, `agent.LoopConfig`, the tool selectors, the
  read-only tool memo, the steering and policy ports, the provider
  middleware and the structured-output helper all stay where they are, and
  no type changed identity — an alias and its target were always the same
  type. Every caller was repointed at the contract directly.

- **The roster's rows move to the contract layer.** The agent profile row (and
  the policies that hang off it, and the repair outcome) and the board's
  message row live in the contract layer now, because the tools that steer the
  roster are plugins and a plugin may only reach the contract and the
  platform. The roster and the board keep their names as aliases, so every
  existing caller is unchanged, and the profile's wire keys are pinned by a
  test — the Web UI, the SDK and the persisted files read them by name. A
  malformed roster payload now names the contract package in the decode
  error (`... of type agentapi.Profile` instead of `... of type
  roster.Profile`); the rejection itself is unchanged.

- **The overseer tool no longer reaches into the kernel.** The tool that lets
  an agent supervise the fleet used to hold the live kernel and open the board
  store itself. It cannot any more: a tool plugin may reach the contract and
  the platform layers and nothing else. The port it steers the fleet through
  now lives in the contract layer, the implementation that answers it lives in
  the app layer, and the daemon builds it and injects it. The tool keeps its
  name and its operations, and the daemon's behaviour is unchanged — the same
  guardian guards, the same fleet lock, the same repair engine, the same
  board.

- **Three tools name the artifact row where it lives.** The browser, the code
  executor and the fetch tool each reached into the artifacts module for one
  type — the artifact row — and nothing else. That row already lives in the
  contract layer; the module merely kept an alias of it. The tools now name
  the contract row directly, the module keeps its name, and every other
  caller is unchanged. The tools' answers are unchanged too, and their
  artifact records are now pinned to the contract row's wire, so a renamed
  field can no longer leave a tool reporting an empty value under a key
  nobody reads.

- **Two more tools name the agent profile where it lives.** The config tool
  and the schedule tool each reached into the agents module for one type — the
  agent profile — and nothing else. That row already lives in the contract
  layer; the module merely kept an alias of it. The tools now name the
  contract row directly, the module keeps its name, and every other caller is
  unchanged. The rule that answers "who manages this agent?" had been written
  twice — once in the schedule tool and once in the overseer's repair surface
  — and now has one home on the profile row, so the two surfaces cannot drift
  apart.

- **The standing order's row moves to the contract layer.** The tool that
  reports the daemon's own live state and the plugin that seeds and reconciles
  the autonomous fleet both reach into the standing module for its rows, and
  both are plugins — which may reach the contract and the platform layers and
  nothing else. The rows now live in the contract layer, the standing module
  keeps its names, and the store, the runner and every existing caller are
  unchanged. The standing order's wire is now pinned by a test, so a renamed
  field can no longer break the control plane, the Web UI and the persisted
  store silently.

- **The schedule entry's row moves to the contract layer.** The tool that
  reports the daemon's own live state and the plugin that seeds and reconciles
  the autonomous fleet both name the schedule entry, and both are plugins —
  which may reach the contract and the platform layers and nothing else. The
  row and its rules now live in the contract layer, the cadence module keeps
  its names, and the store, the engine, the CLI and every existing caller are
  unchanged. The schedule entry's wire is now pinned by a test, so a renamed
  field can no longer break the control plane, the Web UI and the persisted
  store silently.

- **The two trigger tools no longer reach into a module.** The schedule tool
  and the standing tool are plugins, so they may reach the contract and the
  platform layers and nothing else — yet the schedule tool held the cadence
  module's concrete store and the standing tool held the standing module's
  concrete store and the roster module's profile row. The schedule tool now
  takes the store as a port in the contract layer, the standing tool takes the
  profile lookup by injection and lists the orders through the kernel's own
  accessor, and both name the rows where they live. The tools' behaviour, their
  rows and their wire JSON are unchanged: the same schedules, the same standing
  orders, the same refusals — a retired, paused or managed agent is still
  refused with the same message and the same manager named. The three
  plugin-reach edges this removes are gone from the architecture ratchet, and
  the wiring is now measured against a live kernel, so a daemon that stops
  handing the tools what they need fails a test instead of the agent.

- **The board tool and the artifacts tool no longer reach into a module.** A
  plugin may reach the contract and the platform layers and nothing else, yet
  the board tool reached for the message row, the wildcard recipient and the
  store it drove — and it could open a store of its own — while the artifacts
  tool reached for the artifact row and the filter it queries with. The board
  tool now names the rows where they live and takes the store through the
  contract's port; the store of its own is gone, because two writer instances
  silently drop each other's messages. The artifacts tool now names the
  artifact row and the filter beside it. Nothing an operator or an agent can
  see changes: the same messages, the same broadcasts, the same files listed.
  One thing did change underneath, and it is worth knowing: the wildcard
  recipient's value was read by name — by the persisted board file, by the
  daemon's boot replay and by the SDK's mailbox filter — so it is now declared
  once, in the contract, and pinned by a test.

- **The MCP server's row moves to the contract layer.** The MCP tool and the
  marketplace that ships the builtin server packs both describe a registered
  MCP server, and both are plugins — so the description now lives in the
  contract layer, together with the rule that checks it, and the tool asks
  the kernel for the rows instead of naming the registry. The registry, the
  store that persists these rows, stays where it was.
  The registry's file format is unchanged, and that is now pinned by a test:
  the row's wire had never been measured, and it is the one row that is
  written to disk and read back by key — a renamed key would have lost the
  field in every existing registry file, silently.
  One thing an operator can see changes: a malformed MCP server payload is
  now reported as `mcpapi.Server` rather than `mcp.Server`.

- **The catalog's rows move to the contract layer.** The compatibility
  adapters turn a catalog row into a wire provider, and they are plugins — so
  the description of one provider and the models it serves now live in the
  contract layer, together with the rules that belong to them: which wire
  dialect a provider speaks, whether it has a native structured-output
  switch, the shape of a provider-scoped credential key, what a model can do
  and what an operator should be warned about, and the price conversion the
  billing reads. The catalog itself — the merge of the sources, the sync from
  models.dev, the store — stays where it was.
  The catalog's file format is unchanged, and that is now pinned by a test:
  the rows are fetched from models.dev and unmarshalled directly, so the field
  names belong to an upstream service, and a renamed one would have silently
  emptied every existing catalog file.

- **The introspector's rows move to the contract layer, and the code that
  gathers them to the app layer.** The introspect tool lets the agent read the
  daemon's own live state — the health overview and the reaper's fleet scan —
  and it is a plugin, so it may reach the contract and the platform layers and
  nothing else. The rows it publishes now live in the contract layer
  (`kernel/contract/introspectapi`), and the code that assembles them from the
  live kernel now lives in the app layer (`kernel/app/introspect`). The tool
  reads that state through the contract's port, and the daemon hands the
  adapter over instead of the tool building its own.
  Nothing an operator or an agent reads changes: the tool's wire is
  byte-identical, and it is now pinned by a test.
  One thing did change underneath, and it is worth knowing: the daemon's tool
  wiring is now assembled in one named place (`cmd/agezt/tooldeps.go`) and
  measured there — a wiring that nobody witnesses is a wiring that can be
  dropped silently, and the symptom would have been the introspect tool
  answering "not available on this daemon" on every live box.

- **The skill's rows move to the contract layer.** The skill tool — the agent's
  self-modification primitive, which authors, promotes and retires its own
  reusable procedures — is a plugin, so the description of a skill, its
  lifecycle state and the input that authors one now live in the contract
  layer (`kernel/contract/skillapi`), together with the rules that belong to
  them: which lifecycle transitions are legal, which state a promotion lands
  on, and whether a skill is in the retrieval pool. The tool drives the
  contract's ports and the daemon hands the implementations over; the Forge,
  the store and the on-disk bundles stay in the skills module.
  The skill file's format is unchanged, and that is now pinned by a test: a
  skill is written to `skills.json` and read back by key, so a renamed field
  would have silently dropped it.

- **The marketplace's built-in catalogue reads the embedded bundles through the
  contract's port.** The built-in "Official" catalogue — the packs built from
  the skill bundles baked into the binary — is a plugin, so it may only name
  the contract and the platform layers. The SKILL.md parser it reads them
  with is pure and now lives in the contract layer, next to the skill rows;
  the module keeps its name as a delegation, so the `agt skill import` CLI
  and the marketplace cannot drift apart. The embedded bytes stay in the
  skills module, and the daemon hands them to the catalogue through a port.
  The catalogue's behaviour is unchanged — a bundle that cannot be read, or
  whose SKILL.md does not parse, is still skipped rather than fatal — and the
  daemon's own wiring is now measured: the catalogue the daemon serves must
  not be empty.

- **The guardian seeder's two reaches become one port.** The guardians are
  the daemon's internal fleet — the health responder, the trust-ceiling
  sweeper and the rest — and the seeder that plants and reconciles them is a
  plugin. It reached into two places: it carried a `kernelHost` adapter
  **inside itself**, holding the live `*runtime.Kernel`, and it named the
  roster module for two rows that are **aliases of the contract's own rows**
  (`agentapi.Profile` and `agentapi.NoisePolicy`).
  The seeder's port now lives in the contract layer
  (`kernel/contract/guardianapi`) with the eleven methods the fleet needs
  across the roster, the standing orders and the schedules; the adapter that
  answers it lives in the app layer (`kernel/app/guardians`); and the plugin
  keeps no implementation at all.
  A **nil host is refused** rather than called into: a daemon that handed
  over nothing hears that the fleet was not seeded instead of panicking on
  the first read.
  The guardians' quiet defaults — silent on success, no memory writes — are
  the operator's contract, and they are now asserted.

- **The tool registry moved to the contract layer.** The registry the built-in
  tools register into now lives where a plugin may name it: its rows and its
  own functions are the contract's, and the last plugin-to-module reach is
  gone. The forge's pre-Open wiring is unchanged in what it does — the daemon
  still installs the script runner before the kernel opens — but the adapter
  that carries it moved to the composition root, which is where the daemon's
  configuration lives.

- **The live kernel leaves the tool registry.** The registry's last row a
  plugin could not name — the live kernel itself — is gone. The forge's
  runner became a contract port, the Verifier's code executor a plain closure
  over the contract's own runner, and the artifact bytes another closure; the
  approval verdict the forge's port carries moved to the contract layer as an
  alias, so every one of its existing callers keeps compiling unchanged.

- **The warden, bus and journal rows become contract's ports.** The last three
  platform rows the registry carried were the ones a plugin could never name:
  the isolation engine, the event bus and the journal. Their rows now live in
  the contract layer — the sandbox's profile, limits, request and result, the
  event's kind and spec, and the journal's read projection — and the platform
  packages keep their own names as aliases, so there is one row and one
  spelling of it. The daemon hands the tools a publish port and a read port
  instead of the live objects, and the two ports keep the nil rule: a daemon
  without a bus or a journal hands over nothing at all.

- **The schedule and skill rows become contract's ports.** The ports the
  schedule and skill tools need were already in the contract layer, but the
  specs reached them through the live kernel — so the registry's row had to
  be the live kernel, and the row's type was a module's. The registry now
  carries three rows instead, all of them existing contract ports, and the
  daemon supplies them nil-safely.

- **The MCP and standing hosts become the contract's ports.** The MCP tool
  and the standing-orders tool each drove the daemon's registry and orders
  through a port they declared themselves — the right shape, but in the wrong
  layer: the tool's package is a plugin, and a module may not name a
  plugin's type, so the registry had to carry the live kernel instead of the
  runner. The two ports now live in the contract layer and the tools keep
  their names as aliases. The roster lookup the standing tool needs arrives
  as a plain closure — a function value names no type at all, so it can cross
  the layer line where a roster type could not.

- **The workflow and workboard runners become the contract's ports.** The
  workflow and workboard tools each drove the daemon's library and board
  through a runner interface they declared themselves — the right shape, but
  in the wrong layer: the tool's package is a plugin, and a module may not
  name a plugin's type, so the registry had to carry the live kernel instead
  of the runner. The two ports now live in the contract layer and the tools
  keep their names as aliases, so every caller and every fake is unchanged.
  The registry carries one row per port and the daemon supplies both under
  the same nil-port rule the other ports follow.

- **The reasoning runners become the contract's ports.** The council,
  conductor and research tools each drove the daemon's reasoning surface
  through a runner interface they declared themselves — the right shape, but
  in the wrong layer: the tool's package is a plugin, and a module may not
  name a plugin's type, so the registry had to carry the live kernel instead
  of the runner. The three runners now live in the contract layer, one verb
  each, and the tools keep their names as aliases, so every caller and every
  fake is unchanged. The registry carries one reasoning port and the daemon
  supplies it under the same nil-port rule the other ports follow.

- **The registry's two module dependencies become contract's ports.** The tool
  registry's dependency rows — the ones the daemon hands to the tools — named
  two other modules' concrete types: the artifact index and the board store.
  The registry never called a method on either of them; it carried them.
  A row is not an implementation, so the artifact index now has its port in
  the contract layer (four verbs over the contract's own rows), and the board
  store's port — which already existed — is what the registry names.
  The change had one trap worth naming: the rows were concrete pointers, so
  "no board" meant a nil pointer; as ports, a nil pointer would have looked
  present to the tool, which would have crashed on the first post instead of
  reporting that the board is unavailable. The daemon now hands over a nil
  port, and both ends of that rule are measured.

- **The registry's pre-Open phase becomes a contract's port.** The tool
  registry's pre-Open hook — the one moment before the kernel opens where a
  tool may still change the daemon's configuration — took the daemon's live
  configuration type as its parameter, so every tool that used it had to name
  the runtime. The `code_exec` tool needed exactly one verb there: install
  the script runner the script-tool forge executes forged tools through.
  That verb now lives in the contract layer, as a port with exactly one
  method, and the built-in tools plugin no longer names the runtime at all.
  The registry — the one place that knows both the contract and the daemon —
  wraps the daemon's configuration and hands the port over.
  The shape of the reach is pinned (one method, one verb, the runner's
  signature argument by argument) and the wiring is measured against the built
  instance: after the pre-Open phase the runner is the tool that was built, and
  a tool that was gated off installs nothing.

- **The plugin host's reach becomes a contract's rows and a spawn port.** The
  built-in tools plugin hosts out-of-process plugins and named the module
  that owns the child process. The operator's plugin declarations (the
  plugins, their binary pins and their tool allowlists) are pure rows with
  pure parsers, so they now live in the contract layer; the spawn itself
  goes through the contract's port, and the daemon hands the implementation
  over.
  The rules that moved with the rows (a malformed pin or a duplicate prefix
  is refused) and the rules that stayed with the host (the binary's digest
  is checked against the operator's pin, the child's environment is the
  scrubbed base plus exactly the granted variables) are both still measured
  where they live.

- **The channel factory layer moves down to the platform layer.** The seam
  between the daemon and the channel plugins — where each channel *kind*
  registers a `Factory` and the daemon walks the manifest registry calling
  `BuildKind` per kind — was classified as a module, so the built-in
  channels plugin could not name it without an allowlist entry. It was
  never a module's business: it depends only on the contract and platform
  layers and it is the wiring between the daemon and the plugins that build
  their transports against it.
  It now lives in the platform layer (`kernel/platform/channelwire`), where
  a plugin may reach it — the plugin-reach edge and its stale allowlist
  entry are both gone.
  No behaviour changed: the registration, the lookup, the built instances
  and the brief sink on each instance are as they were.

- **The ACP bridge's two reaches become a platform client and a port.** The
  **acp_agent** tool — the bridge that delegates a task to an *external* agent
  that speaks the Agent Client Protocol — is a plugin, and it reached into two
  places that were two different mistakes: it named the **ACP protocol
  client**, which lived in the daemon's ACP **server** package (the inbound
  adapter an IDE drives), and it named the **catalogue** of installed ACP
  agents, which is a module's business.
  The client is protocol infrastructure with no domain knowledge, so it moved
  down to the platform layer (`kernel/platform/acpclient`), where a plugin
  may reach it; the catalogue now answers through the contract's **port**
  (`kernel/contract/acpapi`), and the daemon hands the port over at the
  composition root.
  The catalogue's slug-only resolution rule — the one that keeps a
  prompt-injected selector from becoming a shell line — travels with the
  port, and it is now measured at the port and at the tool.

- **The briefing rows move to the contract layer.** The **pulse** engine
  composes the brief — the message the daemon pushes at the operator when
  something is worth saying — and the surfaces that deliver it (the daemon
  log, the Telegram chat, the Slack channel, the push surface, the webhook)
  are the built-in channels, which are a plugin. The plugin reached into the
  pulse **module** for exactly one thing: the row.
  The brief, its **disposition** and its five values, the sink port and the
  three sink implementations now live in the contract layer
  (`kernel/contract/pulseapi`); the pulse module keeps every name as an
  alias, so there is one row and one spelling of it, and the composition
  stays behind in the module.
  The **channel factory layer** named the pulse module for the same row and
  now names the contract, which closed a second edge and kept `kernel/agent`
  out of that layer's transitive dependencies.
  The brief's JSON keys are a contract with every consumer outside the
  package — the CLI, the Web UI and the chat surfaces — and they are now
  pinned key for key, as are the five dispositions and the format the
  operator reads.
  A sink with **no writer** is a no-op rather than a panic, and a **multi
  sink** keeps delivering to every sink when one fails: a Telegram outage
  must not suppress the daemon log line.

- **The config tool's reach into the runtime becomes a port.** The `config`
  tool — the agent's window into the Config Center, which reads and writes the
  settings the daemon, the `agt config` CLI and the HTTP routes share, and
  which can write a setting **live** (rebuilding the provider in place) or
  **agent-scoped** (on one agent's profile) — is a plugin, so it may not hold
  the daemon's implementation. It reached for exactly three things: the
  roster's profile edit, the provider rebuild, and the run's own config
  overrides. The port now lives in the contract layer
  (`kernel/contract/configapi`) with those three methods and nothing else; the
  adapter that answers it lives in the app layer (`kernel/app/configtool`),
  because answering it needs the live kernel and the app layer is the only
  layer that may see it; and the daemon hands the port over at the composition
  root.
  The reload answers **the error only** — the catalogue the reload produced is
  the daemon's business, and a plugin may not name the catalog module.
  A daemon with no kernel hands over a **nil** port, not a port wrapping a nil
  implementation, and the tool degrades instead of dereferencing nothing: no
  daemon means no agent overrides, and an agent-scoped write without a daemon
  says so.
  One behaviour changed and is worth naming: the run's overrides used to be
  read by a package-level function, so a tool built without a daemon still
  saw them; they now arrive through the port, so a daemon-less tool sees
  none. In the daemon nothing changes.

- **The workboard chain moves to the contract layer.** The `workboard` tool — the
  agent-facing durable typed task queue, which lists, shows, creates, claims,
  heartbeats, comments, blocks, fails with a retry policy, completes, archives,
  links and declares dependencies — is a plugin, so the description of one task
  and everything that hangs off it now live in the contract layer. The chain
  moves **as a whole**, because a task carries its acceptance criteria, a
  criterion carries a proof, and a proof carries the verdict the completion
  judge reached: so the rows live in `kernel/contract/workboardapi`,
  `kernel/contract/proofapi` (moved with `git mv`, so the history follows the
  rows) and `kernel/contract/assureapi`. The rules travel with them — the
  status rule is pure, so it belongs where the row is, and the module keeps it
  as a one-line delegation — while the assurance **loop** stays in the module:
  it is the implementation.
  The tool's read path changes shape: the task store used to be reached
  through the kernel (`k.Workboard()`, a concrete implementation a plugin
  should never hold) and now arrives as the contract's port
  (`workboardapi.Store`), handed over by the daemon.
  The stored file's format is unchanged, and that is now pinned by a test: a
  task is written to `workboard.json` and read back by the CLI, the console,
  the Web UI and the tool, so a renamed field would have silently dropped it.
  The eight lifecycle values are pinned too — a renamed state would orphan
  every stored task.
  One real defect surfaced while measuring: `StatusOrder` documented `-1` for a
  status the board does not know and returned `0`, which is triage's place, so
  an unknown status would have sorted as the first lane. The implementation now
  honours the documented contract.

- **The data-lake rows move to the contract layer.** The `db` tool — the
  agent's database, which creates collections, writes records and queries
  them, and which the console and the Web UI read the same lake through — is
  a plugin, so the description of one collection, one record, the query, the
  listing's summary and the three refusals the lake answers with now live in
  the contract layer (`kernel/contract/datalakeapi`). The tool's own store
  interface is replaced by the contract's port — one port, one spelling — and
  the module keeps its names as aliases; the lake, its persistence and the
  built-in collection gallery stay in the module: they are the implementation.
  The registry stops holding the lake by its concrete type too: the lake
  arrives as the contract's port.
  The stored file's format is unchanged, and that is now pinned by a test: a
  collection and its records are written to `datalake/<coll>/` and read
  back, so a renamed field would have silently dropped it.

- **The workflow rows move to the contract layer.** The `workflow` tool — the
  agent's automation primitive, which authors durable, named, acyclic graphs
  of typed nodes and runs them — is a plugin, so the description of one
  workflow, its typed nodes, the edges that wire them, the trigger
  configuration that starts it, the per-node config payloads and the outcome
  of a run now live in the contract layer (`kernel/contract/workflowapi`).
  The rule travels with the rows: the graph rule — exactly one trigger,
  known node types, edges that resolve, legal ports, per-type configs, an
  acyclic graph — is pure, and it is the rule the whole daemon enforces. The
  rule's own tests moved with it. The module keeps its names as aliases and
  its rule as a delegation; the store, the engine, the trigger runner and
  the templates stay in the module: they are the implementation.
  The tool's read path changes shape: the workflow library used to be
  reached through the kernel — a concrete implementation a plugin should
  never hold — and it now arrives through the contract's port, handed over by
  the daemon. The outcome the tool reports is a row of the contract too, so
  the plugin no longer names the kernel either.
  The stored file's format is unchanged, and that is now pinned by a test: a
  workflow is written to `workflows.json` and read back by key, so a renamed
  field would have silently dropped it — and a renamed node type would have
  orphaned every stored graph that uses it.

- **The script-tool rows move to the contract layer.** The `tool_forge` tool — the
  agent's self-tooling primitive, which drafts a script, tests it in the
  code-exec sandbox and, once the operator promotes it, becomes a tool every run
  can call — is a plugin, so the description of one script tool, its lifecycle
  state and the rule that decides whether it may be drafted now live in the
  contract layer (`kernel/contract/toolforgeapi`). The rule travels with the
  row: the name pattern, the language pattern and the three size limits are
  pure, and they are the rule the whole daemon enforces. The module keeps its
  names as aliases and its rule as a delegation, so there is one row and one
  spelling of it.
  The tool's read path changes shape: the script-tool store used to be reached
  through the kernel — a concrete implementation a plugin should never hold —
  and it now arrives through the contract's port, handed over by the daemon.
  The store, the lifecycle transitions and the on-disk persistence stay in the
  extensions module: they are the implementation.
  The stored file's format is unchanged, and that is now pinned by a test: a
  script tool is written to `scripttools.json` and read back by key, so a
  renamed field would have silently dropped it — and a renamed lifecycle state
  would have orphaned every stored tool.
  One message did change underneath, and it is worth knowing: the native
  `toolforge_draft` / `toolforge_edit` operations name the type they failed to
  decode, and that type is now the contract's row — so the message reads
  `toolforgeapi.ScriptTool` where it used to read `toolforge.ScriptTool`. The
  refusal is the same.

- **The marketplace's rows move to the contract layer.** The built-in
  "Official" catalogue is a plugin, so the description of one installable
  pack — the skills and MCP servers it carries, the catalogue row a
  marketplace lists it under — now lives in the contract layer
  (`kernel/contract/marketapi`), together with the rules that belong to it:
  what makes a pack valid, what its canonical bytes and content hash are,
  how two versions are ordered, and how a carried skill is summarised. The
  catalogue's port moves with it, so the built-in catalogue implements the
  contract rather than naming the market module. The manager, the store and
  the syncer stay where they were.
  A pack is signed, hashed and published, so its wire is a contract with
  every published pack and every signature ever made. That wire had never
  been measured; it is now pinned key for key, and the rules that decide what
  may be installed are measured one by one.

- **The council, the conductor and the research tools no longer reach into the
  kernel for a type.** The rows the reasoning module produces — a consensus,
  a transcript, a cited report — move to the contract layer
  (`kernel/contract/reasoningapi`), because the agent-facing tools that show
  them are plugins and a plugin may only reach the contract and the platform
  layers. The module re-exports the rows as aliases, so the host's public
  names and the module's surface do not move, and the module, the host and the
  tools now speak one type. The tools' behaviour, their rows and their wire
  JSON are unchanged; the three plugin-reach edges this removes are gone from
  the architecture ratchet.

- **The provider bootstrap engine has a home in the providers module.** The
  daemon's provider selection, alternate registration and hot reload move out
  of the `providerboot` plugin into `kernel/modules/providers/boot`. The wire
  adapters they drive — the OpenAI-compatible family, the offline demo
  provider, the ChatGPT Responses backend — and the middleware stack now
  arrive through the module's new `api.Ports`, which the composition root
  binds; the module itself reaches no plugin. The daemon's behaviour is
  unchanged: the same selection rules, the same registration order, the same
  live down-route eligibility set and the same middleware stack on the boot
  and the reload path alike. A wiring that is missing an adapter is now a
  loud startup error instead of a silent unwrapped provider.

- **The provider middleware stack is built in the agent runtime.** The
  environment-driven stack (`AGEZT_GEN_TEMPERATURE`, `AGEZT_EXTRACT_REASONING`,
  `AGEZT_SIMULATE_STREAMING`) is now `agent.MiddlewareFromEnv`, next to the
  middlewares it builds; the provider boot engine asks for it through its
  port instead of importing the agent runtime. The knobs and their meaning
  are unchanged.

- **Chat history summaries use a typed application operation.** The briefing
  call, its routing, input cap and errors are unchanged; it stays live, audited
  and operator-only. Already-canceled requests now stop before any audit or
  provider call.

- **The Council of Elders' panel and the Conductor use typed application
  operations.** Convening the panel and running the Conductor keep their
  trimmed question and task, their lenient rounds and plan flag, the client's
  own plain correlation id and the legacy answer shapes; both stay live,
  operator-only and audited, so a disconnected client still cancels the model
  calls. The panel keeps its Web UI route, and the Conductor keeps none, as
  before. Already-canceled requests now stop before any audit or model call.

- **The deep-research harness uses a typed application operation.** The cited
  report keeps its trimmed question, its lenient caps, the verification pass
  that only an explicit false turns off, the client's own plain correlation id
  and its legacy answer shapes; it stays live, operator-only and audited, so a
  disconnected client still cancels the model-heavy run. The report keeps
  citing its sources without their bodies, as before. Already-canceled
  requests now stop before any audit or model call.

- **Plan generation and refinement use typed application operations.**
  Generating a plan from an intent and revising an existing one keep their
  required arguments and their two messages, the model override, the plan JSON
  and the node count; both stay live, operator-only and audited, so a
  disconnected client still cancels the model call. Already-canceled requests
  now stop before any audit or model call.

- **Plan execution uses a typed application operation.** The submitted plan
  keeps its required JSON string, its parse error, its empty-plan and
  unknown-node refusals, the plan id it is named after, the events it streams
  and the node outputs it answers with; it stays operator-only and audited,
  and a plan keeps running when the client goes away, as before.

- **Running an agent uses a typed application operation.** A run keeps its
  required intent, its strict argument contract — a mistyped flag is still a
  usage error, so a `dry_run` sent as the string `"true"` still refuses
  instead of running the command the operator meant to preview — the whole
  agent profile it binds, the vision admission, the system, timeout, tool and
  cost overrides, the execution profiles, the remote delegation and the
  terminal answer with the run's own iters, spend and model. A dry run still
  answers with the resolved plan and spends nothing, and a run still cancels
  itself when the operator's client goes away. It stays tenant-routed and
  audited, and it keeps streaming the run's own events.

- **The agent list's live status is collected by the application layer.** The
  live run count, the last activity, the last autonomy runbook, the mailbox
  wakes, the policy denials and the routing and retry pressure keep their
  fields, their values and the single journal walk that fills them; the
  terminal precedence of a run now lives with the run row it describes, so the
  roster status and the run views cannot disagree about what a finished run
  is.

- **The agent list's wake, escalation, repair and health views are collected by
  the application layer.** The schedules and standing orders that wake an
  agent, the board's open help requests, the doctor's repair summaries and the
  reaper's health picture keep their fields and their values; the repair
  summaries now share the single journal walk with the rest of the status
  collection, and the repair cooldown has one reader, so the agent list and
  the repair status command cannot disagree about when a repair becomes
  eligible again.

- **The operator wake and repair launches are owned by the application
  layer.** A woken agent still retries exactly when its profile asks for it,
  still runs under its own cost ceiling and still reports its answer, its
  error and its incident lineage in the same `agent.wake` and `agent.repair`
  events; a governed repair that panics is still caught and journaled as a
  failed repair instead of taking the daemon down.

- **The operator resolution reads its incident state from the application
  layer.** The exhausted routing chain and the applied force generation are
  found with the same rules as before — the same subjects, phases, task types
  and incident lineage — so a force-chain resolution still may not repeat an
  exhausted chain, and still supersedes the generation before it.

- **The agent teardown is orchestrated by the application layer.** Removing
  or retiring an agent still removes or pauses exactly the standing orders
  and schedules that belong to it, still leaves another agent's alone, still
  retires the sub-agents that are not already retired and still counts only
  what the store actually had.

- **The agent teardown's state cleanup is owned by the application layer.**
  Removing an agent still forgets exactly its own memory records and the
  shared records it authored, still archives exactly its skills, still deletes
  exactly its config entries and still prunes its access references from the
  entries that stay — and a workspace outside the workspace root is still
  refused.

- **The impact preview's labels are derived by the application layer.** The
  schedules, memory records, skills, config entries, workflow nodes and board
  messages that belong to an agent are still listed with the same labels, in
  the same order, and the sub-agent tree is still the same tree.

- **An agent's workspace is still described the same way.** The impact
  preview still shows the workspace path with its file and byte counts, and a
  path outside the workspace root still has no description.

- **The run rows are folded by the application layer.** The list, the stats
  and the show still describe the same runs: the intent, the agent, the start
  time, the phase, the iters, the cost, the model, the answer excerpt, the
  parent link, the failure reason and the terminal status are unchanged, a
  budget event for an unknown run still conjures nothing, and the answer
  excerpt is still a single collapsed line of at most 80 runes.

- **The remote run mirror is decided by the application layer.** A delegated
  run still mirrors its peer's event metadata the same way, still mirrors the
  redacted payloads only in the redacted mode, still mirrors the peer's
  artifact descriptions and never their bytes, and still says why when the
  peer could not be reached — naming the peer and the correlation whenever
  they are known.

- **The operation audit keeps one argument policy.** A journaled command
  still redacts an argument whose name says it is a secret, still bounds a
  long value, still reduces a nested value to its shape and still journals
  nothing for an empty argument set — and the native and the typed command
  paths now apply the same policy instead of two copies of it.

- **The schedule firings and the tenant summary read the same run rows as
  the runs view.** A firing still reports its run's outcome, duration, spend,
  failure reason and answer preview, and a tenant still reports its run
  counts, spend and last activity — they are now computed from one shared
  definition of a run instead of three.

- **The routing view's agents and the budget view's snapshot are built by
  the application.** The routing view still lists every agent's handle,
  model and fallback chain, and the budget view still reports the day's
  spend, its ceiling, the strict-pricing flag and each per-task cap — the
  application now owns what those rows contain.

- **A warden execution profile is resolved in one place.** A direct run and
  a dispatched seat now resolve the warden-family profile the same way and
  refuse the same way. The dispatched seat's two refusals now read exactly
  like the direct run's — they name the profile and, for the container
  backend, say how to start it; the policy refusal and the "direct runs
  only" refusal are unchanged.

- **The council's panel and the plugin manifest have one row type.** The seat
  and model of a council member and the six fields of a plugin's manifest
  entry are declared once, in the contract layer, and the host and the
  application name that same declaration — the host no longer copies the
  fields of every row it hands over, and the two sides cannot drift apart.
  Nothing operator-visible changes: the wire shapes, the plugin rows' order,
  the manifest's defensive copies and the empty-panel answer are the same.

- **The remote execution backends are named in one place.** The run path, the
  dispatched seat, the `code_exec` tool and the profile inventory now agree on
  which profiles are remote (ssh, k8s, modal, daytona, remote-agezt) and on
  how each one is spelled, so a new remote backend cannot be added in one
  place and forgotten in another. The behaviour is unchanged: a direct run
  still resolves a remote backend (and still refuses it with its own message
  when the backend is not active), a dispatched seat still refuses every
  remote backend, and the `code_exec` tool still exports a remote run's
  artifacts from the local root.

- **A peer daemon and its reader share one description of the rows they
  exchange.** The metadata a peer serves for an artifact and the events it
  serves for a run are now declared once, so the daemon that answers and the
  daemon that reads cannot drift apart, and a field can no longer be dropped
  on the way. Nothing on the wire changes: the same keys, the same values,
  the same bounds and the same rules about what a payload may do.

- **A stored artifact and the one a peer serves are the same row.** The
  metadata the daemon stores for an artifact, the metadata it serves over the
  API and the metadata the CLI reads from a peer are now one declaration, so
  the daemon no longer copies an artifact's fields on the way out. The stored
  files and the API's answers are unchanged: the same keys, the same values,
  the same omissions.

- **A council's opinion, a tenant's listing row and the delegation ceilings
  are each one row.** The panel's position in one round, the tenant registry's
  listing snapshot and the active delegation ceilings were each declared twice
  — once where they are produced and once where they are published — and each
  copy was filled in field by field. They are now declared once, so the
  council's answer, the tenant listing, the status row and the introspection
  tool publish the host's rows as they are. Nothing on the wire changes: the
  same keys, in the same order, with the same omissions and the same values.

- **The reaper's findings are one row each.** Every finding the reaper
  publishes — the dead, degraded, misconfigured, retry-pressure,
  routing-pressure, forced and unstable rows — was described twice: once where
  the runtime finds it and once where the daemon publishes it, and the copy was
  filled in field by field. They are now declared once, and the daemon's scan
  publishes the findings as they are. The scan's answers are unchanged: the
  same keys, in the same order, with the same values, the unset lists still
  empty and an empty finding still an empty list.

- **The execution profile's rows are one row each.** The profile, the health
  check, the secret policy, the inventory and the health report were declared
  twice — once where the daemon builds them and once where it publishes them —
  and the published copy was filled in field by field. They are now declared
  once, and the daemon publishes them as they are. The answers are unchanged:
  the same keys, in the same order, with the same values, the unset lists still
  empty and the secret policy still last.

- **The council, the conductor and the research harness are a module.** They
  were three features of the composition root — `*runtime.Kernel` methods
  (`k.Council`, `k.Conduct`, `k.Research`) spread over ten files in
  `kernel/runtime`, reaching into the kernel's own fields for the provider, the
  default panel, the web-grounding flag, the completion funnel, the tool
  registry, the event bus and the sandbox. They now live in
  `kernel/modules/reasoning` and the module is **stateless**: everything it
  needs arrives through explicit ports, so every call keeps the host's policy
  checks, its audit arc and its spend attribution. The daemon's public names
  stay, as aliases of the module's rows, and the three calls delegate to the
  service the daemon injects at boot — the primary kernel and every tenant
  kernel.

  Nothing observable changes: the same error texts, the same event subjects
  and kinds, the same token budgets, the same audit arcs (the council's web
  grounding still runs through the shared invoker with its approval and its
  unique call id; the conductor's verifier still runs its code through the
  host's governed path, so a refusal still reports `Ran=false` and no
  invocation) and the same answers on the wire.

- **The knowledge module has a home, and a profile facet no longer
  duplicates.** The memory store, the world model and the taste store were
  already a module — the layer map named them as one — but they sat at the top
  of `kernel/` instead of in the module tree; they now live in
  `kernel/modules/knowledge`. Nothing about them changes: the same packages,
  the same API, the same records on disk, the same events and the same
  injection into a run.

  A profile facet, though, was not always one record. A memory record's
  identity is its content, so a facet whose synthesized wording changed was
  written under a new id while the previous version stayed active — and the
  operator got two conflicting versions of the same facet injected into every
  run. A facet now replaces its predecessor instead of joining it, and the
  replaced record keeps its audit trail.

- **The skills module has a home, and a quarantined built-in stays
  quarantined.** The Forge was already a module — the layer map named it as
  one — but it sat at the top of `kernel/` instead of in the module tree; it
  now lives in `kernel/modules/skills`. The 16 embedded agentskills.io bundles
  were a plugin (`plugins/builtinskills`); they are now the module's own, and
  the seeding lives with them. Nothing else about them changes: the same
  bundles, the same bytes, the same records, the same events.

  The seeding promoted every built-in to active on every boot — and a
  quarantined skill can legally be promoted back — so a built-in the operator
  pulled out of production came straight back into the retrieval pool on the
  next boot. The seeding now makes the built-ins *available* without re-opening
  a lifecycle decision: a quarantined or archived built-in stays where it is,
  and the boot report says which status it was left in.

- **The artifacts module has a home, and the collector stops deleting bytes the
  journal still names.** The blob store and the Personal Data Lake were already
  a module; they now live in `kernel/modules/artifacts`, and nothing else about
  them changes — the same records, the same bytes, the same collections.

  The artifact collector, though, had a way to lose data. A tool output too
  large to inline is stored as a blob and the journaled `tool.result` points
  at it; the collector deleted the blob whenever no other index entry
  referenced it, never looking at the journal. So collecting stale artifacts
  could delete a run's output while the journal still claimed the bytes were
  there, and fetching them by their reference failed. The collector now asks
  the journal which blobs it still names and leaves those alone; deleting such
  an artifact by hand is refused, with the reason spelled out.

- **The board module has a home, and a write that failed is not on the board.**
  The shared message board now lives in `kernel/modules/board`; nothing else
  about it changes.

  It had a way to lose a message, though: the store added the message to its
  in-memory list and saved afterwards, so when the save failed the message
  stayed on the board — the caller had been told the post did not happen, and
  the next successful write put it on disk. At the cap, the same failed write
  also dropped the oldest message. The board now writes first and remembers
  only what was written: a failed write changes nothing.

- **The work module has a home, and a seat pinned to "container" is routed.**
  The task queue, the objectives, the proof, the assurance verdicts and the
  execution seats now live in `kernel/modules/work`; nothing else about them
  changes.

  A seat pinned to the `container` isolation surface was quietly ignored,
  though: a seat names the *surface*, a run profile names the *implementation*
  that provides it ("docker"), and the seat's value was handed to the profile
  resolver as if it were a profile — where it was refused, so the task ran with
  the agent's own isolation instead of the seat's. The two are now translated
  where they meet.

- **The workflows module has a home, and a trigger says why it fired.**
  The workflow store, schema, validation, templating, template gallery and
  trigger runner now live in `kernel/modules/workflows/workflow`, together with
  the engine that used to sit in the composition root (`kernel/runtime`'s
  `workflowrun*`, `workflowdraft` and `workflowtestnode`). Nothing else about
  them changes: the same events, the same store file, the same node types, the
  same reliability semantics, the same errors.

  The engine holds no provider, no tool registry, no bus and no sandbox of its
  own any more — every capability arrives through explicit ports, so a run
  keeps the host's policy gates, its audit arc and its spend attribution.

  A workflow fired by the cron or event trigger was journalled as
  `source:"manual"`, though: the trigger runner is the only place that knows
  what fired a workflow and it said only a human label, so the run carried no
  wake context and the provenance fell back to "manual" — every automatic run
  in the journal looked like a human had pressed the button. The runner now
  hands the host what fired it, and a cron fire is journalled as
  `source:"cron"`, an event fire as `source:"event"` with the matched subject.
  A run nobody triggered is still `"manual"`.

- **The providers module's first half: the catalog and the ChatGPT auth have
  a home.** The live provider/model registry and the "Sign in with ChatGPT"
  OAuth token manager now live in `kernel/modules/providers`; nothing else
  about them changes.

  Their names, their exported APIs, their stores, their prices and their wire
  are unchanged — only their address is. The module's name does not change, so
  every edge keeps its shape and only its path changes: the architecture
  ratchet stays where it was, and the eight allowlist entries moved with their
  edges. The two hand-written layer rules are gone — the placement is derived
  now.

  Four tests were added on the packages' critical paths: a provider that needs
  credentials with no way to look one up is refused instead of crashing, a
  stored refresh token with no access token fetches one instead of returning
  empty, a token near expiry with no refresh token does not burn a provider
  round trip that cannot succeed, and a sign-out removes the secret from the
  vault — not only from the manager's memory.

- **The extensions module has a home.** The MCP client and registry, the
  out-of-process plugin host, the script-tool forge, the host CLI tool
  inventory and the ACP agent discovery now live in
  `kernel/modules/extensions`; nothing else about them changes.

  The five packages were already one module, but they sat at the top of
  `kernel/`, outside the `kernel/modules/` tree the migration establishes as
  the target home of the bounded contexts. Their names, their exported APIs,
  their stores, their protocol, their recipes and their wire are unchanged —
  only their address is.

  The module's name does not change, so every edge keeps its shape and only its
  path changes: the architecture ratchet stays where it was, and the nine
  allowlist entries moved with their edges. The five hand-written layer rules
  are gone — the placement is derived now.

- **The reaper has a home, and the module has a door.** The fleet's read-only
  health scan moved out of `kernel/runtime` into the agents module
  (`kernel/modules/agents/reaper`), and the findings it publishes are declared
  once, in the module's vocabulary (`kernel/modules/agents/api`).

  The scan's answers do not change: the same dead, degraded, misconfigured,
  retry-pressure, routing-pressure, forced-probation and unstable findings, the
  same stale-artifact totals, the same wire JSON and the same env knobs. What
  changes is where the facts come from. The module holds no kernel of its own,
  so the journal, the fleet, the runtime-override validation, the artifact
  index, the governor's live model chains and the trigger bindings all arrive
  through the host's ports — and the host's own runtime-config validation stays
  the one the doctor uses, so the doctor and the reaper cannot disagree about
  what a valid override is.

  The kernel cannot import a module's implementation (a module may import
  another module's api package and nothing else), so the daemon builds the
  scanner over the kernel's own ports and injects it — exactly as it already
  does for the reasoning module. A kernel whose composition root forgot the
  wiring answers with an empty report instead of a scan.

- **The agents module has a home, and a guardian's lowered ceiling survives the
  boot.** The durable agent identity (roster) and the auto-repair coordinator
  (selfrepair) now live in `kernel/modules/agents`; nothing else about them
  changes.

  A guardian's built-in spend ceiling ($5/run, $10/day) was assigned outright
  on every boot, so an operator who tightened a guardian's budget had it
  silently raised back — the daemon undid the operator's own policy. The
  built-in caps are now ceilings: a cap above the maximum is clamped down, an
  unset one is filled, and a ceiling the operator lowered is left alone.

  The control plane and the self-repair coordinator no longer import the
  overseer tool: the outcome of one agent repair belongs to the module, and
  the repair source itself is injected by the daemon.

- **File Manager mutations and snapshot restores use typed application
  operations.** They keep their policy checks, audit arc, call identity and
  domain `error_code` values, and stay operator-only. Typed operations can now
  report a domain error code. Already-canceled requests now stop before any
  audit or filesystem effect.

- **The node registry uses a typed application operation.** It still lists
  the local daemon and each configured peer with its probed reachability,
  never reports peer tokens and stays operator-only. Already-canceled requests
  now stop before any probe.

- **Chat suggestions use a typed application operation.** The chips still
  lead with the agent's memory, fill from the recently used tools, keep each
  chip's field order and stay operator-only. Already-canceled requests now stop
  before any read.

- **The Conductor's role preview uses a typed application operation.** It
  still assigns the default panel's models round-robin to the thinker, worker
  and verifier and stays operator-only. Already-canceled requests now stop
  before any read.

- **Reflection passes use typed application operations.** Triggering a pass
  and reading the latest report keep their correlation, report shape and
  errors; both stay operator-only and triggering is still audited.
  Already-canceled requests now stop before any pass or read.

- **The Council of Elders' default membership uses typed application
  operations.** Viewing and replacing the panel keep their entry checks, seat
  ordering and naming, persistence, live apply, unknown-model warnings and
  errors; both stay operator-only and edits are still audited. Already-canceled
  requests now stop before any read, audit or change.

- **Workboard execution seats use typed application operations.** Listing,
  creating and deleting seats keep their argument handling, the store's
  validation and every error; all stay operator-only and edits are still
  audited. Already-canceled requests now stop before any read, audit or change.

- **The default identity and the chat prompt library use typed application
  operations.** Viewing and editing the daemon's default system instructions
  and the saved prompt library keep their text handling, caps, persistence,
  live apply and errors; both stay operator-only and edits are still audited.
  Already-canceled requests now stop before any read, audit or write.

- **Data lake browsing and editing use typed application operations.**
  Listing collections, querying records, inserting, updating and deleting
  records, and creating and dropping collections keep their shapes, paging,
  argument checks, operator provenance and errors; all stay operator-only and
  every edit is still audited. Already-canceled requests now stop before any
  read, audit or change.

- **Execution profile reads use typed application operations.** The
  inventory, one profile and the health check keep every field, their
  ordering, the id check and errors, and still read the caller's kernel: a
  tenant token its own, the operator the primary or a named tenant.
  Already-canceled requests now stop before any read.

- **Model routing and named fallback chains use typed application operations.**
  Viewing and editing per-task model chains and named `@name` chains keep their
  fallback activity, usage and dangling-reference report, name and default
  checks, config-store persistence, live apply, unknown-model warnings and
  errors; all stay operator-only and edits are still audited. Already-canceled
  requests now stop before any read, audit or config write.

- **The budget snapshot and the daily-ceiling knob use typed application
  operations.** `budget` and `budget_set` keep their snapshot shape, per-task
  ordering, argument checks, the governor's clamp and every error; both stay
  operator-only and setting the ceiling is still audited. Already-canceled
  requests now stop before any read, audit or ceiling change.

- **Sandbox project inspection and removal use typed application operations.**
  Listing agent-built projects, reading one file and deleting a project keep
  their ordering, caps, argument checks, path confinement, planted-link
  refusal and errors; all stay operator-only and deletion is still audited.
  Already-canceled requests now stop before any read, audit or removal.

- **Mission Control's spend tile and attention feed use typed application
  operations.** The spend total, the merged approval and pulse-ask feed, its
  ordering, window and limit fallbacks and the 50-item cap are unchanged, and
  both stay operator-only reads. Already-canceled requests now stop before
  any read.

- **The reaper scan uses a typed application operation.** `agt doctor` and the
  console keep every finding (dead, degraded, misconfigured, retry- and
  routing-pressured and forced-chain agents, stale artifacts), each with its
  count, and the idle and stale day windows; the scan stays an operator-only
  read. Already-canceled requests now stop before the scan.

- **The redaction check uses a typed application operation.** `agt redact`
  and the console's redaction test keep the live redactor, the redacted form,
  the matched categories and the literal-hit report, and still never return or
  journal the raw candidate; the check stays operator-only. Already-canceled
  requests now stop before the candidate is examined.

- **Disk statistics use a typed application operation.** `agt disk` and the
  doctor's disk check keep the journal size, the free-space figures and the
  unavailable report when the filesystem is unknown; the read stays
  operator-only. Already-canceled requests now stop before any read.

- **State store inspection uses typed application operations.** `state list`
  and `state get` keep their namespace and key listings, decoded values,
  not-found and corrupt-value results and argument checks, and stay
  operator-only reads of the primary store. Already-canceled requests now stop
  before any read.

- **Agent permissions and capability changes use typed application
  operations.** `agent permissions` keeps every tool row, config-entry
  visibility, wake-access and governance field, and capability patches keep
  their field checks, error order, hierarchy validation and response; both stay
  operator-only and patches are still audited. Already-canceled requests now
  stop before any audit or change.

- **Event tracing uses a typed application operation.** `why` keeps its
  correlation chain, sub-agent parent and cross-correlation causation chain,
  its event-id check and errors, and tenant scoping: a tenant traces only its own
  journal. Already-canceled requests now stop before any journal read.

- **Halting, resuming, journal verification and shutdown use typed application
  operations.** `halt` and `resume` keep their reason checks and responses,
  `journal verify` keeps its result and errors, and `shutdown` still
  acknowledges before the daemon exits; all stay operator-only, and the three
  changes are still audited. Already-canceled requests now stop before any
  audit or effect.

- **Tenant management uses typed application operations.** Creating, listing,
  releasing and removing tenants, reading a tenant's token and the per-tenant
  activity summary keep their responses, argument checks, operator-only access
  and the residency the summary restores; the four registry changes are still
  audited. Already-canceled requests now stop before any audit or change.

- **Plan-execution history and statistics use typed application operations.**
  `plan history` and `plan stats` keep their rows, outcomes, durations, pages,
  the status filter and every count; each stays tenant-scoped. Plans whose start
  was never journaled now list in a stable order (by correlation) instead of an
  arbitrary one, and already-canceled requests stop before any work.

- **Listing and deciding waiting approvals use typed application operations.**
  `approvals` keeps every waiting request's fields and order, and `decide` keeps
  its argument checks, errors and response; both stay operator-only, and each
  decision is still audited. Already-canceled requests now stop before any audit
  or decision.

- **The approval history and its statistics use typed application operations.**
  `approvals log` and `approvals stats` keep their joined rows, status, pages,
  windows, the denied filter, every count, the grant rate and the denial
  breakdown; each stays tenant-scoped. Already-canceled requests now stop before
  any work.

- **The runtime policy overlay and its compaction use typed application
  operations.** `edict overlay` keeps the net levels, rules and mode it reports,
  and `edict compact` keeps its snapshot file, its journaled content hash and its
  primary-only access; both stay audited and tenant-routed. Already-canceled
  requests now stop before any audit or snapshot.

- **The policy-decision log and statistics use typed application operations.**
  `edict log` and `edict stats` keep their rows, pages, windows, the denied,
  tool and capability filters, every total and the denial breakdown; each stays
  tenant-scoped. Already-canceled requests now stop before any work.

- **Policy changes use typed application operations.** Adding and removing
  runtime hard-deny rules, setting a capability's trust level and setting the
  approval mode keep their responses, argument checks, tenant routing and
  `policy.changed` journal records. Each change is audited before it is
  applied, and already-canceled requests now stop before any audit or change.

- **Policy inspection uses typed application operations.** `edict show`, the
  hard-deny rule list and the dry-run decision probe keep their output, sorting,
  removable markers, argument checks and tenant routing. Already-canceled
  requests now stop before any work.

- **Egress-block, rate-limit and sandbox audits use typed application
  operations.** The netguard, rate-limit and warden logs keep their rows, pages,
  windows and the `issues` filter, and the rate-limit and warden statistics
  keep every total; each stays tenant-scoped. Already-canceled requests now stop
  before any work.

- **The system changelog and prompt-cache statistics use typed application
  operations.** Material-change entries, their labels and details, ordering,
  limits, windows and the cache savings are unchanged, and both keep their
  tenant routing. Already-canceled requests now stop before any work.

- **Journal search and export use typed application operations.** Filters,
  the case-insensitive pattern search, limits, the export window and
  correlation scope, verification hashes and the truncation cap are unchanged.
  Already-canceled requests now stop before any work.

- **Journal head, tail and statistics use typed application operations.** The
  head checkpoint, the last-N tail with its event fields and order, and the
  per-kind, time-span and on-disk statistics are unchanged; statistics still
  follow an operator-named tenant. Already-canceled requests now stop before
  any work.

- **Run history and run statistics use typed application operations.** The run
  list keeps its filters, ordering, cursor pages and row fields, and the
  statistics keep their window, intent scope and every total; both stay
  tenant-scoped. Already-canceled requests now stop before any work.

- **Cancelling one run uses a typed application operation.** `cancel_run` keeps
  its arguments, errors, result and tenant routing, and is operation-audited
  before the run is cancelled. Already-canceled requests now stop before audit
  or any change.

- **Live run steering uses typed application operations.** Pausing, resuming,
  single-stepping, steering and intervening in a run keep their arguments,
  errors, results and tenant routing, and every steer is operation-audited before
  the run is touched. Already-canceled requests now stop before audit or any
  change. When the primary token steers a tenant's run, the audit record now names
  the tenant.

- **Removing an agent uses a typed application operation.** The cascade options,
  their order, the retained mailbox and workflow references, refusals and the
  removal report are unchanged, and every removal is operation-audited before
  any cleanup. Already-canceled requests now stop before audit or any change.
  Every agent roster command now runs as a typed operation.

- **Retiring and reviving agents use typed application operations.** The
  impact preview, paused triggers, hierarchy re-check, errors and journaled
  events are unchanged, and both writes are operation-audited before they are
  applied. Already-canceled requests now stop before audit or any change.

- **The agent teardown preview and tombstone use typed application operations.**
  Every subsystem list and count, the sub-agent labels and the tombstone
  footprint are unchanged. Already-canceled requests are now rejected.

- **Resolving an agent incident uses a typed application operation.** Pausing,
  retiring, delegating to another agent and forcing a routing chain keep their
  checks, errors, journaled request and outcome, and every resolution is
  operation-audited before it is applied. Already-canceled requests now stop
  before audit or any change.

- **The operator Repair action uses a typed application operation.** Checks,
  errors, the journaled request and the background repair (including its panic
  containment) are unchanged, and every repair is operation-audited before it
  starts. Already-canceled requests now stop before audit and no longer start a
  repair.

- **Manually waking an agent uses a typed application operation.** Checks,
  errors, the default wake prompt, the journaled request and the background run
  are unchanged, and every wake is operation-audited before it starts.
  Already-canceled requests now stop before audit and no longer wake the agent.

- **Editing an agent's tasklist uses a typed application operation.** Add,
  update and remove keep their arguments, validation, errors and result, and every
  change is operation-audited before it is applied. Already-canceled requests now
  stop before audit or any change.

- **Creating and editing agents uses typed application operations.** Profile
  decoding, partial edits, kind handling, hierarchy checks and errors are
  preserved, and both writes are operation-audited before they are applied.
  Already-canceled requests now stop before audit or any change.

- **Pausing and resuming agents uses a typed application operation.** Accepted
  enabled values, errors, the profile result and paused-trigger counts are
  preserved, and every change is operation-audited before it is applied.
  Already-canceled requests now stop before audit or any change.

- **Agent escalations use a typed application operation.** Help-request status,
  wake metadata, origins, paging and argument errors are preserved. Already-canceled
  requests now stop before reading the board or journal.

- **Agent repair status uses a typed application operation.** History, inflight
  repairs, the repair contract, next-step decisions, paging and argument errors
  are preserved. Already-canceled requests now stop before reading the journal.

- **Agent activity timeline uses a typed application operation.** Run scoping,
  ordering, paging, totals, empty shapes and argument errors are preserved.
  Already-canceled requests now stop before reading the roster or journal.

- **Agent activity text has a shared application owner.** The activity timeline
  and roster status describe journal events with the same unchanged wording.

- **Agent graveyard uses a typed application operation.** Age filtering, its
  lenient day values, ordering and row fields are preserved. Already-canceled
  requests now stop before reading the roster.

- **Agent list uses a typed application operation.** Profiles, every status field,
  paging, counts, cursor rounding and argument error precedence are preserved,
  including explicit null status values. Already-canceled requests now stop before
  reading the roster.

- **Roster status presentation has a shared application owner.** Health, repair,
  routing, wake and active-run details retain their current precedence and fields.

- **Update commands use typed application operations.** Canceled requests and
  failed audit admission stop before apply. Successful apply retains its sentinel
  and schedules restart after the terminal response writer returns.

- **Update checks and apply orchestration use an application service.** Existing
  disabled/error responses and restart timing remain; updater contexts stay alive
  through response writes, and no release trust or signing policy is changed.

- **Webhook delivery observability uses shared application operations.** Log and
  statistics preserve tenant selection, paging and result fields; canceled requests
  now stop before reading the journal.

- **Channel send uses typed application operations.** The sender context stays
  alive through terminal response delivery and is released after failed writes
  or panics. Canceled requests and failed audit admission stop before sending.

- **Inbox uses typed application operations.** Thread grouping, paging, empty
  lists, timestamps and cursor error precedence are preserved. Already-canceled
  requests stop before scanning the journal.

- **Gateway status and QR probes use typed application operations.** Existing
  responses and gateway HTTP behavior are preserved. Already-canceled requests
  stop before probing the gateway.

- **Channel OAuth uses typed application operations.** Known/unknown status
  fields and existing connect/callback behavior are preserved. Canceled requests
  and failed audit admission stop before OAuth writer effects.

- **Channel account edits use typed application operations.** Field validation,
  config/vault routing and restart behavior are preserved. Canceled requests and
  failed audit admission stop before account persistence.

- **Channel inventory uses typed application operations.** Existing account rows,
  secret presence, empty public values and probe summaries are preserved.
  Already-canceled requests stop before inventory storage preparation.

- **ACP inventory uses the shared typed operation dispatcher.** Already-canceled
  requests stop before catalog discovery, and native integer fields retain their
  exact values. Primary-only access and the read-only HTTP route are preserved.

- **Architecture: ACP agent inventory uses an application service.**
  Active command selection, cached catalog discovery and inventory results
  retain their existing behavior.

- **Architecture: operator channel sends use an application service.**
  Channel selection, sender errors, timeout and response-time cleanup retain
  their existing behavior.

- **Architecture: the unified inbox uses an application service.**
  Journal-backed conversation grouping, channel filters, ordering, page limits
  and cursor results retain their existing behavior.

- **Architecture: WhatsApp gateway status and QR use application services.**
  WAHA/Evolution endpoint selection, API-key headers, status results and QR
  rendering retain their existing behavior behind the guarded HTTP adapter.

- **Architecture: channel OAuth state and token exchange move into the application.**
  Each server selects one isolated OAuth service; connection URLs, status snapshots,
  expiry boundaries and token persistence retain their existing behavior.

- **Architecture: channel OAuth use cases use selected application ports.**
  Connect URLs, callback timeouts, account vault persistence and status polling
  retain their existing behavior.

- **Architecture: channel account writes use selected application ports.**
  Validation, labelled config/vault persistence, removal counts and restart-only
  behavior retain their existing semantics.

- **Architecture: channel inventory presentation uses selected application ports.**
  Account discovery, setting presence, secret handling and probe/media totals keep
  their existing behavior.

- **Architecture: configcenter operations use typed application dispatch.**
  Existing response fields, masking, validation and access lists remain compatible.
  Closed-journal writes and calls canceled before admission now stop before effects;
  audit failures after persistence are reported without rolling back the change.

- **Architecture: configcenter writes use the selected application service.**
  Set/delete, rating overrides and access lists preserve validation, persistence,
  audit records and secret masking in responses.

- **Architecture: configcenter read presentation uses selected application ports.**
  Secret masking, field shapes, access/audit log filters, health checks and core
  agent access policy retain their existing behavior.

- **Architecture: settings native migration is complete locally.**
  Direct CLI tests preserve schema/value rendering, secret presence, set apply modes,
  schema registration/removal and pre-mutation rollback checkpoints.

- **Architecture: five settings operations use typed application dispatch.**
  Field/result compatibility and native schema ordering remain; canceled calls
  and unavailable mandatory audit reject before settings effects.

- **Architecture: settings mutations use selected application write ports.**
  Validation, saved values, environment-pinned edits, live/restart decisions and
  schema registry behavior retain their existing order and response shapes.

- **Architecture: settings schema and values presentation use app/settings read ports.**
  Secret presence, non-secret environment/store priority, field shapes and reload
  boundaries retain their existing behavior.

- **Architecture: config inventory native migration is complete locally.**
  Direct CLI protocol tests preserve paths, routing, JSON output, presence-only
  environment/prompt display, default fields and error handling.

- **Architecture: config inventory uses a typed operation and shared dispatcher.**
  Required fields, optional routing and boolean environment presence stay compatible;
  canceled native requests stop before inventory access.

- **Architecture: config inventory presentation uses app/config read ports.**
  Resolved paths, live fields, effective routing and environment presence keep
  their existing wire shapes; secret values and prompt content stay out of output.

- **Architecture: plugin inventory native migration is complete locally.**
  Direct CLI protocol tests preserve table/JSON rendering, empty inventories,
  allowlist semantics and error handling.

- **Architecture: plugin inventory uses a typed operation and shared dispatcher.**
  Required output fields and primary read policy remain consistent; canceled native
  requests stop before inventory access.

- **Architecture: plugin inventory presentation uses a selected manifest read port.**
  Prefix order, args arrays, optional allowlist null/empty semantics and manifest
  ownership are preserved; process loading and enforcement stay with the daemon.

- **Marketplace writes require successful audit admission and honor stream failures.**
  Canceled calls stop before effects; operation identities join materialization/domain
  events. Failed progress stops subsequent work; already applied effects remain applied.
  Native write timestamps retain integer precision and publication failures propagate.

- **Architecture: marketplace write/stream presentation shares an app service.**
  Core materialization, provenance and sync ownership stay intact; existing progress,
  partial-sync results and publication order are preserved.

- **Marketplace reads use typed operation contracts and owned snapshots.**
  Large catalogue/source/manifest integer fields retain native wire precision;
  canceled reads stop before lookup, and detail tool lists no longer alias the reader.

- **Architecture: marketplace catalogue/detail/source presentation shares an app service.**
  Existing read shapes, informational reviews and core manager ownership are preserved.

- **Architecture: MCP native operation migration has exit coverage.**
  All six operations share typed primary policies; actual tenant socket denials
  preserve registration, attachment and audit state.

- **MCP lifecycle commands require successful audit admission before effects.**
  Canceled calls stop before store or peer changes; attach retains caller deadlines,
  and lifecycle events share the operation identity. Native wrappers are removed.

- **Architecture: MCP lifecycle actions share an application service.**
  Registration and peer ownership stay in runtime; public replies retain redacted fields.

- **Architecture: MCP inventory uses a typed public registration model and operation.**
  Large timestamps retain integer precision; canceled reads stop before catalog lookup,
  and environment/header values stay outside the response model.

- **Architecture: MCP registration inventory moves to the application layer.**
  Environment and header values remain hidden while key names and attachment views preserve existing behavior.

- **Architecture: toolbox native migration verified across discovery and streaming install.**
  Final policy/schema, compatibility, audit, cancellation and delivery-error checks close the three operations.

- **Architecture: toolbox installation uses a typed streaming operation.**
  Audit failure and canceled admission stop before install attempts; broken progress
  delivery and lifecycle publication errors stop later items. Lifecycle events share the operation identity.

- **Architecture: toolbox install orchestration moves to the application layer.**
  Per-tool progress and installed, failed and skipped summaries preserve existing order and fields.

- **Architecture: toolbox detection reads use typed application operations.**
  Existing snapshots and fields are preserved; already-canceled calls stop before host discovery.

- **Architecture: host toolbox inventory reads move to the application layer.**
  Detection snapshots and outdated-tool membership preserve existing fields and behavior.

- **Architecture: native script-tool migration verified across all eight operations.**
  Final registry/schema, compatibility, audit, cancellation and tenant checks complete the native exit.

- **Architecture: script-tool lifecycle commands use typed application operations.**
  Failed audit admission and canceled calls stop before mutations. Lifecycle events
  share the operation identity, and script tests inherit the caller context.

- **Architecture: script-tool lifecycle services move to the application layer.**
  Existing edit rules, test-first promotion and kernel-owned durable events are preserved.

- **Architecture: script tool reads use typed application operations.**
  Large timestamps now retain their integer precision on the native wire;
  already-canceled reads stop before the script-tool store is accessed.

- **Architecture: script tool inventory reads move to the application layer.**
  Listing and detail views preserve ordering, fields and primary operator access.

- **Architecture: native tool inventory, logs and statistics migration verified.**
  Final compatibility and tenant-isolation checks close the three read operations.

- **Architecture: tool logs and statistics use typed tenant-scoped operations.**
  Existing filters, pagination, provenance and latency fields are preserved;
  calls already canceled at admission now stop before journal lookup.

- **Architecture: tool journal logs and statistics move to application services.**
  Existing correlation-scoped joins, skipped-call latency rules, pagination and
  provenance remain; run, plan and tool statistics share one percentile helper.

- **Architecture: tool inventory uses typed operations and row schemas.**
  Existing metadata is preserved; calls already canceled at operation admission
  now stop before reading definitions.

- **Architecture: tool inventory rendering moves into an application service.**
  Inventory rows and agent permission views retain their existing representative
  capability and rollback metadata.

- **Architecture: autonomy feed uses typed operations and row contracts.**
  Native limits and response fields are preserved; calls already canceled at
  operation admission now stop before reading the feed.

- **Architecture: autonomy timeline rendering moves to an application service.**
  The existing journal window, curated events, doctor details and native response
  shape are preserved.

- **Architecture: pulse subscriptions use the typed operation pipeline.**
  Native subscriptions retain event-only framing and disconnect handling; calls
  already canceled at admission now stop before replaying historical events.

- **Architecture: resident pulse controls use typed operations and mandatory audit.**
  Changes to pulse state, watches and settings stop before taking effect when the
  operation journal is unavailable. Read commands retain their current behavior.

- **Architecture: pulse live stream orchestration moves into typed app services.**
  Replay transition, durable deduplication, drop notices and subscription cleanup
  preserve the existing event-only native stream.

- **Architecture: pulse historical replay moves into a typed app service.**
  Journal filters, replay boundaries, successful checkpoints and cancellation-aware
  rate waits retain their existing event framing.

- **Architecture: resident pulse controls move into typed app services.** Engine
  status, live retuning, asks and observer management retain their existing
  behavior through controller, observer and settings ports.

- **Architecture: workflow native migration evidence is complete.** The13-command
  typed contract, audit admission, tenant boundary, caller cancellation and joined
  domain identity are verified.

- **Workflow operations preserve caller cancellation and audit identity.** Blocking
  work honors caller deadlines and cancellation; lifecycle, copilot and execution
  events join the operation audit. Accepted detached work keeps caller values
  while retaining its independent execution deadline.

- **Architecture: workflow commands use typed app dispatch.** All13 commands
  are primary-only; the nine modifying/executing operations require durable audit
  before graph changes, provider calls or detached execution.

- **Architecture: workflow execution orchestration moves into typed app services.**
  Manual runs, node probes and authenticated webhooks preserve governed runtime
  execution, deadlines, result shapes and detached panic reporting.

- **Architecture: workflow copilot orchestration moves into typed app services.**
  Draft and refinement keep graph selection, bounded requests, correlation and
  unsaved results through the existing runtime designer.

- **Architecture: workflow run history moves into the typed app service.**
  Journal grouping, node-event fields, ordering and limits keep their existing
  native behavior through graph and journal ports.

- **Architecture: workflow lifecycle moves into typed app services.** Save,
  restore, enable and remove preserve runtime identity, checkpoint restoration
  and journal publication through the existing facade.

- **Architecture: workflow read projections move into the app service.** List,
  show and template gallery retain graph and latest-run wire behavior through
  typed store, journal and gallery ports.

- **Architecture: standing native migration evidence is complete.** The seven-command
  contract, primary-only admission and mandatory mutation audit are verified.

- **Architecture: standing commands use typed app dispatch.** Five modifying
  commands require durable audit before state changes or manual fire callbacks;
  list and history remain primary-only reads with their existing wire behavior.

- **Architecture: standing history and manual fire move into the app service.**
  History filters/projections and fire availability, lookup and agent checks
  retain their existing behavior through typed journal and callback ports.

- **Architecture: standing order CRUD moves into the app service.** Lists,
  creation, edits, enablement and removal retain their native projections,
  validation, lifecycle events and store behavior through typed ports.

- **Architecture: schedule native migration has exit evidence.** Ten typed
  commands retain their scope and wire contracts, with source, journal, audit,
  tenant and registry regression coverage recorded for review.

- **Architecture: schedule commands use typed app dispatch.** All ten schedule
  commands retain their native inputs and results through app-owned specs.
  Mutations require a writable audit journal before changing cadence; enable
  operator events share the operation audit correlation.

- **Architecture: schedule firing views move into the app service.** Firing
  history, statistics and last-firing annotations retain their filters, paging,
  outcomes and tenant journal joins through typed read ports.

- **Architecture: schedule editing moves into the app service.** Field and
  target changes, cadence rescheduling and final record projection retain their
  existing results and error order through typed store, host and clock ports.

- **Architecture: schedule edit cadence checks move into the app service.**
  Timezone, future time, interval and window validation retain their existing
  order, numeric conversions and errors before schedule mutations.

- **Architecture: schedule edit target admission moves into the app service.**
  Field presence, inherited bindings, target conflicts and payload/tool policy
  keep their existing validation order before schedule mutations.

- **Architecture: schedule creation moves into the app service.** Cadence
  creation, target binding and rollback preserve existing results, errors and
  persisted fields through typed store and clock ports.

- **Architecture: schedule creation target admission moves into the app service.**
  Target conflicts, workflow and agent resolution, payload handling and tool
  policy keep their existing behavior before cadence parsing and creation.

- **Architecture: schedule admission rules move into the app service.** Live
  target and agent checks, tool allow/deny policy and frequency warnings retain
  their existing order, messages and thresholds through selected host ports.

- **Architecture: schedule lifecycle moves into the app service.** Remove, run
  now, pause and resume preserve their validation, results and operator events
  through typed cadence and host ports.

- **Architecture: schedule reads move into the app service.** Schedule lists,
  system-task metadata and forecast previews retain native fields and annotations
  while using typed cadence, host and clock ports.

- **Architecture: storage/artifact native migration is complete locally.** Five
  commands share typed services, audited artifact mutations and explicit metadata
  failure handling, with aggregate exit evidence; protected delivery is pending.

- **Artifact deletion and collection require a durable audit before effects.**
  Storage/blob/metadata reads use typed app operations and remain read-only;
  existing string, day and dry-run admission behavior is retained.

- **Architecture: artifact use cases move into the app service.** Blob reads,
  metadata listing, deletion and collection use typed store/index ports while
  retaining native wire shapes, integrity errors and dry-run behavior.

- **Architecture: storage inventory moves into the app service.** Directory
  totals, root files, labels, ordering and disk-space diagnostics use typed host
  ports while retaining native best-effort inventory behavior.

- **Architecture: OKR native migration is complete locally.** Seven commands
  share typed app services, live rollup, audited mutations and aggregate exit
  evidence; protected delivery remains pending.

- **Architecture: OKR native commands use typed app operations.** Five mutations
  require durable audit before effects; two reads remain unary snapshots. Default
  domain/audit identity joins while explicit inbound correlation remains.

- **Architecture: OKR lifecycle moves into the app service.** Objective and
  key-result mutations use typed kernel ports while retaining journaling, live
  progress and native response behavior.

- **Architecture: OKR reads move into the app service.** Objective lists and
  detail views retain live linked-task progress, durable objective fields and
  native filtering while using typed store and rollup ports.

- **Architecture: workboard native migration is complete locally.** Twenty-one
  commands share typed app use cases, audited mutations and explicit read errors,
  with aggregate registry tests and exit evidence; protected delivery is pending.

- **Architecture: workboard native commands use typed app operations.** All
  seventeen mutations require a durable operation audit before task, seat or
  dispatch effects; four reads remain single snapshots. Default task mutations
  share the operation correlation, and existing explicit correlation and fresh
  dispatch run identity remain.

- **Architecture: workboard background execution moves into the app service.**
  Execution seat selection, retry settlement and proof/review use typed host
  ports while retaining agent context, fallback behavior and task ownership.

- **Architecture: workboard dispatch admission moves into the app service.**
  Dependency and agent checks precede task claim, run linking, publication and
  background launch; native response and existing execution behavior remain.

- **Architecture: workboard watch snapshots move into the app service.** Run
  selection, journal event fold and blocked-dependency views return typed rows
  while retaining chronological tail, correlation filtering, payload presence
  and the native single-snapshot/best-effort behavior.

- **Architecture: workboard relations and maintenance move into the app service.**
  Links, retry policy, dependencies and stale-claim reclaim/sweep return typed
  results while retaining policy validation, cycle rules, duration/default/cap
  behavior, kernel journaling and native correlation/error contracts.

- **Architecture: workboard lifecycle moves into the app service.** Creation,
  claiming, heartbeat, comments, state transitions, proof, seat and archive
  return typed results while preserving kernel journaling, idempotence/retry
  decisions, correlation, prove context and native error behavior.

- **Architecture: workboard reads move into the app service.** Task lists,
  assignee lanes and lookup return typed results with the existing computed
  counts, proof/retry fields and lane order. Remaining native task outputs share
  the same projection; admission and lifecycle behavior retain their contracts.

- **Architecture: board native migration is complete.** Seven messaging commands
  share typed app use cases, selected shared-store ownership and mandatory
  mutation audit. Aggregate registry coverage and exit evidence retain native
  paging, routing and explicit inbound notifier correlation; workboard follows.

- **Architecture: board messaging moves into the app service.** Reads, help,
  inbox, replies, lookup, sending and acknowledgements return typed results
  while preserving paging, routing, notification correlation and shared-store
  ownership. Native admission and access rules retain their existing behavior.

- **Architecture: skill native migration is complete.** Fourteen skill commands
  share typed app use cases, primary-only host selection, mandatory mutation
  audit and trusted domain identity. Aggregate registry coverage and exit
  evidence document native contracts and repairs; board migration follows.

- **Architecture: skill observations move into the app service.** History,
  bundle listing/reading and hygiene return typed results while preserving
  lifecycle filtering, disk/manifest behavior, byte counts, usage projection
  and native access rules. History retains its existing best-effort fold.

- **Architecture: skill curation moves into the app service.** Sharing, agent
  reassignment and portable import return typed results while retaining roster
  admission, new-draft creation, existing-content ownership/status, bundle
  contents and original errors. Native access rules remain unchanged.

- **Architecture: skill lifecycle moves into the app service.** Promotion,
  quarantine, archive, revert and status restoration return typed results while
  retaining transition rules, lineage restoration, reasons and original errors.
  Native admission and access rules remain unchanged.

- **Architecture: skill reads move into the app service.** Listing and lookup
  now return typed skill projections while retaining lifecycle counts, metric
  fields, optional content/provenance and missing/empty wire results. Native
  access rules remain unchanged; remaining skill services follow.

- **Architecture: taste native migration is complete.** Three exemplar commands
  share typed app operations, primary-only host selection and mandatory mutation
  audit. Aggregate registry coverage and exit evidence retain native contracts;
  skill migration follows.

- **Architecture: taste curation moves into the app service.** Exemplar list,
  creation and deletion return typed results while preserving store filtering,
  field presence, validation and persistence errors. Native lenient admission
  and audit remain until operation binding.

- **Architecture: world native migration is complete.** Nine graph/history
  commands share typed app operations and the native host. Aggregate registry
  regression and exit evidence retain audit/tenant boundaries, graph contracts
  and shared event identity. Taste/skill migration follows separately.

- **Architecture: world history moves into the app service.** Typed entity,
  relation and forget rows preserve labels, filters, cursor/window boundaries
  and native field presence through the shared journal projection. Native tenant
  selection and argument admission remain until operation binding.

- **Architecture: world graph business moves into the app service.** Eight
  graph operations now return typed results while retaining native identity,
  alias/attribute replacement, relation direction, quiet resolve and field
  presence. Native admission and audit remain until operation binding.

- **Architecture: memory native migration is complete.** All 16 memory/profile
  commands share typed app operations and the native host. Aggregate registry
  regression and exit evidence retain audit/tenant, shared identity and caller
  context guarantees. Remaining domain migration follows in roadmap order.

- **Architecture: memory history moves into the app service.** Typed lifecycle
  rows preserve operation aliases, subjects, cursor/window behavior and native
  field presence through the shared journal projection. Native tenant selection
  and lenient argument admission remain until operation binding.

- **Architecture: memory list paging moves into the app service.** Native
  record fields, ordering, cursor boundaries, counts and empty results remain
  compatible; the duplicate control-plane projection is removed. Active reads
  retain their original position before native argument admission.

- **Architecture: memory distillation moves into the app service.** Consolidate
  and profile rebuild retain their existing correlation, bounded background
  lifetime, report fields and halted errors while returning typed results through
  native wrappers. Caller-context and operation binding follow separately.

- **Architecture: memory maintenance moves into the app service.** Prune, tidy,
  audit and clean return typed reports while retaining age limits, dry-run
  behavior, curated records and native count fields. Native tenant and argument
  admission remain during the business move.

- **Architecture: memory curation moves into the app service.** Add, revise,
  forget, promote and bulk forget retain operator provenance, source tags,
  same-content revisions, batch limits/counts and native field presence while
  returning typed results. Native admission and audit remain during the move.

- **Architecture: memory reads move into a transport-independent service.**
  Get, search and find-related return typed records while preserving native
  lifecycle/provenance fields, empty results, limit defaults and seed exclusion.
  Native argument admission and registration remain until operation binding.

- **Architecture: catalog/provider native migration is complete.** All 17 RPCs
  share typed app operations, native adapter metadata and tenant/audit admission.
  Aggregate registry regression and exit evidence retain callback ownership,
  session persistence and caller cancellation contracts. Broader adapters and
  remaining domain migration follow separately.

- **Architecture: OAuth token fetch and persistence have separate entry points.**
  Candidate fetching leaves current manager/vault tokens unchanged. Existing
  ExchangeCode and callback flows still fetch then store with their original
  form, account derivation and error behavior; session admission follows.

- **Architecture: OAuth callback listeners use a prepared platform adapter.**
  TCP/mux/server setup moves out of app. Login ownership is published before
  serving; existing callback address, header budget and close/expiry flow remain.

- **Architecture: OAuth browser callbacks use a platform presentation adapter.**
  Query fields, request context, existing HTML/escaping and cleanup dispatch after
  rendering remain. Login business and listener lifetime stay in their owners.

- **Architecture: OAuth callback business is independent of HTTP rendering.**
  Existing admission, exchange budget, login state and reload/model hook order
  remain. The browser wrapper renders the result and retains delayed close.

- **Architecture: provider probes use a typed primary-only operation.** Existing
  success/failure JSON fields and POST route remain. URL/key types validate before
  endpoint requests; tenant credentials remain denied and checks stay read-only.

- **Architecture: provider endpoint checks move into an app service.** Existing
  reachability, authorization, model counts and failure responses remain behind
  the bounded guarded transport; native access remains primary-only and read-only.

- **Architecture: provider and WhatsApp checks share a platform HTTP helper.**
  Existing guarded GET, timeout, headers, redirects and bounded response reads
  retain their behavior; native handlers and primary-only access remain in place.

- **Architecture: provider observations use typed tenant-routed operations.**
  Log, stats and capability rejections bind through the shared dispatcher with
  read-only metadata. Existing limits, cursor behavior, relative windows and
  present-empty fields remain; invalid known argument types fail before reads.

- **Architecture: provider observation folds move into an app service.** Provider
  log, stats and capability rejections retain their filtering, pagination,
  ordering and JSON results. Socket adapters retain tenant selection and legacy
  argument admission; typed observation operation binding follows separately.

- **Architecture: journal log projections share a platform engine.** Existing
  cutoff, cursor pagination, sequence ordering and cross-event decoder state
  are preserved. Control-plane adapters retain page-size admission, tenant
  selection and native response framing; provider observation migration follows.

- **Architecture: root and delegated agent tools use the per-kernel invocation
  service.** All five phases now enter the same app-bound service as direct tools.
  Batch scheduling, memo, profile policy, terminal audit and caller identity are
  preserved. Standalone loops and older one-shot factory integrations remain compatible.

- **Architecture: invocation services expose a batch-aware phase port.**
  Direct calls use the constructed service’s phases; Go callers can supply an
  explicit phase service through invocation options. Existing nil/legacy options
  retain their behavior. Loop service binding follows separately.

- **Architecture: terminal tool audit shares one publication phase.** Existing
  denial/error/panic records, observation and artifact metadata, memo/skipped
  markers and caller identities are preserved. Model and hook output remain full;
  terminal batches retain their existing write-attempt and error/hook behavior.

- **Architecture: admitted tool execution shares timeout and cleanup handling.**
  Agent per-call limits, caller context, backend results and panic/cancellation
  classification are preserved. Direct calls retain their caller budget; batch
  scheduling, terminal audit and completion hooks keep their existing behavior.

- **Architecture: tool invocation admission shares one audited phase.** Agent
  and direct calls preserve their existing journal identities and error handling.
  Policy denials and memo hits still skip invocation records; an admission audit
  failure prevents tool effects, including the entire pending agent batch.

- **Architecture: tool lookup and schema admission share one phase.** Agent and
  direct invocations retain their existing tool scopes and rejection messages.
  Invalid calls still stop before policy, effects and loop-guard quota; batch,
  memo and terminal behavior are preserved.

- **Go API migration:** the unused `agent.WithPolicyToolDef` compatibility setter
  was removed; use `platform/policyctx.WithPolicyToolDef`. Existing metadata
  getters and observation-taint compatibility helpers remain available.

- **Architecture: tool policy admission has a separate audited phase.**
  Direct calls preserve their resolved metadata through policy, execution and
  completion hooks. Agent-loop admission now uses the same policy/audit phase;
  batch and memo ordering, default allow and observation-taint windows are preserved.

- **Architecture: governed tool execution has one shared engine.**
  The existing schema, policy, audit and execution sequence now lives below the
  app service in a shared platform engine. Legacy tool APIs and standalone
  runtime behavior are preserved. App and runtime dependency declarations now
  consume that engine directly; the legacy constructor remains the standalone fallback.

- **Architecture: daemon tool calls enter the app invocation service.**
  Primary and tenant kernels each receive a fresh service with their own policy
  and audit dependencies. Existing execution, approval, output offload and
  standalone runtime behavior are preserved.

- **Architecture: runtime tool calls use an injectable invocation port.**
  Each kernel binds its own policy and audit dependencies; standalone construction
  keeps the existing pipeline. Invocation-local tools, output offload and call
  identity are preserved. An invalid constructor result now fails startup.

- **Architecture: tool admission helpers have shared platform homes.**
  Existing schema validation and policy context behavior are preserved behind
  agent compatibility helpers, including schema errors and observation provenance.
  Direct invoker preflight now uses those helpers without importing the agent loop;
  validation, policy and execution behavior are preserved.

- **Tool policy audit now retains full decision details on direct paths.**
  Direct, workflow, canvas and code calls previously omitted resource, epistemic
  and observation provenance fields that agent-loop decisions already recorded.
  Both paths now share all 23 journal fields; policy decisions and approval behavior
  are unchanged.

- **Architecture: tool-policy contracts and loop audit rendering have shared homes.**
  Existing agent verdict/callback APIs remain exact aliases; policy decisions retain
  the same journal representation. Direct-tool audit alignment is recorded separately.

- **Large tool audit output is handled consistently across runtime paths.**
  Direct calls, workflows, canvas tests and code/reasoning tool calls now use the
  agent loop's artifact store and configured output threshold. Large terminal
  outputs leave a journal preview, `raw_ref` and full byte count; callers still
  receive complete output. Reported errors, invocation failures and panics use
  the same representation without hiding their causes. Store unavailability keeps
  the existing inline fallback; the default threshold remains 8 KiB.

- **Changed: every event kind the system emits is now declared in the registry.**
  Thirteen kinds were minted from string literals, invisible to anything reading
  `kernel/event/kinds.go`: `policy.auto_approved` and `prompt_injection.warned` (both
  journaled audit events), the market pack/source/sync/progress kinds, the toolbox kinds
  and the pulse stream's drop notice. They are now constants. Seven kinds declared for
  years but never emitted are deleted: `agent.spawned/suspended/resumed/died/crashed`,
  `worldmodel.superseded` and `journal.segment_rotated`. `config.access` stays, reserved:
  the config center audits to its own file instead of the journal. A test now fails on
  any new string-literal kind and on any declared kind nothing uses. Wire values are
  unchanged and old journals read as before.

- **Changed: the provider, tool and channel contracts now live in their own leaf packages
  (`kernel/contract/llm`, `kernel/contract/toolapi`, `kernel/contract/channelapi`).** They
  used to be declared in `kernel/agent` — next to the agent loop — and in `kernel/channel`,
  next to process-global registry state and a bus-publishing panic guard. So every package
  that only needed to *describe* a message or a tool depended on the loop or on the bus:
  `memory`, `worldmodel` and `governor` all import `kernel/agent` for `Message`,
  `Provider` and `Tool` alone. The old packages keep `type X = llm.X` aliases, which are
  type-identical, so nothing changes at run time and no importer has to change yet; W1.2
  repoints them (architecture/21). `tools/archcheck` gains an `impure-contract` rule: a
  package under `kernel/contract/` may import only the standard library and other contract
  packages. Layer order alone could not catch that — an L0 helper or a third-party module
  is "below" L1 but still logic. `kernel/event` was deliberately left where it is: it
  already imports nothing but the stdlib and the BLAKE3 hash that defines an event's
  identity, so moving it would rewrite 61 importers and remove no edge.

- **Changed: packages that only describe tools or talk to models no longer import the agent
  loop.** Every file that used `kernel/agent` purely for contract types now imports
  `kernel/contract/llm` / `kernel/contract/toolapi` (414 files, a mechanical selector
  rewrite checked by the compiler). The tool-invocation context — `WithCorrelation`,
  `CorrelationFromContext`, `WithAgent`, `AgentFromContext`, `WithWorkdir`,
  `WorkdirFromContext` and `DefaultContextRescueMarker` — moved to `toolapi` with no
  wrapper left behind: a tool and the loop must share one context key, so it is part of
  the tool contract. The workdir escape refusal now has its own test there. archcheck's
  allowlist falls from 196 to 145 edges: `governor`, `worldmodel`, `skill`, `market`,
  `controlplane`, 13 provider packages and 32 tool packages lost their `→ kernel/agent`
  edge. Three remain, all model-gateway helpers (`GenerateObject`, provider middleware)
  that move with the planned `platform/modelgw`.

- **Changed: fifteen of the seventeen CI jobs were pinned to a runner pool that does not
  exist.** `gh api repos/agezt/agezt/actions/runners` returns `{"total_count":0}` — no
  self-hosted runner is registered for this repo. Fifteen job definitions nonetheless carried
  `runs-on: [self-hosted, Linux, X64]`; `multi-arch` is a six-leg matrix, so those lines
  accounted for 20 of the file's 22 checks. The WSL runners they name live on a different host
  (`ops/wsl-runners/README.md`: host `WHITE`).

  Measured on 2026-10-01 on PR #594: the run's `updatedAt` never moved past its `createdAt`.
  The only two checks that reached a conclusion were the two already on `ubuntu-latest`
  (`race-depth`, `changelog gates`); the other twenty stayed `queued` for over an hour and
  would have stayed there indefinitely. The failure mode is not a red X — a queued job is
  neither pass nor fail, so nothing reports. Because `main` requires the `CI` check, no PR
  could be merged, and twenty gates enforced nothing at all. Among them was
  `frontend-dist-in-sync`, the one check that can settle whether the committed
  `kernel/webui/dist` matches a Linux rebuild.

  All seventeen jobs now run on `ubuntu-latest`. The repo is public, so hosted Linux minutes
  are free: the self-hosted design's only advantage was cost, and it cost the entire gate. The
  reasoning is the one the owner already wrote into the file's own header on 2026-09-06 — a
  job that never gets a runner enforces nothing — only now applied to the whole file.

  `ops/wsl-runners/README.md` is marked DORMANT, with the caveat that its setup table records
  the last known configuration on `WHITE`, not a verified live state.

  First result, run 36822334165: **20 of 22 checks green, 2 red**, and both reds are pre-existing
  rot on `main` rather than anything this branch introduced — the coverage ratchets described
  under Fixed. `go test ./...` passes on Linux (192 packages), all six cross-build legs, the
  three SDK jobs, `e2e smoke`, `webui-e2e`, `race-breadth`, `race-depth`, `lint`, `deps-check`
  and `secrets` all conclude. `frontend-dist-in-sync` passes, which closes the one question the
  audit could not answer from Windows: the committed `kernel/webui/dist` is byte-identical to a
  Linux rebuild from the same sources and lockfile. Its log shows a real build rather than a
  vacuous one — `added 220 packages`, `vite v8.3.1`, `2332 modules transformed`, assets written
  under `kernel/webui/dist/`, then no drift — which was worth checking, because the whole step
  finished in 6 seconds.

  Two things were deliberately left in place, and each is a real change in justification
  rather than an oversight:

  - The `staticcheck` and `govulncheck` retry loops existed for WSL2 toolchain corruption
    ("fork/exec compile: invalid argument") that `ubuntu-latest` does not have. They also
    absorb transient download and OOM failures — both steps `go install` their tool — so they
    stay. Their step names and log lines no longer blame a compiler that is not there.
  - `--ignore-scripts` on every `npm ci` (CICD-001) was justified by running install scripts
    on a *persistent* self-hosted box. The runner is now ephemeral, which weakens that
    rationale considerably, but the flag is free and is the only thing between a
    freshly-bumped transitive package's install script and the Web UI build. Kept.

- **Fixed: `setup-go-safe` tested the wrong environment variable to detect a hosted runner,
  so its WSL2 workaround had been staging into `/dev/shm` on every hosted job.** The staging
  steps guard on `if [ -z "${RUNNER_NAME:-}" ]`, under a comment asserting that `RUNNER_NAME`
  "is only set on self-hosted runners". That is not what GitHub documents: the variables
  reference gives `RUNNER_NAME` the example `Hosted Agent`, and lists no self-hosted-only
  restriction. The correct discriminator is `RUNNER_ENVIRONMENT`, documented as exactly the
  `github-hosted` | `self-hosted` split. The guard therefore never fired, and every hosted
  job copied a ~600MB `GOROOT` plus `GOCACHE` and `GOTMPDIR` onto tmpfs under a path
  containing a space (`goroot-Hosted Agent 2`).

  It passed, which is why nothing reported it: `race-depth` and `changelog gates` have been
  running hosted all along and both conclude green. The staging is now skipped on
  `github-hosted` for real, and the re-stage step is gated the same way so a failed integrity
  probe on a hosted runner cannot fall into the tmpfs path it just declined to enter. The WSL
  branch is retained, not deleted — `ops/wsl-runners/README.md` still documents the runners
  and re-pinning a job to `[self-hosted, Linux, X64]` is a one-line change.

- **Fixed: `scripts/ci-go-retry.sh` deleted the staged `GOCACHE`/`GOTMPDIR` and only re-staged
  `GOROOT`, so every retry died before the command ran.** The `rm -rf /dev/shm/gocache-*
  /dev/shm/gotmp-*` before each attempt was paired with a re-stage of `GOROOT` alone. Since
  `GOTMPDIR` then pointed at a directory that no longer existed, the retry failed with
  `creating work dir: ... no such file or directory` — masking the real error behind five
  useless attempts. Both directories are now recreated before each retry. This was measured
  on the hosted runners on 2026-09-07, while the `setup-go-safe` guard above was still not
  firing and hosted jobs really were staging to `/dev/shm`; with that guard fixed the cleanup
  is a no-op here, but the two bugs are the same bug seen from two ends and both are closed.

- **Fixed: `sdk/typescript/package-lock.json` was out of sync with `package.json`, so
  `npm ci` could not succeed in the `typescript-sdk` job.** `package.json` requires
  `typescript ^7.0.2` and `@types/node ^26.4.1`; the lockfile pinned `typescript 6.0.3` and
  `@types/node 26.0.1`, and its own root entry recorded the stale ranges. Regenerated with
  `npm install --ignore-scripts`; it now resolves `typescript 7.0.2` and `@types/node 26.6.3`,
  and `npm ci` exits 0 locally.

- **Fixed: the `credential_process` test fixtures wrote unquoted helper paths, and every
  helper exec failed on a hosted runner.** `kernel/creds` builds each fixture as
  `credential_process = <path>`, and GitHub Actions' `TMPDIR` contains spaces
  (`/dev/shm/gotmp-GitHub Actions 1234`), so the tokeniser split the path into several argv
  tokens and the lookup returned empty — three `race-breadth` failures. The fixtures now
  double-quote the path, which is what the AWS config format requires and what the existing
  tokeniser support already handled. A new regression test,
  `TestAWS_CredentialProcess_QuotedSpacedPath`, moves the helper into a directory literally
  named `GitHub Actions 1000016278` and pins the end-to-end behaviour, so a fixture or a
  tokeniser change that drops quote support fails loudly instead of only failing on a hosted
  runner.

- **Fixed: two symlink-TOCTOU proof tests in `plugins/tools/file` asserted the wrong channel
  for a refusal.** The guards are correct; the tests were not. `TestReadSymlinkTOCTOU_Rejected`
  accepted only a Go `error`, but the tool reports a containment refusal as
  `agent.Result{IsError: true}` with the message on `Output` — so a correctly-refused read
  fell through to `t.Fatalf("BUG: read returned unexpected output")`.
  `TestSearchSymlinkTOCTOU_Rejected` had the mirror problem: its substring assertion
  self-tripped, because the hits envelope embeds the search *pattern*, which in this test is
  the secret itself. Both now accept a refusal on either channel, and the search test asserts
  `count == 0` rather than searching the envelope for a string the envelope legitimately
  contains. The read test additionally asserts that a refusal message never carries the
  outside file's contents. This file is `//go:build !windows`, so these two run only on the
  Linux CI runners — which is why they went unnoticed while the pool was dead.

  The last three entries are not speculation about what hosted runners would find. Branch
  `ci-hosted-runners` (local, never merged, based on `1de3a1f5` from 2026-09-07) performed
  this same migration and then fixed the resulting failures in `d721c0bf`; the fixes above are
  applied against today's tree, where the `frontend` dependency problem had already been
  solved differently — by repinning `undici` and `dompurify` to versions that exist and are
  patched, rather than by deleting the `overrides` block. What remains unverified locally: the
  `plugins/tools/file` tests are Linux-only, and the `kernel/creds` spaced-path behaviour was
  reproduced on Windows but not on a hosted Linux runner.

- **Refactor (Phase 4.1): `Schedules.tsx` 2,124 → 1,556 lines.** The view's data model and its
  derivations — the wire shapes the schedule endpoints return, and the pure functions that turn
  them into counts, labels, attention reasons, health passports and filters — moved to
  `views/schedules/shared.ts`, mirroring the existing `views/roster/`. Nothing in there renders, so
  a derivation and its test can now be read without scrolling past six hundred lines of JSX.

  It also fixed a layering inversion: `lib/snapshot.ts` was importing `parseSchedulesJSON` from a
  *view*. Library code depending on a view is backwards; it now imports the model directly. The
  test suite was split the same way, so the twenty pure helpers are tested against the module that
  owns them rather than through the view that happens to render them.

- **Refactor (Phase 3.6): the governor's pre-dispatch cascade is a table.** `preflightAndRoute` was
  245 lines of eight sequential concerns, and their ORDER is load-bearing but was discoverable only
  by reading the whole function — down-routing must precede the strict capability gate so a
  remappable request is remapped rather than rejected, and the rate gate must precede the budget
  gates so a call blocked on frequency never touches the spend ledger. Both are now stated where
  the order lives. Each step is its own named, independently testable method in `preflight.go`.

  The three budget ceilings collapsed into one `budgetScope` shape (`budgetgate.go`). They were
  three different shapes for the same decision: two returned `(exceeded, spent, ceiling)` triples
  that each caller unpacked and journaled itself, and the third was written inline in the middle of
  the cascade — which is how the payload drift above went unnoticed. `budgetExceeded` and
  `taskBudgetExceeded` survive as thin wrappers over the table, deliberately: the existing boundary
  tests drive them directly, and keeping them means those tests still exercise the real path.
  Guarded by a test that every scope journals its identity, mutation-verified against the old shape.

- **Refactor (Phase 3.5): `controlplane/roster.go` 4,949 → 2,957 lines.** One file fused six
  responsibilities. Four are now their own: the journal projection behind the roster's status
  column (`roster_status.go`), the event→English copy for an agent's activity timeline
  (`roster_activity_text.go` — presentation, so a wording change no longer sits in the same file as
  a policy change), the read-only teardown preview (`roster_cascade.go`), and the teardown
  mutations that actually delete (`roster_teardown.go`).

  The preview also stopped being copy-paste. Each subsystem an agent teardown touches used to be
  four hand-written things — a lister, a sub-agent lister that differed only in which lister it
  called, and two payload keys wired into a forty-entry map literal — so adding one meant four
  edits with nothing checking them against each other. Now one `cascadeSubsystems` entry, and the
  eight character-identical sub-agent listers collapsed into a single fan-out. Kept separate from
  the removal path on purpose: two subsystems (workflow references, mailbox threads) are reported
  but deliberately never cleaned, because a workflow node or a message thread belongs to the
  workflow or the conversation rather than to the agent that names it.

  Guarded by pinning the `agent_impact` wire payload. That matters more than it sounds: the console
  defaults a missing key to an empty list, so a renamed key doesn't error — it silently empties one
  subsystem's row in the confirmation dialog an operator is reading to decide whether a removal is
  safe. Mutation-verified.

- **Refactor (Phase 3.4): a tool now declares its own policy axis.** New `ToolDef.Capability`,
  governance metadata like `Effect` so it stays off the provider wire. All 39 built-in tools
  declare; `edict.CapabilityForToolCall`'s name switch drops to a fallback for the surfaces no
  static declaration can cover — forged `forge_<name>` script tools and bridged
  `mcp_<server>_<tool>` calls, whose defs are synthesized per attachment. Adding a tool no longer
  requires an edit in the policy package, which is what let six tools ship dead (above).

  A capability isn't always a constant: eight tools pick their axis from an input field, so the
  declaration carries an optional field name plus a value→axis map. Choosing the fallback is a real
  decision, and the tool's author is the one placed to make it — `artifacts` falls back to its READ
  axis so a garbled call can't gain delete, `mcp` falls back to its INSTALL axis so a garbled call
  can't slip past the grant. `file` deliberately declares no fallback: an op outside its map is
  also outside its schema enum, so deferring leaves it on the unknown-capability path, which
  denies — the right answer for a call nobody can service.

  Resolution order is declaration → plugin capability manifest (M900, for tools whose def crossed
  a process boundary) → name switch. A declaration naming an axis Edict doesn't govern is
  **ignored**, not honoured, and resolution continues: honouring a typo would resolve to an unknown
  capability, i.e. default-deny, silently killing the tool — exactly the failure this field exists
  to end. Tested per-call, so one bogus value in a multi-axis map degrades that call to the
  fallback while its siblings keep working.

  Two parity guards make the migration verifiable rather than hopeful: for every real boot tool and
  every input its schema allows, and again over the runtime-registered set, what the tool declares
  must equal what the switch resolved before. Both held green through all 39 annotations.

- **Refactor (Phase 3.3): one table for per-agent config overrides, one `effectiveConfig` per run.**
  A named agent can retune runtime knobs for its own runs via `ConfigOverrides`, and that surface
  was described in three separate places: a list of valid keys, a validation switch mapping each
  key to a value type, and a hand-written lookup at each point of use. Nothing tied them together,
  so a key could be advertised, pass the agent doctor, and then be silently ignored at run
  time — and the per-site lookups are what let the boot-vs-live drift above accumulate unnoticed.
  Replaced by a single `agentOverrides` table (key, the message the doctor shows, and one `Apply`
  that both validates and assigns), so validation and application cannot disagree about what a
  value means, and by `k.effectiveConfig(ctx)`, which returns the config a run actually sees:
  daemon-wide config, then the operator's live edits, then this agent's overrides. Consumers read
  resolved fields, so reading `k.cfg` inside a run is now the thing that looks wrong. Four
  single-key context wrappers deleted. Operator-visible behaviour is unchanged except the fixes
  above: doctor messages are byte-identical, and a malformed value is still reported and skipped
  rather than zeroing the knob (now covered by a test, along with sibling-typo isolation). The
  plan's other half — grouping `Config`'s field clusters into sub-structs — was dropped
  deliberately; the reasoning is recorded in `docs/REFACTORING-SCAN-2026-08.md`.

- **Refactor (Phase 3.2): `agent.Run` decomposed, 833 → 309 lines.** The agent loop was one
  function carrying twelve concerns, including the system's most safety-critical logic. Split into
  `run_setup.go` (the prologue as pure functions — config validate/normalize, the `task.received`
  provenance map, tool-schema linting, the cached elision summarizer), `run_provider.go`
  (`callProvider` collapses the streaming and non-streaming branches to their one real difference —
  when the reasoning text is known — so the nil-response contract check, error wrapping, and
  ephemeral `llm.token`/`llm.reasoning` publishing are shared by construction rather than by two
  copies staying in sync), and `run_tools.go` (the three tool phases as methods on a new `runState`).
  `runState` owns the prompt-injection causal window, which is a two-sided invariant — finalize
  records *when* a directive-like untrusted observation arrived, gate decides whether a proposed
  action is still inside the window — and reviewing it used to mean reading 300 interleaved lines;
  `directiveActive` is now four lines with a unit test. It deliberately does **not** hold the
  conversation: the loop appends to that from four places and compaction rewrites it wholesale, so a
  second copy would silently drop turns; `finalizeToolJobs` takes it and returns it, pinned by a
  test. New internal tests cover what previously needed a whole run to reach (causal-window decay,
  the M605 denial ladder, loop-guard refusal, refusals short-circuiting execution,
  tool-error-vs-panic classification). Behaviour held constant: kernel + plugins + cmd suites green,
  `kernel/agent` coverage 79.5% → 80.5%.

- **Console: the trust layer.** Alarm surfaces were lying about time and currency. Alerts and the
  dashboard's "Needs attention" now carry day-aware timestamps (`fmtWhen`: bare clock today,
  "yesterday HH:MM", date beyond) and alerts are dismissable (persisted per browser, with a
  show/restore toggle). A journal-backfilled "daemon halted" with no later resume event haunted the
  cockpit after every restart — a restart clears the kernel flag without journaling a resume — so
  the attention helpers now accept the live `halted` flag from `/api/status`, which wins over event
  archaeology. Provider/model fallback status reports `last_ms`; Health anchors its failover message
  to *when* it last happened and downgrades to info past 24h, so yesterday's failover storm no
  longer reads as a live incident. Success/error-rate cards on Dashboard, Health, and Insights label
  their windows, so the three pages stop appearing to contradict each other.

- **Console: humane run titles.** Chat-transcript intents ("User: … Assistant: … User: …") now title
  by their newest user message and composed prompts ("== QUESTION ==") by the actual ask, in Runs,
  Activity, Replay, and the Agents run cards — the lists used to open with
  "You are AGEZT's observability analyst, embedded in a running agent operating system…". Search
  still matches the raw intent; the full text stays in the hover title.

- **Console declutter sweep.** Policy's 36 identical `L4` rows read as one sentence
  ("all 36 capabilities at L4 · allow") with the grid behind a disclosure, and a mixed posture leads
  with the exceptions. Catalog cards show a tool's first sentence with the full doc folded. Roster
  guardian cards dropped the remedy sentence each of them repeated (it lives in the roll-up panel
  that owns the quiet action). Board chips stopped saying the same thing three times, and
  "All agents ()" lost its empty parens. Autonomy folds consecutive same-shaped events (the 16
  built-in skills promoted at boot) into one row with a ×N badge.

- **The operation vocabulary has one home.** The 325 names the daemon answers to now live in
  `kernel/contract/opapi/names*.go`, one constant each, with the documentation that used to sit
  beside the transport's own `Cmd*` alias. The application layer binds those constants into the
  operation's spec, and the CLI, the Web UI's route tables and the Go SDK name the same
  constants. A name is written once in the repository instead of twice, and a ratchet
  (`kernel/controlplane/op_vocabulary_ratchet_test.go`) fails the build when the registry and the
  catalogue drift apart, or when the application layer repeats a name as a literal. The names and
  their values did not change: the wire protocol is exactly what it was.

- **The browser's view of the daemon's rows is the daemon's rows.** The browser wrote **470**
  hand-written types of its own; **126** of them copied a daemon row field for field, and **91** of
  those conflicted with the daemon over **570** fields — **568** of them defensively (the browser
  marked a field the daemon always sends as optional) and **2** of them false promises (the
  browser named a field the daemon may not send). The browser's views are now narrowings of the
  daemon's own rows — a `Pick<Row, …>` or fields whose types are indexed accesses into the row:
  the browser names the fields it reads, the daemon says what they are. The renderer keeps the
  registry's null arm **only on a member the daemon always sends**: such a member carries no `?`,
  so without the arm the browser would read a null as a value, while a member the daemon may omit
  carries the `?` already and needs no second warning. Restoring that arm cost **56** compile
  errors, and the compiler's list is the list of the places the two disagreed — all **56** are
  resolved, and a null the daemon may send is now answered for at the boundary (`?? []`). The
  renderer also carried a precedence bug: a nullable array item was rendered `X | null[]` (an
  array of nulls) instead of `(X | null)[]`. Two new guards hold the line: **3** tests on the
  renderer's rules (`tools/openapi/types_ratchet_test.go`) and **35** compile-time assertions that
  the daemon's field type must fit the browser's view of it
  (`frontend/src/app/api/viewtypes.ratchet.test.ts`), proved to fire by **4** reverted mutations.
  One daemon bug fell out of the binding: the workflow run list dropped the `output_truncated`
  flag its own journal carried, so the canvas's "output (truncated)" hint could never fire — the
  daemon's row now carries it, and the browser's field is the daemon's.

- **The browser's last hand-written views are the daemon's rows.** W5.6 bound the views the
  compiler pointed at; the browser still wrote **358** types of its own, and **153** of them
  copied a daemon row field for field — **98** of them still by hand, across **44** files.
  Measured against the daemon's rows they disagreed over **341** fields: **318** defensive (the
  browser marked a field the daemon always sends as optional), **7** false promises, **6**
  narrowings and **10** fields where the daemon may send `null` and the browser did not admit
  it. Every view that copies a daemon row now names its fields and takes their types from
  that row, and the **40** compile errors the binding produced — the compiler's list of the
  places the two disagreed — are all resolved (**40 → 0**). The browser's live status had
  **no field of its own**: all **69** of its fields were fields of the daemon's status row, so
  it is now a partial view of that row. Two fields the daemon **never sends** are gone — the
  schedule row's `once_at_unix` (only the request schema carries it) and the channel probe's
  `note`; both were always `undefined`. The daemon's terminal cursor is an **empty string**,
  and the pager read it as a cursor: the last page kept offering "load more" and clicking it
  did nothing. A new guard holds the line — the browser may not spell a daemon row by hand
  (`frontend/src/app/api/viewrows.ratchet.test.ts`), with a five-entry ledger for the
  browser's own badge summaries and two teeth: a new copy fails, and a stale allowance fails
  too. Proved by **3** reverted mutations. No Go file changed: the daemon's rows were already
  right, and the browser was the one that disagreed.

### Fixed

- **A model's answer survives a careless server.** An answer that streams in is put together
  correctly when the server repeats the end of a tool call, sends its input before its name,
  leaves out a closing mark or gives the token counts in pieces (OpenAI-compatible servers,
  Responses, Anthropic, Bedrock, Vertex, Gemini, Cohere, Ollama). A call that is repeated runs
  once, and one that the length limit cut off does not run.
- **OpenAI clients get the end as it was.** A run that failed while AGEZT was shutting down was
  reported as finished, and in `/v1/responses` the pieces did not always name the item they
  belong to.
- **The file tool reads and searches exactly.** Reading a range of lines keeps their line ends, so
  the text can be given to `replace` as it is. A list of matches that is cut off always has
  the first ones and says so only when there are more. `replace` refuses a text that occurs
  twice with an overlap. A letter is never cut in half.
- **Saved results are kept when the history cannot be read.** Clearing old files took such a
  file for one that nobody needs.
- **An agent's list of its runs is right.** Helper runs no longer count as runs of their own, work
  that was given up is named as such, and the sum of the day says when it may be partial.
- **A pack whose skill does not start working says so**, in place of reporting success.
- **A time for a daily schedule is taken as `HH:MM` only.** `09:30pm` was taken as half past nine
  in the morning.
- **Many small errors in the console.** An alert that everything is stopped goes away once it was
  resumed, helpers of helpers show among running work, tags and yes/no fields stay as they
  were when a record is saved, code blocks, tables and links with brackets show whole, search
  finds answers that came in one piece, and a chain cannot be renamed over another one.

- **On Windows a save no longer fails because somebody is reading the file.** While an antivirus
  scanner, an indexer or a second AGEZT command had a settings or data file open, Windows refused
  to replace it, and the save failed with "Access is denied". And where the refused replacement was
  worked around, the file was gone for a moment, so that whoever read it then found nothing. Now
  AGEZT waits up to two seconds until the file is let go, for saving and for reading.

- **The budget guardian names the right sum.** Near a daily limit of $5 it told the owner "$9.78
  of $50 remained". It was given the numbers in the daemon's own unit, and the model misplaced
  the point. Orders, and the agents' own list of runs, now give dollars. That list also says where
  the day's money went, by agent and by run, which the guardian had to piece together before.
- **An agent that reads a long page gets the part it needs.** With `browser.read` it saw the
  menus first, could not read on after the cut, and wrote its own program to fetch the page
  again, each time asking you. Now the page's own content comes first, `find` returns the parts
  around a text, and `offset` reads on.
- **A long answer is no longer handed over half done.** When a model reached the length limit
  of a reply, AGEZT took what was there as the finished answer. Now it lets the model go on
  and puts the parts together. A tool call that was cut off does not run: the model is told
  to do it in smaller pieces.
- **Claude models since 4.6 work with a thinking limit and an effort.** AGEZT asked for
  thinking in a way that they refuse, and sent sampling settings that Claude 4.7 and later
  refuse. All Claude models since version 4 also get room for longer replies, 16,000 tokens
  instead of 4,096: newer ones think by themselves, and that counted against the answer.
- **A model that is stuck no longer runs up the bill.** A call made more than five times with the
  same input was refused, but the model could go on asking for it for up to 300 steps. Now it
  is told to answer with what it has, and if it still repeats itself the run ends and says why.
- **`/stop` reaches work that goes on after a restart.** AGEZT picks up what a restart cut off,
  but `/stop` in the chat answered "Nothing is running." and the work went on. Now it ends it,
  for the person who asked for it.

- **Work that goes on after a restart knows what it had already started.** A command or a message
  that the restart cut off was simply done again. Now the agent is told which calls were under
  way, and to check before it repeats one that changes or sends something.

- **Another attempt does not do the work twice.** With `--assure`, when a check found
  something missing, or when an agent with a retry policy failed in the middle, the next
  attempt was told the task and nothing of what had been done: a letter went out a second
  time. Now it goes on in the same conversation, also for helper agents. And the check sees
  the log of the tool calls next to the answer. It saw only the answer before, and had
  finished work done again because "done" is no evidence.

- **A task that must get done goes on where a restart cut it off.** With `--assure`, a schedule
  or order that checks its result, or an agent that tries again after a failure, the work began
  again with the first attempt: what it had done was done twice, and what the check had found
  missing was forgotten. Now it goes on with the same attempt, its conversation and that finding.

- **A guardian or standing order rests over a restart too.** The time since it was last woken was
  forgotten, so each restart could start it again at once.

- **Voice needs only an address.** With `AGEZT_STT_URL` or `AGEZT_TTS_URL` but no model, it stayed
  off and only the log said so. Now the usual models are taken, `whisper-1` and `tts-1`.

- **Pictures, PDFs and the natural voice work in the console.** Its own security policy refused
  every picture and PDF that an agent made, and every spoken answer of a speech service; Voice
  said "Speaking" and nothing was heard. Now they are shown and played. When an answer still
  cannot be played, the voice of the browser says it. Recordings of Safari keep their format.

- **The delivery log and the Sandbox page tell what happened.** They read fields that the daemon
  does not send: every notice that had arrived was shown as "Failed with no answer", and every
  program as "Unknown agent ran a program with a tool". Now they name the address, the program,
  how it ended and its run.

- **A delivery that failed no longer repeats the address in its error.** The address of a webhook
  often carries a secret.

- **Stopped work is no alert.** "A run failed: context canceled" was shown for work that somebody
  stopped, and for work that a restart cut off and that went on afterwards. Work that does not go
  on after a restart is now an alert, with the reason.

- **The journal says "changed an agent" only when one was changed**, not seven times at every start.

- **The Journal, Home and Jarvis pages use plain words** for what happened and who did it, and no
  longer show the text that a trigger adds to the task of an agent.

- **A plugin made as the documentation says works.** Its tools were always refused, because they
  named no policy. Now they are governed as `plugin.call`: allowed on an open installation,
  asked first on a guarded one.

- **A plugin that ends is started again** with the next call of its tools. Before, they were gone
  until AGEZT was restarted. `agt doctor` and `agt plugin list` name a plugin that did not start.

- **Removing a pack takes only what the pack brought.** `agt market uninstall git-workshop`
  switched off the git skill that every home has. What another installed pack uses stays too.
  A skill that was switched off this way comes back with `agt skill promote <id>`; `agt skill list`
  shows its id.
  A pack with an MCP server that is already set up can be installed, also a second time.

- **Two marketplaces on one host are two.** The second took the place of the first and of the
  key its signatures were checked with.

- **The keys of the APIs stay the same.** `openai.token` and `rest.token` were made anew at every
  start, so every client lost its access. Delete the file and restart to get a new key.

- **A stream that is cut off is an error in the SDKs**, not a run that ended without an answer,
  and a long silence of the model no longer cuts it: the server sends a sign of life every 25
  seconds.

- **Two daemons never write one history.** One that was stopping no longer answered, but still
  wrote; one that was started in that moment wrote into the same journal. Now it waits.

- **`agt backup` only reads.** While AGEZT ran, it could take a line that was just being
  written for a damaged one, and cut it off.

- **The provider that you choose is the first one at once.** When another one with a key was
  chosen while AGEZT ran, the old one stayed first until the next start.

- **A restored backup starts.** Keys are not in a backup, and without the key of its provider
  AGEZT refused to start, so there was no console to give the key in. Now it starts, says what
  is missing, and the same goes for a provider that is no longer known or signed in.

- **A damaged backup restores nothing.** Half of it was left in the new home, and no other
  backup could be restored there.

- **Lost history is reported.** When a damaged part of the journal had to be set aside, `agt
  doctor` still called the journal complete. Now it names the file, and the console has an alert.

- **A key file from another computer** is explained: which file it is, and what to do.

- **`agt update` and the install scripts** also read a list of checksums that was made on
  Windows, which marks names with a star.

- **`agt workboard` takes the ids that it shows**, and words of a title. Every command refused
  the short ids of its own list.

- **A board task survives a restart.** The agent went on with its work, but the task stayed
  "running" for ever. Now it is closed when the work ends, and a task whose work cannot go on
  says so. **On existing installs** the first start closes the tasks and workflows that were
  left "running" by earlier restarts.

- **A workflow that a restart cut off is shown as failed**, not as running for ever.

- **A workflow that fails is among the alerts of the console.** Before, one that started by
  itself could fail every day and nobody was told.

- **A step passes on any text.** A quote or a line break in what a step gave broke the
  arguments of the next tool, and a page or a model could add fields to them. Text now stays
  text.

- **Workflows say what is wrong:** input that is not valid JSON is refused instead of taken as
  text, a page that answers with an error is named by its status, and a comparison without a
  number names the empty side.

- **What guardians find reaches you without a chat.** With no channel connected they had no way
  to tell you. Now the message is among the alerts of the console, also when a channel does
  not take it.

- **The routing guardian can do its work.** It was told to change a setting that its tool does
  not know. The `overseer` tool now shows the chains of models and puts a failing model last;
  it cannot add or remove one.

- **`agt agent repair` names the run that repairs**, and tells the agent when there is no
  evidence instead of pointing at an empty list.

- **A command that ran out of time, or that you stopped, really ends.** On Windows and macOS
  only the shell was ended, and the programs it had started ran on. A command that leaves a
  program in the background is no longer reported as failed.

- **The shell on Windows.** Names such as `çay.txt` came back garbled. Of a command with
  several lines only the first one ran, without a word; now nothing runs and the agent is
  told how to do it.

- **The file tool.** `write` without content emptied the file; now it is refused. `glob`
  understands `**/*.md`, `src/*.go` and `*.{ts,tsx}`, which found nothing. `replace` works in
  files with Windows line ends. Files that are not text are named as such, and search leaves
  out `.git` and `node_modules`.

- **Tools say what is wrong.** A wrong value or field is answered with the ones that exist,
  a blocked address with the setting that allows it, and a PDF is not read as a page.

- **A run that goes on after a restart is shown as running**, not as failed.

- **With `AGEZT_TOOL_DISCOVERY_MAX`, tools that `tool_search` finds can be called.** They
  were named to the model and then not offered.

- **Agents remember.** A memory reached the model only when a word of it was in the question,
  letter for letter: "what do I drink?" did not find "the user drinks tea", and a question in
  another language found nothing. Now each run is told the short facts and preferences,
  within about 500 tokens, and the search takes forms of a word and prefers rare words over
  "the". Each line has its date, so that the newer of two that disagree holds. What an agent
  noted after reading a page or a message is told only when it fits the task.
- **Skills come when they are asked for.** One everyday word, such as "write" or "what", put
  the whole text of an unrelated skill into the prompt. Now a skill is loaded when the task
  names its field, and each run has a one-line list of its skills to load others from.
- **A good skill is no longer taken out of use** because a provider failed, the budget was
  used up or you stopped the run. Only a run that got lost counts against its skills.
- **What you wrote into memory stays.** It expired after 180 days without a word. What an
  agent writes down on purpose stays for a year in place of 60 days.
- **A damaged memory, skill or world file no longer stops the start.** It is kept under
  another name, and AGEZT says so.
- **The numbers that `agt memory` and `agt skill` list are taken** by `forget`, `show` and the
  others, and so is a word of the memory or the name of the skill. An agent can use a
  skill's name too, as the texts of the skills say.

- **Standing orders and workflows wake on events by name.** An order on `task.failed`,
  `task.completed`, `budget.exceeded` or `provider.fallback` never started: the name was
  compared with the internal address of the event. **This changes existing installs:** the
  Budget and Routing guardians, which listen to such events, now start for the first time,
  at most once in eight hours each. (One event had its name wrong in the Budget guardian.) Pause them with `agt standing pause budget` if you do
  not want that. No order or workflow is started by work that it led to itself.
- **A time rule that fits no time is refused.** `--cron "99 9 * *"` was taken and never ran.
  Older orders with such a rule are shown as unable to run. Day and month names work:
  `0 9 * * mon-fri`.
- **Running a paused schedule by hand does not switch it on again.**
- **Lists say why a run failed,** in `agt runs`, `agt schedule` and the console, in place of
  "failed (error)".
- **A new schedule in the console is not given to a guardian.** The form chose the first
  agent of the list by itself.

- **A repair no longer damages the agent.** Models sometimes quote the example they are
  shown. The example was then taken as the answer, so the agent's soul became
  "<full revised system prompt>", its model "<primary model>", and the routing got such
  names too. A quoted or half filled in example now changes nothing, for a doctor and for
  self-repair in the console. An agent this happened to shows such words in angle
  brackets: write its soul, model, backups and kind of work again, look at its own
  settings (`AGEZT_MAX_ITER` may be 6), and remove "<task type>" under Routing.
- **The page of a repair.** A paused agent can be resumed there after you decided: the page
  used to ask for the decision for ever and had no button for it. The buttons that ask the
  manager open the message they write; before, nothing was seen to happen. A message that
  could not be sent stays in its field. A list of agents that could not be read is no
  longer shown as "the agent is gone". An agent without attempts left counts as one that
  needs you. When a manager hands a repair on, the manager is named as the one who
  answered, not the agent it chose. The activity of an agent says why its work failed;
  it said "failed" when only the error was known. An alert on a channel no longer calls
  every failed step of a repair a failed repair of settings. Pausing or retiring an agent
  that has a schedule or a standing order no longer reports its settings as wrong.

- **An audit of the whole daemon: what services answer is read, and edge cases hold.**
  - Channels: an answer a service refuses with "200 OK" and an error inside (Telegram,
    DingTalk, Feishu, WeCom, Zalo, OneBot) counts as not sent, so it is tried again. LINE
    sends all of a long message, not its first five parts. Mastodon misses no mention when
    ids get longer. IRC and Nostr leave nothing running after a reconnect, and
    Nostr answers only what is addressed to the bot. Strangers can
    no longer push known messages out of the memory that keeps one from being answered
    twice.
  - Secrets: Slack and WhatsApp send their token only to their own hosts, also after a
    redirect; the Teams address and the Telegram token stay out of errors; a memory
    gateway key does not follow a redirect to another host; `PGPASSFILE`, `*_PASS` and
    `*PASSPHRASE*` are not handed to commands.
  - Models: an error a provider sends inside a good answer is an error (Anthropic, Vertex,
    Ollama); a prompt Gemini refused says so; a stream that skips its closing mark keeps
    its text and tool calls; a stream cut in the middle is noticed (Bedrock, Responses).
  - Files: code, a sandbox and a skill cannot reach outside their own folder through a
    link; on Windows a link is refused before the file it points to is emptied.
  - Work: tool calls still waiting for their turn do not start after a run is cancelled; an
    update reports how many runs it really waited for; bulk delete respects the fleet
    lock; cloning an agent does not change the original's settings; very large numbers of
    days, seconds or money no longer wrap around. A schedule cannot be changed to a tool
    its agent may not use. The `db` tool returns at most 500 records at once.

- **Channels lose and leak less.**
  - Mail: a sender written as `Name <address>` works with strict servers; a mail is not lost
    when the journal cannot be read for a moment; a silent POP3 server no longer holds up
    the shutdown.
  - Matrix: an empty position from the server no longer makes the bot start over; waiting
    for a busy server has an end; odd media addresses are refused.
  - An approval answered twice at the same moment counts once. A sign-in answer (OAuth)
    can be used once. Error messages no longer show tokens or passwords in an address.
  - Answers to pictures and voice messages without text stay in the conversation, and a
    message with emoji is never cut longer than the channel allows.

- **Agents that repair themselves.** The person or agent named in the repair policy is now
  asked first. A decision of somebody an incident was handed to is carried out; before, it
  was thrown away. An incident is handed on at most three times and never twice to the
  same one. A fault in the search for broken agents no longer blocks their repair for good.

- **`agt doctor --repair` says when it could not do everything.** It reported success also
  when a schedule, standing order or guardian could not be changed.

- **Work on other machines stops when its folder is missing.** After a failed change of
  folder, a command such as `a; b` still ran `b` in the wrong place. Settings for passing
  on variables and secrets no longer apply to places they were not made for, and a
  link in place of the folder for secret files is refused.

- **An exported journal always checks out**, also when something was written meanwhile or
  the clock was set back.

- **The console no longer shows an older answer over a newer one** in files, data and the
  pages that refresh by themselves. In first setup every kind of task can be switched off,
  and closing a channel's window ends the waiting for its sign-in.

- **QQ, WeChat and Zalo can be connected in the console.** They were in the list of
  channels, but their window was empty: they had no settings there. The window of every
  channel now also marks what must be filled in before it counts as set up.

- **Microsoft Teams takes an address alone.** The help asked for addresses separated by
  commas, but an address without a name in front was ignored without a word, or cut at
  its first "=". Now both `https://…` and `general=https://…` work.
  **An address you once typed without a name starts to get messages with this version.**

- **Channels say what they need.** WhatsApp counted as set up without the app secret, and
  Zalo without an address for incoming messages, although neither starts then. A
  channel whose incoming messages are all refused, because a secret is missing, no longer
  counts as one you can write to. The
  verify token of Google Chat was called optional, although without it every incoming message
  is refused. SMS has a field for the public address that Twilio signs. All texts of the
  channels, of Execution Profiles and of the local checks of
  `agt doctor` are in plain words. A single sign-on profile that is not set up no longer
  counts as a way to sign in to AWS without a stored key.

- **The browser switches in Config Center work.** The console saves a switch as "on", and
  the six for browser actions counted only as "1", so switching them on did nothing.
  **If you once switched them on in the console, they take effect with this version.**
  "Allow everything" and the AWS sign-in through a program still work only as `=1` in the
  environment, and now say so. `AGEZT_SANDBOX_NO_NET` and "Tools that agents write"
  also understand the other words for on and off.

- **Health and settings are explained in plain words.** The texts of the Health page and
  `agt doctor`, and the names and help of most settings, no longer need knowledge of the
  code. Scripts that search the text of `agt doctor` may need a change; the names of the
  checks and the settings are the same.

- **First setup shows what it opens.** Setup covered every window and message it opened:
  "Sign in with ChatGPT" asked its question behind the page, so nothing seemed to happen,
  and errors could not be seen. While it waits for the sign-in there is also a link to the
  page, for a browser that blocked the new tab.

- **Dialogs open in the middle of the window.** The command palette (Ctrl+K) opened below
  the fold, so the screen only went dark, and the "Stop everything" question sat in a
  corner.
- **The console no longer shows what it does not know.** A folder that is not there was
  answered with invented sample files; reads that failed looked like empty lists on
  Jarvis, Reflect, the workflow history, the marketplace sources and the stored keys;
  the cost under a chat answer was off by a factor of 100,000; sandbox dates showed 1970.
- **A workflow that failed to load can no longer be saved over** with an empty graph.
- **Data and Files keep to the list you chose.** An answer that came late could show one
  list's records under another.
- Text and code previews follow the light theme, folded parts are out of reach of the
  keyboard, and unticked boxes can be seen in the dark theme.

- **A channel that cannot get in says so.** A wrong password or token looked like a quiet
  channel: Telegram, email, Signal, IRC, Twitch, Mastodon and Nostr tried again for ever
  without a word, and Matrix stopped and asked for a restart. `agt doctor`, `agt channel list` and the console's Channels
  page now name the account and the reason, and an outage of over a minute is journaled
  and alerted once. A channel that stopped shows why, instead of asking for a restart.
- **An answer that cannot be delivered is no longer lost in silence.** The error was dropped
  in nearly every channel, so whoever wrote got nothing and nobody knew why; WhatsApp even
  noted the failure as a message sent. An answer is now tried again when the service was
  not reached, and otherwise journaled with its run, alerted, and shown in `agt doctor`,
  `agt channel list` and the console until the next one is delivered.
- **An alert or briefing that could not be sent is tried again**, for up to 13 minutes, when
  the channel's service was not reached: one that fell into a short outage never arrived.
  One that is lost all the same is noted with the channel, like a lost answer.
- **What could not be saved is said.** Pulse's cadence, dial and quiet hours were
  confirmed although they would be gone after a restart, and a secret was called deleted
  from the config center although it was still in the vault.
- **A network that is down at start no longer ends Matrix, nor has old messages answered.**
  Matrix gave up until the next restart; Mastodon and POP3 took their backlog for new.
- **An IRC nick that is taken is reported and tried again** instead of waiting for ever.

- **Mail over IMAP is read.** The channel logged out right after it had logged in, so with
  IMAP, the default, no mail to the agent was ever seen and nothing said so. It now
  fetches the unread mail of the allowed senders from the last day and leaves everybody
  else's untouched and unread.
- **An attached file is no longer taken for the instruction.** In a mail with an
  attachment, the text of the file could be read instead of what the sender wrote.
  Out-of-office notes are not answered any more.

- **The daemon starts faster on a long history, and `agt` commands answer sooner.**
  Every start still checks the hash of every event, now on several cores: 3 seconds
  instead of 5 with a journal of 313 MB, on three cores. `agt journal verify` takes 2 to
  3 seconds there instead of 4. The status, which every command asks for, no longer
  counts the provider fallbacks in the whole history each time: 0.06 seconds instead
  of 0.4.

- **A long history no longer slows every tool call down.** The check that compares a
  tool call with earlier failures decoded the whole journal each time, 2 to 3 seconds
  on one of 313 MB, although it uses only the newest 4096 decisions and results. It now
  reads just those, with the same answer: about a tenth of a second, or half a second
  where so few tools were used that it has to look through all of the history. The spend cap on
  delegation, `journal stats`, `journal export`, `reflect`, the replay of `agt pulse`,
  the journal maintenance task, the proof of a task and the repair history no longer
  decode the events they do not use.

- **The conductor's verifier no longer fails open (W5.48).** When the
  **verifier model itself** was unreachable, the critique returned
  `("pass", "verifier unavailable: …")` — so an answer **nobody verified** was
  recorded as verified. The rule now **fails closed**: an unavailable verifier
  refuses the answer. The comment above it said *"don't block the run on the
  critic's own outage"*; the consequence was not that the run continued, it
  was that the outage **passed** the answer.

- **A clean code execution is no longer accepted without asking the verifier
  (W5.48).** The runnable-code branch set `verdict = "pass"` with the reason
  *"code ran cleanly"* and **never asked the verifier model**, while the LLM
  path — an answer with no runnable code — always asked it. The code branch
  was meant to **supplement** the critic, not replace it; it is now followed
  by the critique, and the execution and the verdict are two axes: the
  execution says whether the code ran, the verdict says whether the answer is
  accepted.

- **A code execution that never ran is no longer recorded as a clean one
  (W5.48).** `ran == false` — the executor was never entered — fell through
  the switch into the default and was recorded as `ex.OK = true` with the
  reason *"code ran cleanly"*. It now fails with *"code execution was denied
  or did not run"*.

- **The self-repair coordinator no longer swallows its own escalation
  (W5.48).** A **nil** repair source was called anyway — a method call on a
  nil interface. The panic firewall contained it, but the firewall unwound
  **straight past the escalation**, so the agent that could not be repaired
  was never escalated to the mailbox: the fleet's health loop lost exactly
  the signal it exists to raise. A nil source is now refused with a readable
  error that flows through the ordinary escalation path.

- **A retired agent is no longer reported as paused (W5.48).** A profile that
  was both retired and disabled answered *"is paused"*; retired is the
  stronger statement — the agent is **done**, not temporarily sidelined — so
  the retired check now comes first.

- **The workboard's retry no longer drops the caller's context (W5.48).** The
  retry was started from a fresh `context.Background()` instead of the
  caller's, so the caller's cancellation, its deadline and its context values
  were dropped. The retry now continues the caller's context. **No shipped
  behaviour changes** — the one production caller already passed
  `context.Background()` — so this removes a latent trap rather than fixing a
  live symptom.

- **The research pass's per-query result count now has a ceiling (W5.48).**
  Three of the four research knobs were capped (`MaxSubQuestions` 8,
  `MaxSources` 20, `MaxVerifyClaims` 12) but `ResultsPerQuery` was not, and it
  is the per-sub-question search `limit` inside the fan-out — so the results
  requested were `sub-questions × ResultsPerQuery` with one of the two
  factors unbounded. The ceiling is **twenty**, matching `MaxSources`'s own.

- **The agent gateway is the daemon's transport, and it is closed before the
  kernel (W3.67).** The gateway was built inside the kernel's startup, which
  made the kernel import an inbound transport it does not own, and gave every
  kernel — the primary and every tenant — a gateway of its own over a socket
  path that was never published anywhere, so nobody could reach it. The daemon
  now builds **one** gateway over its own ports (bus, memory, roster, config
  center, journal), starts it, and closes it **before** the kernel — the
  gateway's audit trail is flushed on close and that flush appends to the
  kernel's journal, so the order is now a guarantee rather than an accident.
  The kernel's `AgentGateway()` accessor, which had no caller at all, is gone.

- **The gateway's audit record is no longer dropped (W3.67).** The record's
  actor was the token's *parent* id, which is empty for a top-level token —
  the only kind `agt token create` mints — and an event without an actor is
  rejected by the journal, so every access made with a CLI-minted token was
  recorded nowhere. The trail that answers "who used which capability" was
  empty. A top-level token is now charged to itself.

- **The gateway accepts the memory's type in any case (W3.67).** The type
  vocabulary is upper-case and validates strictly, so a client that wrote
  `"fact"` was refused with a write error for a type that exists.

- **The gateway's five uncalled symbols are now marked as what they are
  (W3.67).** `CreateSubprocessToken`, `CapsIntersect`,
  `CapabilityChecker.CheckAny/CheckAll` and `AuditLogger.LogSync` had no
  production caller — only the package's own tests — so they moved to
  `kernel/agentgw/testonly_test.go`, where the dead-code gate can see that
  they are test-only instead of the tree carrying them as live API.

- **A published tree is never half-written and never lost (W5.4a).** The
  marketplace cache and the skill bundles were written into a staging
  directory and swapped in — but the staged files were never fsynced, and the
  swap deleted the old tree *before* renaming the new one over it, so a
  rename that failed (Windows refuses a rename while a scanner holds a handle
  on a file in the tree) left the caller with nothing: the content was
  deleted, not moved. Both now go through one shared policy
  (`internal/dirswap`): the new tree is written through the platform's atomic
  writer, the old tree is **moved aside**, the new one renamed into place,
  and the old one removed afterwards — and a publish that fails moves the old
  tree back, so the destination is never left missing. The
  forbidden-call allowlist is now **empty**.

- **The control plane no longer reaches the toolbox module (W5.4b).** The
  control plane is an adapter, and an adapter reaches the app layer's typed
  operations, never a module — but it imported the toolbox module and built
  its operations' schema from the module's rows. The toolbox now has the
  board's shape: a contract (`kernel/contract/toolboxapi`) owns the rows, the
  port and the answer a daemon without a toolbox owes; the module implements
  the port and re-exports the rows as aliases; the daemon — the composition
  root — hands the port over. The app layer no longer imports the module at
  all, and the import ratchet goes **7 → 6**.

- **A daemon without a toolbox says so (W5.4b).** "The toolbox is not
  available on this daemon" and "this machine has no tools" are different
  facts, and the first was reported as the second: the reads answered with an
  empty inventory. The install also published "install requested" before it
  knew there was a toolbox to install through — so an install that could not
  run was journaled as requested. The reads and the install now answer that
  the toolbox is not available, and the install refuses before it publishes
  anything.

- **The control plane and the REST surface no longer reach the update module
  (W5.4c).** Both are adapters, and an adapter reaches the app layer's typed
  operations, never a module. The REST surface's comment even said it was
  "decoupled from kernel/update" while importing it. The update engine now
  has a contract's port (`kernel/contract/updateapi`), the module implements
  it, and the daemon — the composition root — hands it over. The import
  ratchet goes **6 → 4**.

- **A failed checksum no longer crashes the daemon (W5.4c).** The mismatch
  message sliced the two hexes (`want[:8]`), and the *wanted* hash comes from
  a manifest, which may carry a hash shorter than eight characters — so
  reporting a failed checksum panicked, in the error path. A POST to
  `/api/v1/update/apply` with a short `sha256` reached it directly. The
  message now truncates the hashes instead of slicing them.

- **There is one current version in the tree (W5.4c).** The update module kept
  a second copy of the running version next to the brand's, and the two could
  drift. The brand's version — the one the build stamps — is now the only
  one.

- **The channel guard no longer names the bus (W5.4d).** The channel package is
  a contract and the bus is the platform, and the guard — the function that
  keeps one malformed inbound message from crashing the daemon — reached the
  platform to journal the panic it recovered. It now takes a one-verb port
  (`Publisher`) that the bus satisfies, and the import ratchet goes **4 → 3**.

- **A broken publisher can no longer crash the daemon (W5.4d).** The guard
  journals the recovered panic from inside the very `recover` that contains
  the damage, so a publisher that was broken in its own right — a nil bus
  behind a non-nil interface, or one that panicked — ended the process the
  guard exists to protect. The publish is panic-safe on its own now.

- **A daemon with no publisher says the failure was not recorded (W5.4d).**
  The guard reports whether it attempted to journal a recovered panic. With no
  publisher configured there is nowhere to publish to, and the guard does not
  pretend otherwise: it recovers the panic and reports that nothing was
  recorded, instead of raising a panic of its own on every error event.

- **The system tasks no longer name the kernel (W5.4e).** The seven scheduled
  maintenance tasks took a live kernel and asked it nine questions — the
  kernel was their API — which made the cadence module depend on the runs
  module. They now run against the contract's port set
  (`cadenceapi.SystemTaskPorts`), which the kernel hands over. The import
  ratchet goes **3 → 2**.

- **A daemon without a capability says so (W5.4e).** "This daemon has no
  memory" and "the memory is empty" are different facts, and a maintenance
  job that reported the second one was reporting a store it never looked at.
  Every task that needs a capability now refuses by name — memory, journal,
  artifact index, roster, catalog library, reload path, publisher.

- **The scheduled collect holds one verb, not the artifact index's ten
  (W5.4e).** The index's `Collect` deletes entries and `SetRefGuard` switches
  off the journal's protection of the bytes the journal still names; the
  collect task needed the first and had no business holding the second.

- **The catalog sync's failure no longer crashes the daemon (W5.4e).** The
  failure message was built from the reload's error without checking it, so a
  reload that answered no catalog *and* no error would have dereferenced a
  nil error in the error path. The message is now built from what the port
  actually answered.

- **The stale documentation is archived, and it says where the live answer is
  (W5.4f).** Nineteen documents in `docs/` described the tree as it was —
  package paths that no longer exist, a handoff plan the living one replaced,
  plans that shipped. Each now carries an `ARCHIVED` banner naming its
  canonical successor, and the index catalogues them in one section.

- **A document nobody lists is now a gate failure (W5.4f).** `CONSOLE-IA.md`
  sat in `docs/` and in nobody's index: a live document, pinned by a frontend
  test, invisible to a reader. `tools/docsindex` now checks that every link in
  the index points at a file that exists, that every document in `docs/` is
  listed, and that an archived document is listed only under the archive
  section. Run it with `make docs-index`.

- **A crash can no longer truncate the marketplace signing key (W5.4g).**
  `agt market keygen` wrote the operator's signing key with a plain
  `os.WriteFile`, so a crash mid-write left a truncated key file — and a
  truncated signing key is an unrecoverable loss, with no error to show for
  it. The key and its public half now go through the platform's atomic
  writer: the file on disk is either the whole key or not there.

- **The CLI's file writes are no longer invisible to the architecture gate
  (W5.4g).** The forbidden-call rules exempted the whole root layer, so every
  `os.WriteFile` in `cmd/` escaped the gate — including the signing key's.
  The exemption is now rule-aware: a binary may still spawn a process and
  call an API, but a file it writes is a file the daemon may read back, so it
  is counted. The fifteen remaining CLI write sites are listed in the gate's
  ratchet and can only go down.

- **`agt doctor --repair` now writes the memory store the way the daemon
  writes it (W5.4h).** The doctor repaired the daemon's own `memory.json`
  with a plain `os.WriteFile` — its own format, its own permissions, and a
  truncate-in-place write, so a crash mid-repair could leave an empty store
  where a record set had been. It now goes through the store framework
  (`filestore.Save`), which is the platform's atomic writer: the file on disk
  is either the whole store or the previous one, and the CLI's bytes are now
  byte-identical to the daemon's.

- **The CLI and the daemon share one rollback catalog (W5.4h).** `agt
  rollback` carried its own copy of the catalog format *and* its own writer —
  one with the fixed `"<path>.tmp"` scratch name that two concurrent writers
  race on. It now uses the platform's catalog writer and aliases the
  platform's types, exactly as the web UI already did, so the two sides
  cannot drift apart. The CLI's second, duplicated atomic writer is gone; the
  platform's is now exported and shared.

- **An installed plugin binary appears complete and executable, or not at all
  (W5.4h).** `agt plugin registry --install` wrote the binary the daemon
  *executes* with a plain `os.WriteFile`, which truncates the target in place
  and does not change the mode of an existing file — so a re-install over a
  file whose mode had drifted left the binary non-executable. It now goes
  through the atomic writer, which chmods before the rename.

- **The forbidden-call ratchet for the CLI is down to nine (W5.4h).** Six of
  the fifteen counted CLI write sites were writes to files the daemon reads
  back; they are gone. What remains is named in the evidence: one streaming
  write that needs a platform addition first, one transient probe, and seven
  exports.

- **The CLI's exports are no longer half-written files (W5.4i).** The skill
  bundles, the registry index, the artifact, the journal bundle, the fetched
  peer artifact and the plugin scaffold were written with a plain
  `os.WriteFile`, which truncates the target in place. Two of them were
  **silent**: nothing verifies an exported artifact or a fetched peer
  artifact, so a truncated file looked fine and was wrong. They now go
  through the platform's atomic writer, so the file on disk is either the
  whole thing or not there — and the `0600` mode is re-asserted on every
  write, not only when the file is first created.

- **The forbidden-call ratchet for the CLI is down to two (W5.4i).** What
  remains is named in the evidence: the backup archive (a stream, which
  needs a streaming atomic write first) and the doctor's writability probe.

- **A failed backup no longer destroys the operator's last good archive
  (W5.4j).** `agt backup` wrote its tar+gzip archive with a plain
  `os.Create`, which truncates the target in place: a crash mid-stream left
  a torn archive, and a failed backup then **removed** the output — so the
  operator ended up with neither the new archive nor the old one. The
  platform gained a streaming atomic writer, the backup uses it, and the
  cleanup is gone: under an atomic write the previous good archive is still
  there, and deleting it was destroying exactly what the operator needed.
  The archive is now also written `0600` instead of the umask's `0644`.

- **The forbidden-call ratchet is zero, and the rule that counts it now sees
  `os.CreateTemp` (W5.4k).** The gate that counts the writes which bypass the
  platform's atomic writer knew only about `os.WriteFile` and `os.Create` —
  so a package could move its write to a temp file, the count would fall, and
  **no new guarantee would exist anywhere**: the number was reporting less
  than it claimed to report. `os.CreateTemp` is counted now too, because a
  package that creates its own temp file is hand-rolling the atomic writer,
  and that mechanism belongs in one place (`internal/atomicfile`). The two
  writes that were hiding behind the blind spot moved: the doctor's
  writability probe now goes through the canonical writer (it is a *sample* of
  a write to that directory, so it must use the same writer a real file
  would), and the file tool's own copy of the atomic writer is gone — it keeps
  its mid-write failure seam, but through the canonical writer's callback
  instead of a second implementation. The forbidden-call allowlist is now
  empty.

- **The control plane no longer reaches into the runtime to build a run
  (W5.4l).** The adapter named **seven** of the runtime's run-decoration
  symbols — the agent's profile, the wake provenance, the cost ceiling, the
  model chain, the tool allowlist — and built the runs itself, in the
  module's language. The wake provenance and the tool allowlist are
  **decisions about a run**, so their rows moved to the contract layer (one
  row, one spelling; the runtime keeps aliases), and the **application**
  layer now owns the decoration (`kernel/app/runs.Decorate` and its
  siblings). The host asks the application for it. The adapter names **four**
  runtime symbols now instead of eleven, and two of its files no longer
  import the runtime at all. One fix came with it: an empty model chain is
  now a no-op instead of a panic.

- **The control plane names the runtime only as a handle (W5.4m).** It held
  four runtime symbols — the kernel handle and three module rows — and now
  holds one. The council's rows turned out to be **contract rows already**
  (the reasoning module's api package re-exports them as aliases), so naming
  the contract directly is a spelling change, not a conversion; the reaper's
  rows were the exception and moved to the contract layer, where the rows
  that cross the boundary belong. The module's api package re-exports them
  as aliases — one row, one spelling — and **two of the control plane's
  files stopped importing the runtime at all**. What is left is the handle
  itself; closing the edge needs a port in the application layer, and the
  adapter now knows no module row at all, so that work is mechanical.

- **The council's wiring moved into the application (W5.4n).** The control
  plane was not deciding anything with the kernel — it was *wiring* the
  council's panel, its seating, its convening and its conductor, and wiring is
  the application's business. The council's ports now live in
  `kernel/app/council`, the shape `app/catalog`, `app/providers` and
  `app/runs` already use, and **six** kernel verbs left the adapter: the host
  now says one sentence about the council — *here is the handle*. A
  verb-grained guard holds the wiring where it belongs, because no
  behavioural test could: the wiring would work exactly as well in the wrong
  layer.

- **The roster's wiring moved into the application (W5.4o).** The roster was
  the busiest family the control plane had: **eight** kernel verbs named in
  **28** call sites across **seven** files, all of it port filling. The
  roster's ports now live in `kernel/app/roster` (`ProfilePortsFromKernel`),
  and **no roster verb is named in the adapter's production code** any more.
  The guard that holds this is no longer a hand-written list: it reads the
  kernel's own roster accessors, so a roster verb added to the kernel is
  guarded the day it lands, and a verb the kernel does not have cannot sit in
  the list pretending to guard something. The matcher also sees a verb that
  leaves the adapter as a **method value**, not only as a call.

- **The standing family's wiring moved into the application (W5.4p).** The
  standing library is the daemon's file: the daemon opens it and hands the
  kernel a contract port, and a daemon with no library holds a **nil** port.
  The adapter carried that discipline itself, spelled out twice, and a third
  surface that forgot it would have called into nothing. The standing ports
  now live in `kernel/app/standing` (`PortsFromKernel`), the application spells
  the nil-check once, and **four** kernel verb sites left the adapter's
  production code. The adapter no longer hands the kernel handle to an
  application constructor: it hands the application a four-method view. The
  guard's standing rule is derived from the kernel's own method set, so a
  standing verb added to the kernel is guarded the day it lands.

- **The schedule family's wiring moved into the application (W5.4q).** The
  schedule library is the daemon's file, exactly like the standing library: a
  daemon with no schedule library holds a **nil** port, and the adapter was
  carrying that discipline **five** times — in three files — plus three places
  that handed the raw store to an application constructor. The schedule ports
  now live in `kernel/app/schedule` (`PortsFromKernel`), the application
  spells the nil-check once, and the schedule family's kernel verb sites left
  the adapter's production code. The per-request (routed tenant) kernel is
  bound too, so the creation service is built from the kernel the request
  arrived on.

- **The workflow family's wiring moved into the application (W5.4r).** This is
  the first family whose application holds the **handle itself**: the workflow
  services save, restore, enable, remove, draft, refine, run and test
  workflows, and the kernel is what does those. The ports now live in
  `kernel/app/workflow` (`PortsFromKernel`), and **thirteen** kernel verb
  sites left the adapter's production code — the adapter no longer hands the
  handle to an application constructor at all. The execution host's wake
  context and its panic reporting stay in the host: they are the protocol
  surface, not the application's.

- **The correlation family's ports moved into the application (W5.4ae).** The
  correlation is the identity one operation carries, and the adapter reached for
  the kernel's mint in **nine** places — six of them handing the mint over as a
  **value**. The ports moved into the application (`kernel/app/correlation`:
  `PortsFromKernel`), the adapter asks the family, and the port holds the
  kernel's two surfaces as capabilities rather than the kernel itself.
- **The catalog family's ports moved into the application (W5.4af).** The catalog
  is the directory the daemon keeps its provider and model catalog in, and the
  adapter reached for it in **two** places while the application layer reached
  for it in **twenty-one** more. The ports moved into the application
  (`kernel/app/catalog`: `PortsFromKernel`), the adapter asks the family, and
  the catalog and providers applications stopped holding the kernel handle for
  the catalog's verbs. The refusal for a daemon that holds no catalog library
  is now written **once**, by the family that answers for the catalog.
- **The artifacts family's ports moved into the application (W5.4ag).** The
  artifact store is the content-addressed store the loop offloads oversized tool
  outputs into, and the adapter reached for it in **two** places. The ports
  moved into the application (`kernel/app/artifacts`: `PortsFromKernel`), the
  adapter asks the family, and the adapter's own nil checks for the store and
  the index left with them: the port hands over nothing when the daemon holds
  nothing.
- **The plugins family's ports moved into the application (W5.4ah).** The plugin
  manifest is the external-plugin list the daemon was given at Open, and the
  adapter reached for it in **two** places — behind a reader of its own that
  held the kernel handle. The ports moved into the application
  (`kernel/app/plugins`: `PortsFromKernel`), the adapter asks the family, and
  the reader of its own is gone: the application's narrow view is named for what
  the daemon holds, so the port **is** the reader. The control plane's
  runtime-naming count went from **fourteen** files to **thirteen**.
- **The marketplace family's ports moved into the application (W5.4ai).** The
  marketplace is the daemon's own library of packs, and the adapter reached for
  the kernel's manager in **two** places — once for the reads, once for the
  writes — and spelled the **nil case twice**. The ports moved into the
  application (`kernel/app/market`: `PortsFromKernel`), the adapter asks the
  family, and the port holds a **function** rather than a value: it asks the
  kernel **when it is asked**, so a daemon that is given its marketplace after
  the ports are filled still answers. The adapter's own nil checks for the reads
  and the writes left with them: the port hands over nothing when the daemon
  holds nothing.
- **The approvals family's ports moved into the application (W5.4aj).** The
  human-in-the-loop queue is the daemon's own file, and the adapter reached for
  the kernel's registry in **three** places — the live list, the mission
  control's pending count and the plan runner's node spec. The ports moved into
  the application (`kernel/app/approvals`: `PortsFromKernel`) and the adapter
  keeps **two** bindings that answer for **two different kernels**: the routed
  one for the request's own approvals, the daemon's one for the daemon's own
  surfaces. The port answers in two shapes — the narrow `Broker` and the
  `Registry` the scheduler's node spec carries — and the refusal for a daemon
  that holds no queue is written **once**.
- **The world family's ports moved into the application (W5.4ak).** The world
  model is the daemon's own graph of entities and their relations, and the
  adapter reached for the kernel's graph in **one** place. The ports moved into
  the application (`kernel/app/world`: `PortsFromKernel`), the adapter asks the
  family, and the port holds the graph as a capability — it answers `Graph`,
  never the kernel's own verb name. There is no daemon-level binding: every
  surface that reads the world reads it on the request's path, so the routed
  kernel is the one that answers.
- **The taste family's ports moved into the application (W5.4al).** The curated
  exemplar library is the daemon's own file, and the adapter reached for the
  kernel's library in **one** place. The ports moved into the application
  (`kernel/app/taste`: `PortsFromKernel`), the adapter asks the family, and the
  port holds the library as a capability — it answers `Store`, never the
  kernel's own verb name. There is no daemon-level binding: every surface that
  reads the taste reads it on the request's path, so the routed kernel is the
  one that answers.
- **The daemon's default identity became the persona family's port (W5.4am).**
  The default model and the default identity prompt were the last things the
  config reader held a kernel handle for, and the persona surface took the
  prompt and its setter as method values. The identity is now a port of its own
  (`kernel/app/persona`: `IdentityFromKernel`), the adapter keeps two bindings
  that answer for two different kernels, and the **config reader holds no
  kernel handle at all**: every field it reports belongs to a family, and it
  asks each of them. The chat summarizer and the nodes family now ask the
  identity family for the default model too.
- **The state family's ports moved into the application (W5.4an).** The key/value
  file the agents and the scheduler write to is the daemon's own, and the
  adapter reached for the kernel's store in **one** place. The ports moved into
  the application (`kernel/app/state`: `PortsFromKernel`), the adapter asks the
  family, and the port holds the store as a capability — it answers `Store`,
  never the kernel's own verb name. There is no request-level binding: the
  state surface inspects the daemon's own file.
- **The seats family's ports moved into the application (W5.4ao).** The seat
  catalog is the daemon's own file — the execution seats a workboard task can
  be dispatched under — and the adapter reached for the kernel's catalog in
  **one** place. The ports moved into the application (`kernel/app/seats`:
  `PortsFromKernel`), the adapter asks the family, and the port holds the
  catalog as a capability — it answers `Store`, never the kernel's own verb
  name. There is no request-level binding: the seat surface inspects the
  daemon's own catalog.
- **The data family's ports moved into the application (W5.4ap).** The personal
  data lake is the daemon's own file — the collections the agents build and
  share — and the adapter reached for the kernel's lake in **one** place. The
  ports moved into the application (`kernel/app/data`: `PortsFromKernel`), the
  adapter asks the family, and the port holds the lake as a capability — it
  answers `Lake`, never the kernel's own verb name. There is no request-level
  binding: the data surface inspects the daemon's own lake, and a daemon that
  was given none is **refused** rather than answered with an empty list.
- **The reflection family's ports moved into the application (W5.4aq).** The
  reflection engine is the daemon's own — the pass that folds the journal into
  observations and explains the world model's decay — and the adapter reached
  for the kernel's engine in **one** place. The ports moved into the
  application (`kernel/app/reflection`: `PortsFromKernel`), the adapter asks
  the family, and the port holds the engine as a capability — it answers
  `Engine`, never the kernel's own verb name. There is no request-level
  binding: the reflection surface drives the daemon's own engine.
- **The runs family's ports moved into the application (W5.4ar).** The daemon's
  run capability is what two adapter surfaces ask for — the roster's operator
  wake and the workboard's dispatch — and the adapter reached for the kernel's
  verbs in **four** places. The ports moved into the application
  (`kernel/app/runs`: `PortsFromKernel`), the adapter asks the family, and the
  port holds the runner as a capability — it answers `Launch`, never the
  kernel's own verb name. There is no request-level binding: the two surfaces
  that launch runs are the daemon's own, and the choice between a plain run and
  a retrying run stays with the caller.
- **The reaper family's ports moved into the application (W5.4as).** The
  reaper's read-only scan is the daemon's own — the dead-agent report behind
  the operator's view — and the adapter reached for the kernel's scan in **two**
  places. The ports moved into the application (`kernel/app/reaper`:
  `PortsFromKernel`), the adapter asks the family, and the port holds the scan
  as a capability — it answers `Scan`, never the kernel's own verb name. There
  is no request-level binding: the two surfaces that scan are the daemon's own,
  and a daemon that was given no reaper module is answered with an **empty
  report** rather than a refusal.
- **The lifecycle family's ports moved into the application (W5.4at).** The
  daemon's lifecycle capability — drain the runs in flight and halt — is what
  the update flow asks for, and the adapter reached for the kernel's drain in
  **one** place. The ports moved into the application (`kernel/app/lifecycle`:
  `PortsFromKernel`), the adapter asks the family, and the port holds the drain
  as a capability — it answers `Drain`, never the kernel's own verb name. There
  is no request-level binding: the update flow drains the daemon's own runs,
  and a daemon that could not be drained is reported as a drain that **timed
  out**, so the update does not land. After this slice the adapter names **no**
  kernel verb on the handle at all.
- **The daemon overview's ports moved into the application (W5.4au).** The
  daemon's own **overview** — the `agt status` surface — held the whole kernel
  and named **thirteen** kernel verbs across **eight** families. The ports moved
  into the application (`kernel/app/system`: `PortsFromKernel`), the adapter
  keeps the binding, and the port answers `DefaultModel`, `Stopped`,
  `ToolCount` and `MemoryRecordCount` — **never** the kernel's own verb names.
  A host with **no daemon** holds no daemon to report on: the status refuses
  rather than answering zeros, and the daemon's **gate** (the halt, the resume,
  the hash-chain check) is a capability the port fills, not the handle. After
  this slice the application layer names the handle in **9** files outside a
  port file, down from **10**.
- **The config tool's ports moved into the application (W5.4av).** The config
  tool is a **plugin**, and its app-layer adapter is the file that lets it
  reach the live daemon without naming the runtime — and that file held the
  runtime to do it. The ports moved into the application (`kernel/app/configtool`:
  `PortsFromKernel`), the source holds the **ports**, and the port answers
  `EditProfile` and `Rebuild` — **never** the kernel's own verb names. The
  refusal is written **once**: a host with no daemon holds no daemon to
  answer for, and the tool is handed a nil port. After this slice the
  application layer names the handle in **8** files outside a port file, down
  from **9**.
- **The execution profile family's ports moved into the application
  (W5.4aw).** The execution profile family reads the daemon's tools and the
  daemon's warden to build the picture of where work can run, and the helper
  that read them held the runtime. The ports moved into the application
  (`kernel/app/execprofile`: `PortsFromKernel`), the adapter asks for the
  ports, and a host with **no daemon** answers the **empty picture** — the
  profiles that need a tool are unsupported, and the ones that do not are still
  there. The kernel's **warden** verb was unguarded until this slice; the
  execution profile family's rule is by name and catches it. After this slice
  the application layer names the handle in **7** files outside a port file,
  down from **8**.
- **The guardian seeder's ports moved into the application (W5.4ax).** The
  guardian seeder plants agents, standing orders and schedules, and its host
  held the handle to reach all three of the daemon's libraries at once. The
  ports moved into the application (`kernel/app/guardians`: `PortsFromKernel`),
  the host keeps the ports and nothing else, and the composition root asks for
  the ports. Each absence has its **own** refusal — no daemon, no standing
  library, no schedule library — and the reads answer nothing while the writes
  refuse, because "absent" is not "empty". After this slice the application
  layer names the handle in **6** files outside a port file, down from **7**.
- **The introspector's ports moved into the application (W5.4ay).** The
  introspector gathers the daemon's own self-knowledge — the overview an agent
  reads when it asks what this daemon is — and it read **thirteen** kernel
  verbs at once to do it. The ports moved into the application
  (`kernel/app/introspect`: `PortsFromKernel`), the source keeps the ports and
  nothing else, and the composition root asks for the ports. A host with **no
  daemon** now answers with **nothing** rather than with a lie — it claims no
  uptime for a daemon that does not exist — while a daemon whose **libraries**
  are absent still answers zero for them. After this slice the application
  layer names the handle in **5** files outside a port file, down from **6**.
- **The runs family's warden profile asks the execution profile family for the
  warden's answer (W5.4az).** The file that resolves a warden-family execution
  profile reached for the kernel handle for the warden's own answer, one line
  below a call that already asked the family that owns the warden. The family
  now owns the warden's answer as well, the file asks the family instead of the
  handle, and the control plane's workboard dispatch hands over **ports** rather
  than the handle they were filled from. A host with **no daemon** answers the
  **conservative** profile — no isolation — which is what the container
  refusal stands on. After this slice the application layer names the handle in
  **4** files outside a port file, down from **5**.
- **The overseer's ports moved into the application (W5.4ba).** The overseer
  supervises the live system — the fleet, the agents' impacts, the pause and the
  retirement, the run cancel, the wake, the repair, the daemon's own halt — and
  it reached for **eighteen** verbs at once to do it. The ports moved into the
  application (`kernel/app/overseer`: `PortsFromKernel`), the source, the
  operations and the chains keep the ports and nothing else, and the
  correlation, the run, the fleet scan and the live provider are asked of the
  families that own them. The two verbs that belonged to **nobody** — the run
  cancel and the run ids — are now the overseer's own, by exact name. A host
  with **no daemon** answers with nothing and refuses every write. After this
  slice the application layer names the handle in **3** files outside a port
  file, down from **4**.
- **The runs family's resolve path asks its own ports (W5.4bb).** The part of a
  run that decides **who** runs, **on what**, **under which correlation** and
  **looking at what** reached for the kernel handle **six** times. Four of the
  six already belonged to a family, so the runs family's port gained them as
  **capabilities** — `Profile`, `DefaultModel`, `Correlation`, `AdmitVision`,
  `HasTool` and `ExecProfile` — and the file asks the port instead of the
  handle. The vision gate belonged to **nobody**: it carried neither "Run" nor
  "With", so the word rule could not find it, and the runs family is the only
  family that reads it, so it is now the runs family's own verb by exact
  name. A port may not carry the kernel's verb name, so the gate's accessor
  is `AdmitVision` and not `AdmitImages`. A host with **no daemon** holds no
  daemon to run on, and the refusal is written **once** (`ErrNoKernel`).
  After this slice the application layer names the handle in **1** file
  outside a port file, down from **3**.
- **The runs family's execute path asks its own ports, and the handle leaves the
  application (W5.4bc).** The last file of the runs family that named the
  kernel's handle is gone: the execute path reached for it **seven** times —
  the bus, the run's own subject, the cancel, the assured loop, the plain run,
  the run with a retry policy and the tool runner — and the dry run for
  **five** more. They are now the family's port capabilities, and every other
  family's capability is asked of the family that owns it. The run's own end
  belongs to the family that owns runs: `CancelRun` moved from the overseer to
  the runs family, and the overseer asks that family for it. The tools family
  gained the tool **runner**. After this slice the application layer names the
  handle in **0** files outside a **port file**, down from **1**, and the guard
  holds **168** application-owned verbs, up from **165**.
- **The adapter holds the handle without naming it (W5.5a).** The control
  plane held the daemon's handle **by type** in twelve production files and
  filled the families' ports from it. The handle is now **unnamed** in the
  adapter: the `Server`, the `DispatchCtx` and the request's app host carry
  it as an unnamed value, and the **application** fills the families' ports
  from it through a bridge that lives in the application layer. Five families
  gained their own entry point for the capabilities the adapter used to
  reach through the handle, and each **refuses** when the handle is not the
  daemon's own. The plan runner takes **ports** instead of four loose
  functions. After this slice the control plane names the runtime in **0**
  production files, down from **12**, the archcheck allowlist's
  `adapter-bypass` edge is deleted, and the guard holds **170**
  application-owned verbs, up from **168**.
- **The composition root holds the handle (W5.5b).** The control plane held
  the daemon's kernel as an unnamed value and filled each family's ports
  from it on the spot. The **composition root** — the daemon — now builds
  the **scope**, a bundle of every family's filled ports, and the adapter
  holds the scope and never the kernel. The **tenant** path moved with it:
  the tenant's own scope is filled in the application layer, with the
  tenant's own directory. The scope's fields are named after their
  **ports**, so the adapter's verb rule keeps holding. After this slice the
  adapter's types that hold a handle are **0**, down from **3**, and the
  adapter's binding call sites are **0**, down from **68**.
- **The adapter's door closes (W5.5c).** The control plane's constructors took
  an **untyped** value, and an `any` in a constructor is a door: anything can
  walk through it, and the compiler will not say what. They take a **scope, by
  type** now — `NewServer(scope binding.Scope)` and
  `NewServerWithDeps(scope binding.Scope, d Deps)` — and the server's own
  directory **is** the scope's directory. The scope's own directory wore the
  **kernel's** verb's name (`BaseDir` is `func (k *Kernel) BaseDir()`); it is
  `Directory` now, and a new rule holds it: no field of the scope is named like
  a verb of the kernel. The scope with **no daemon** is a **refusal** and not
  an absence, and the refusal keeps its **directory**. After this slice the
  adapter's constructors that take an untyped value are **0**, down from **2**,
  and the scope's fields named after a kernel verb are **0**, down from **1**.
- **The adapter's wiring is one door (W5.5d).** The control plane's surface was
  a back-wiring yard: **16** exported `SetX` setters and a late-binding phase
  (`LateDeps` + `Bind`) that the daemon called at three points of readiness.
  The target architecture's P8 says it plainly — no `SetX()` back-wiring, no
  `Bind(LateDeps)` phases — so every dependency now travels in **`Deps`** and
  the constructor applies it once, at the door. The artifacts that only exist
  after the adapter is up — the pulse engine, the live channels, the
  standing-order runner — are **providers** now: a way to ask, whose answer is
  nil until the root publishes it. The window is unchanged; the phase is gone.
  After this slice the adapter's exported `SetX` methods are **0**, down from
  **16**, its binding phases are **0**, down from **1**, and the daemon's
  `Bind` call sites are **0**, down from **3**.
- **The last untyped handle closes (W5.5e).** The kernel named **seven**
  untyped handles and the count said **one**: the ratchet that held it matched
  the handle's **long names** (`k`, `kh`, `kernel`, `handle`), and **six**
  family fills named their handle **`h`** — a rule that names the shapes it
  knows is a rule with a hole in it. The bridge's generic fill
  (`binding.Fill[T any]`) is **deleted**; the bridge calls the **forty**
  families directly, each by its own name, and the six families that took an
  `any` handle take the daemon's own kernel **by type** now
  (`RunnerFromKernel`, `RunsFromKernel`, `PortsFromKernel`,
  `EnginesFromKernel`, `ResearchFromKernel`, `PlanRunnerPortsFromKernel`). A
  foreign handle cannot arrive any more, so a family's refusal is only "there
  is no daemon" — and the five family tests that used to pass the **string**
  `"not a daemon"` now pass **nil**. After this slice the kernel's untyped
  handles are **0**, down from **7**, the bridge's generic fills are **0**,
  down from **1**, and the shapes the ratchet knows are **2**, up from **1**.
- **The data root's ports moved into the application (W5.4ad).** The daemon keeps
  everything under one root — the journal's segments, the sandbox's projects, the
  storage's artifacts, the policy overlay's snapshot, the roster's workspaces —
  and the adapter reached for the kernel's base directory in **six** places. The
  ports moved into the application (`kernel/app/basedir`: `PortsFromKernel`), the
  adapter asks the family, and the daemon's root and a tenant's own root are
  bound apart: the tenant registry opens one base directory per tenant.
- **The provider family's ports moved into the application (W5.4ac).** The
  provider is the daemon's live door to the model, and the adapter reached for
  the kernel's provider in **nine** places — seven calls and two method values
  the measurement could not see. The ports moved into the application
  (`kernel/app/provider`: `PortsFromKernel`), the adapter asks the family, and
  the daemon's governor's three faces — the routing tables, the routing view
  and the spend — are named as **capabilities** instead of being asserted one
  at a time.
- **The policy family's ports moved into the application (W5.4ab).** The policy
  engine is the daemon's own authority, and the adapter reached for the
  kernel's engine in **four** places across **two** files. The ports moved into
  the application (`kernel/app/edict`: `PortsFromKernel`), the adapter asks the
  family, and the engine's two **views** are kept apart: the service that only
  reads cannot write. "There is no policy engine" is now a **decision**, and it
  fails **closed**: a host with no engine decides **deny**, names the
  capability, and says why — a policy that cannot be asked must not let a
  capability through.
- **The memory family's ports moved into the application (W5.4aa).** The memory
  is the daemon's own file, and the adapter reached for the kernel's memory in
  **five** places across **three** files — and handed the kernel's **handle** to
  the memory family's own distillation service. The ports moved into the
  application (`kernel/app/memory`: `PortsFromKernel`), the adapter asks the
  family, and the distillation service now takes a **capability** rather than
  the handle it was filled from. "There is no memory" is spelled once, in the
  application: the active records are none, and a forget refuses.
- **The skill family's ports moved into the application (W5.4z).** The skill
  library is the daemon's own file, and the adapter reached for the kernel's
  forge in **seven** places across **three** files. The ports moved into the
  application (`kernel/app/skill`: `PortsFromKernel`), the adapter asks the
  family, and the families that read the library stop reaching for the kernel.
  "There is no skill library" is now spelled once, in the application, instead
  of three times in the adapter. The guard's rule for the forge is by **whole
  word**, because "Forget" begins with "Forge" and the memory's verb is not the
  forge's business; and the tools port's field, which answered to the kernel
  verb's name, is now `ScriptForge`.
- **The event bus family's ports moved into the application (W5.4y).** The bus
  is the one capability every family publishes through, and the adapter reached
  for the kernel's bus in **nineteen** places across **seven** files. The ports
  moved into the application (`kernel/app/eventbus`: `PortsFromKernel`), the
  adapter asks the family, and the **eleven** families that publish through it
  stop reaching for the kernel. The port holds the bus unexported and offers
  `Publish`, `Subscribe` and `Redactor`, so "there is no bus" is spelled once,
  in the application, instead of five times in the adapter. A tenant's bus is
  still the tenant's bus: the request's ports follow the routed kernel, the
  daemon's own ports answer for the root.
- **The journal family's ports moved into the application (W5.4x).** The event
  log is the one capability every family reads, and the adapter reached for
  the kernel's journal in **twenty-eight** places across **eight** files. The
  ports moved into the application (`kernel/app/journal`: `PortsFromKernel`),
  the adapter asks the family, and the **seventeen** families that read it
  stop reaching for the kernel. A tenant's journal is still the tenant's
  journal: the request's ports follow the routed kernel, the daemon's own
  ports answer for the root.
- **The config center family's ports moved into the application (W5.4w).** The
  config center is the first of the families that hold a store, and the first
  step of the port programme's last phase: the adapter stops reaching for the
  kernel's config center and **asks the family** instead — the roster's
  teardown, the roster's cascade and the roster's permission picture now take
  their entries from the config center's own ports. The "a daemon with no
  config center" nil-check moved with them: the adapter spelled it five
  times, the application spells it once.
- **The adapter's bindings no longer name the kernel runtime (W5.4v).** The
  tools, objective and workboard bindings hand the handle over by calling
  `PortsFromKernel` directly instead of through a helper that spelled the
  kernel's type, so the control plane names the runtime in **15** production
  files again — the number every document has been stating since W5.4n, and
  the first one now **checked** by a test instead of asserted by prose.
- **The workboard family's wiring moved into the application (W5.4u).** The
  task board is the application's ports now (`kernel/app/workboard`:
  `PortsFromKernel`), and **seven** sites left the adapter's production code —
  the adapter no longer hands the handle to the workboard application at all.
  The dispatcher's agent closure and the execution's run and publish closures
  stay in the adapter: they are the host's protocol surface, not the
  application's. The routed kernel stays the routed kernel: a tenant's board is
  the tenant's board.
- **The objective family's wiring moved into the application (W5.4t).** The
  objectives are the application's ports now (`kernel/app/okr`:
  `PortsFromKernel`), and the adapter no longer hands the handle to the
  objective application at all — **two** kernel verb sites left the adapter's
  production code. The family is found by reading the kernel's own objective
  file rather than by name, because the rollup verb is called `Rollup` and
  says nothing about objectives, and a verb the rule misses is a verb the
  adapter may name. The routed kernel stays the routed kernel: a tenant's
  objectives are the tenant's objectives.
- **The tools family's wiring moved into the application (W5.4s).** The tool
  registry, the script-tool forge and the MCP servers are the application's
  ports now (`kernel/app/tools`: `PortsFromKernel`), and **nine** kernel verb
  sites left the adapter's production code — the adapter no longer hands the
  handle to a tools-application constructor at all. The registry is read by
  four other families (the roster's permission picture, the config's tool
  count, the schedule's tool targets and the nodes' remote-run check) and is
  now asked **once**, through the tools family. The routed kernel stays the
  routed kernel: a tenant's tools are the tenant's tools.
- **The built-in skills are seeded again while a scanner holds the old bundle.**
  Seeding a built-in skill bundle removed the old bundle and renamed the staged
  one over it in a single step. On Windows, a scanner or indexer that still
  held a handle on one of the old bundle's files made that delete only
  PENDING, so the rename was refused with "Access is denied" and the daemon
  booted without its built-in skills. The swap is now retried over a short
  bounded window on Windows — the same remedy the atomic file helper already
  carries for files.

- **The task board's proof cycle moves into the work module (W3.70).** The
  third slice of the runtime's dissolution, and the first one to move a
  **judgment** rather than a lifecycle. The task board's proof cycle lived in
  the daemon: it gathered the evidence a proof rests on, asked a judge whether
  the answer satisfied the task's acceptance criteria, read the judge's reply,
  recorded the proof on the task and announced the verdict. That is the
  **board's** business — the module's own words say so: "the durable,
  checkable evidence that a **workboard task** actually satisfied its
  acceptance criteria". The module now owns the judgment
  (`kernel/modules/work/workboard/workboard_proof.go`), and the board's face
  grew one verb (`Prove`) and five ports — the judge, the model, the host's
  plain completion judge, the artifact index and the journal — all of them
  ways to ASK, never ways to reach. The daemon keeps its name and forwards, so
  **no caller outside the runtime changed** — 0 production files in
  `kernel/app` — and the kernel's verb count did not move at all (240 → 240):
  what moved is the body behind the name. The slice cost **nothing to wire**,
  because the proof joined a face that was already injected everywhere; the two
  prior slices paid 11 and 6 test sites for their new injection points.
  `kernel/runtime` is 9,395 lines, down from 9,590, and `kernel/modules/work`
  is 2,673, up from 2,323. The move also made two daemon helpers dead:
  `workboardStore()` and `publishWorkboard()` were the proof cycle's only callers, so they
  lost their last caller with it.
  `architecture/269-w371-the-mcp-registrys-lifecycle-moves-into-the-extensions-module-evidence.md`
- **The script-tool forge's lifecycle and the agent bridge move into the
  extensions module (W3.72).** The fifth slice of the runtime's dissolution,
  and the second one to move a family whose data was already in a module
  while its operations were in the daemon. The script-tool forge's catalogue —
  the durable records, the store, the rules that decide whether a script may
  be drafted and whether it may go live — already lived in the extensions
  module, while its operations lived in the daemon: the seven lifecycle verbs
  that draft, edit, test, promote, ask the operator, quarantine and remove a
  script, the sandbox test, the operator's queue and the bridge that folds
  the promoted scripts into a run's tool map. The module now owns both
  (`kernel/modules/extensions/toolforge/forge.go` and `bridge.go`), and the
  module's face grew a second service
  (`kernel/modules/extensions/api/forge.go`): the `ForgeService` and the
  `ForgeDependencies` ports — the catalogue's store, the sandbox runner, the
  operator's approval registry and the bus to publish on, all of them ways to
  ASK and never ways to reach. The daemon keeps its names and forwards, so
  **no caller outside the runtime changed** — 0 production files in
  `kernel/app` — and the daemon's public forge names are still 8. The rules
  did not change: only tested code goes live, any edit demotes the tool back
  to draft with its test record cleared, and the operator — not the agent —
  grants a promotion. The refusal both sides need became a contract row
  (`toolforgeapi.ErrNoStore`), because the daemon may not name the module and
  the module may not name the daemon; the daemon keeps its old name as the
  row's alias. The move also added one refusal that did not exist before: a
  daemon with no approval registry says "promotions need an operator"
  instead of calling into nothing. The daemon's calls into the catalogue's
  store are 0, down from 8 — every one of them is the module's now. The slice
  cost **nine test setups**, which had to learn the module's builder; the
  daemon itself cost nothing, because `cmd/agezt` wires its own builder by
  default. `kernel/runtime` is 9,080 lines, down from 9,170, and
  `kernel/modules/extensions` is 5,687, up from 5,234.
- **The MCP registry's lifecycle and the agent bridge move into the extensions
  module (W3.71).** The fourth slice of the runtime's dissolution, and the
  first one to move a family whose **data** was already in a module while its
  **operations** were in the daemon. The MCP registry was split in half: its
  data — the durable registrations, the store, the client that dials a server
  — already lived in the extensions module, while its operations — the seven
  lifecycle verbs that register, enable, attach, detach and remove a server,
  the live-connection map, the dial rule and the five journaled transitions —
  lived in the daemon, together with the bridge that folds an attached
  server's tools into a run's tool map. The module now owns both
  (`kernel/modules/extensions/mcp/registry.go` and `bridge.go`), and the
  extensions module grew its first api package
  (`kernel/modules/extensions/api/mcp.go`): the `MCPRegistryService` face and
  the `MCPRegistryDependencies` ports — the registry's store, the two dialers
  and the bus to publish on, all of them ways to ASK and never ways to reach.
  The daemon keeps its names and forwards, so **no caller outside the runtime
  changed** — 0 production files in `kernel/app` — and the daemon's public MCP
  names are still 14. The refusal both sides need became a contract row
  (`mcpapi.ErrNoRegistry`), because the daemon may not name the module and the
  module may not name the daemon; the daemon keeps its old name as the row's
  alias. The daemon's calls into the registry's store are 3, down from 9 — the
  three that stayed are the READS, which are the daemon's nil-safe view over
  the contract's port. The slice cost **six test setups**, which had to
  learn the module's builder; the daemon itself cost nothing, because
  `cmd/agezt` wires its own builder by default. `kernel/runtime` is 9,170
  lines, down from 9,395, and `kernel/modules/extensions` is 5,234, up from
  4,621. The daemon's own MCP lock went with the attachments, so the lock
  order is one link shorter.
- **The objective library's verbs move into the work module (W3.69).** The second
  slice of the runtime's dissolution, and the first one to move a family whose
  **rule** — not just its operations — lived in the daemon. The objective
  library was split in half: its **data** — the store, the durable goals, the
  rollup rule's row — already lived in the work module, while its
  **operations** — the eight verbs that create a goal, add a key result, link a
  task, unlink a task, archive a goal and roll a goal up — lived in the daemon.
  The module now owns the service
  (`kernel/modules/work/api.ObjectiveService`, built by the composition root
  over the library the daemon opened), and the daemon keeps its public names
  and forwards: `LinkObjectiveTask` asks the module and returns the module's
  answer. **No caller outside the runtime changed** — 0 production files in
  `kernel/app` — and the daemon's public objective names are still 8. The
  refusal both sides need became a contract row (`okrapi.ErrNoLibrary`),
  because the daemon may not name the module and the module may not name the
  daemon; the board keeps its own row (`workboardapi.ErrNoStore`), so a daemon
  that holds neither can say which one is missing. The daemon's calls into the
  library's store are 0, down from 10; `kernel/runtime` is 9,590 lines, up
  from 9,588, and `kernel/modules/work` is 2,323, up from 2,049. The board's
  **proof** — the loop that judges a task's answer against its acceptance
  criteria — still lives in the daemon, because it judges with the daemon's
  model.
- **The task board's verbs move into the work module (W3.68).** The first slice
  of the runtime's dissolution, and the first time the port programme's work
  is spent. The task board was split in half: its **data** — the store, the
  transitions, the retry rule — already lived in the work module, while its
  **operations** — the fifteen verbs that create, claim, complete and archive
  a task — lived in the daemon. The module now owns the service
  (`kernel/modules/work/api.Service`, built by the composition root over the
  store the daemon opened), and the daemon keeps its public names and
  forwards: `ClaimWorkboardTask` asks the module and returns the module's
  answer. **No caller outside the runtime changed** — 0 production files in
  `kernel/app` — and the daemon's public board names are still 15. The two
  answers both sides need became contract rows (`workboardapi.ErrNoStore`,
  `workboardapi.TaskEventPayload`), because the daemon may not name the module
  and the module may not name the daemon. The daemon's calls into the board's
  store are 0, down from 15; `kernel/runtime` is 9,588 lines, down from
  9,649, and `kernel/modules/work` is 2,049, up from 1,664. The board's
  **proof** — the loop that judges a task's answer against its acceptance
  criteria — still lives in the daemon, because it judges with the daemon's
  model.
- **Operation audit records name the tenant actually reached.** A primary-token
  write that named a tenant with surrounding spaces was routed to that tenant
  but audited under the padded name; the record now carries the trimmed tenant.

- **Agent profiles with two invalid hierarchy references report a stable error.**
  The owner reference is now always checked before the parent reference.

- **Paging repair history no longer changes an agent's current repair state.**
  With a cursor, the latest repair, its next eligible time and the recommended
  next step now still describe the newest repair instead of an older page row.

- **Agent list counts refresh after the last profile is removed.** Invalidating
  the list cache now rejects empty-roster entries instead of reusing stale total
  and enabled counts during the cache TTL.

- **Channel OAuth: consistent status polling during callbacks.**
  Status and error now come from one synchronized snapshot, avoiding data races
  and mixed results while a callback updates the flow. Socket writes occur after
  releasing the state lock.

- **Channel accounts: remove registered configuration fields.**
  Removing a labelled account now uses the same merged schema as account setup,
  deletes registered public and secret fields, and no longer leaves the account
  listed with its persisted keys. Other and default accounts remain intact.

- **Configcenter CLI: dates, audit rows and filter flags.**
  Entry and log dates now interpret native Unix seconds correctly. Nonempty audit
  output uses the native agent/decision/policy/reason fields without panicking.
  Access-log and audit filters accept their flag values; missing values for those
  filters and rating flags fail before contacting the daemon.

- **CLI marketplace install/uninstall drain progress before reading the result.**
  The commands no longer fail on the first streamed event; terminal errors still
  return failure, and normal human/JSON summaries are preserved.

- **Control-plane: typed native replies preserve large integer values.**
  The terminal writer no longer rounds sequence, timestamp or other numeric
  output while converting typed results into the native response object.

- **Artifact metadata deletion failures preserve data.** A failed metadata
  removal returns its cause before the index entry or blob is removed; collection
  counts only successful deletions and retains failed candidates.

- **Workboard watch rejects failed reads.** Journal and dependency read failures
  return their original errors instead of a successful empty or partial snapshot.

- **Board: unavailable audit now blocks send and acknowledgement effects.**
  Both mutations require successful journal admission before shared-store writes;
  failed send admission also prevents notifier calls. Five reads retain their
  existing availability, and explicit inbound notification correlation is kept.

- **Skill: lifecycle and ownership history retain operation provenance.** All
  eight mutation use cases carry the admitted operation identity into domain
  journal events. Shared and reassigned events now appear in skill history with
  their original event IDs, correlation and chronological order.

- **Skill history: journal read failures no longer look like successful history.**
  A failed Range read now returns its original error instead of completing an
  empty or partial history result. Valid history rows and filtering retain
  their existing wire shape.

- **Skill: unavailable audit now blocks lifecycle and curation mutations.**
  Promotion, quarantine, archive, revert, restore, share, reassignment and import
  require successful journal admission before state changes. Six read commands
  remain available without mutation audit; primary-only access is preserved.

- **Taste: unavailable audit now blocks exemplar mutations.** Creation and
  deletion require successful journal admission before store effects. Listing
  remains unaudited; native arguments and primary-only access retain behavior.

- **Tests: Nostr signature-tamper fixtures always change the signature.** A
  zero-prefix signature previously made corruption a no-op and randomly failed
  the round-trip/dispatch checks. Both fixtures now flip a bit and retain a
  deterministic zero-prefix regression. Production verification is unchanged.

- **World graph effects share their operation audit identity.** Add, edit,
  relate and forget domain events, including new relation endpoints, now retain
  the admitted correlation so invocation, graph effects and completion can be
  followed together. Context-free calls retain their existing behavior.

- **Memory consolidate/profile rebuild honor caller context.** Caller
  cancellation, deadlines and model context now reach the runtime port under the
  existing five-minute ceiling. Already-canceled calls stop before service
  effects; owned cleanup and operation identity remain.

- **Memory effects share their operation audit correlation.** Store mutations
  previously emitted unjoined domain events, and distillation created a second
  identity. They now retain the admitted operation ID, so invocation, memory
  effects and completion can be followed together. Context-free calls retain
  their existing identity behavior.

- **Provider probes honor caller cancellation and deadlines.** Typed probe requests
  previously continued under a background HTTP timeout; canceled response bodies
  could appear successful. Context now reaches the guarded transport and canceled
  bodies return an error. Legacy context-free GET/caller behavior remains.

- **Retired OAuth callbacks cannot restore tokens after logout or replacement.**
  Candidate persistence now checks current login, pending state, cancellation and
  timer ownership under the same mutex as logout. Retired post-exchange results
  skip completion/model effects; current-session success remains compatible.

- **Stopped OAuth logins release their expiry workers.** Repeated login/stop cycles
  previously retained five-minute sleepers. Each login now owns cancellable timer
  cleanup; stop and callback close end the worker, while normal timeout behavior
  remains and retired timers cannot change a replacement login's state.

- **Successful provider logout closes a pending OAuth callback listener.** Token
  cleanup previously left the login/port available until expiry. Logout now drops
  ownership and releases the callback port after vault cleanup succeeds; vault
  failure retains the pending login and returns the existing error.

- **OAuth callback cleanup releases a prepared port before serving begins.**
  Closing the HTTP server alone left the bound socket open during startup races.
  Cleanup now closes both owned resources, supports repeated close and preserves
  nonterminal cleanup errors; concurrent Serve/Close permits immediate port reuse.

- **Named agents can resume after a daemon restart even when their profile sets
  a soul or model.** New runs distinguish profile defaults from per-run overrides,
  including direct console/CLI agent runs. Resume rebuilds the agent profile while
  retaining saved governance ceilings and the durable crash-loop counter. Explicit
  per-run system/model/tool overrides and older non-resumable tickets still go to
  quarantine.

- **Images work consistently across the console, REST/OpenAI API and channels.**
  API image requests to a text-only model now use the configured vision sidecar
  instead of rejecting immediately. If no usable vision caption is available,
  all three paths return the same actionable error and journal a rejection tied
  to the run. Empty captions are rejected; channel images remain archived.

- **Fixed: config-center entries never survived a daemon restart.** The loader compared the
  first seven characters of each file name with the six-character `entry_`, so it matched
  nothing: every value, rating and ACL set through the config center was lost at each
  restart, since the feature shipped. Entries written since then reappear on the first
  boot with this fix. Unreadable or corrupt entry files are now logged instead of skipped
  silently.
- **Fixed: one pending config approval could freeze the config center.** A `Get` on a
  restricted key held the center's lock while waiting up to five minutes for the operator.
  Any `Set` then blocked, and behind it every other `Get`.

- **Fixed: one corrupt record in the middle of the journal stopped the daemon from
  booting.** Any record that failed to decode or verify aborted `journal.Open`, and with
  it every start, until the operator repaired the file by hand. The damage is still
  detected, but the daemon now quarantines and continues:
  - everything from the bad record on is moved to `*.quarantined-<UTC>` files in the
    journal directory (copied and fsynced before anything is truncated; nothing is
    deleted);
  - the hash chain resumes from the last verified event, and its first event is a
    `journal.recovered` record naming the break, the cause and the quarantined files;
  - the boot prints a WARNING.

  `agt` backup, import and restore keep failing loudly instead, so only the daemon ever
  moves journal bytes. The journal package doc no longer claims a sidecar index, which
  never existed.

- **Fixed: plugin children outlived the daemon.** Plugins started at boot were never
  closed: they kept running after shutdown unless they exited on stdin EOF, and a tool
  set that failed to build leaked the plugins started before the failure. The daemon
  now closes them at shutdown, after in-flight runs finish.

- **Fixed: a key set with `agt provider creds set` while the daemon ran was deleted by the
  daemon's next vault save.** Both processes held their own copy of the vault and saved it
  whole, so the later save silently dropped the other's keys. The same shape hit
  `config.json`: every control-plane handler opens its own settings store
  (load → set → save), so two concurrent console edits, or a console edit racing
  `agt config`, reverted one another. Both stores now save by merging: under a
  cross-process file lock (flock / LockFileEx, released by the OS if the holder dies)
  `Save` re-reads the file and applies only that store's own changes. A vault store that
  cannot decrypt the file now refuses to save instead of replacing the vault with its own,
  possibly empty, map. Rotation and `agt vault decrypt` re-read with the passphrase that
  opened the file. Regression tests cover two writers, parallel writers, removals, an
  unloaded store, a wrong passphrase and rotation, and fail against the old save.

- **Fixed: a failed auto-update left the daemon halted.** The checker drained and halted the
  kernel before calling `Apply`, so a download error, checksum mismatch or refused signature
  (the normal case while no release key is configured) left it running but unable to run
  anything. The drain now happens inside `Apply`, after verification, and the kernel is
  resumed on every failure after the halt.
- **Fixed: provider dial failures (connection refused/reset, DNS) were never retried by the
  wire layer** — `retry.IsTransient` ignored the `TransientError` wrapper every adapter puts
  on a failed `client.Do`. The governor no longer retries a refused dial on top of that, which
  would have multiplied attempts before a dead endpoint fell back.
- **Fixed: `tool_search` was default-denied** (no declared capability, no name-switch case),
  so tool discovery died exactly when `AGEZT_TOOL_DISCOVERY_MAX` enabled it; it now declares
  `introspect`. The capability guards now build the tool registry with every opt-in tool
  enabled, which surfaced `browser.action` and its ten verb tools declaring no capability.
- **Fixed: the anomaly breaker latched after one trip,** leaving the daemon with no runaway
  protection once the operator resumed it; it now re-arms on resume. The anomaly and alerter
  watchers no longer die silently on a panic.
- **Fixed: a channel that failed to start was still reported live,** and a panic in the IRC,
  email or Mastodon loop crashed the daemon. Channels now run under a guard that marks a
  failed instance dead and journals `channel.error`; those three also guard each message.
- **Fixed: the email recipient allowlist was case-sensitive** (`Alice@Example.com` refused
  `alice@example.com`).
- **Fixed: `AGEZT_BROWSER_COOKIES=1` did nothing** — a refactor had replaced its wiring with a
  comment pointing at a different tool.
- **Fixed: `docclaimscheck` turned CI red on `main` and on every PR once the audit it guards
  merged.** The `.project/` deliverables state numbers about the branch that wrote them
  ("79 doc.go files"); after #594 merged, every other branch — and the push to `main`
  itself, where the range is empty — was measured against them, so `deps-check` failed on
  every run. A claim is now checked only on a branch that adds or edits the document making
  it; a failing `git diff` falls through to the full check (fail closed).
- **Fixed: three nav entries that opened a page the operator could already reach one click
  away.** `Observe › Runs` carried three tabs — Runs, Activity, Replay — and all three rendered
  the `Runs` component; `Admin › Identity` rendered the `Skills` component, which the `Skills`
  row beside it also rendered. The mechanism is one line: `App` instantiates the active view as
  `const View = current.render` with **no props**, so a component cannot tell which entry it was
  reached through and every one of those clicks produced a byte-identical screen. A tab strip
  promises facets; these were three names on one page.

  Runs is now one destination and Identity is gone. `activity`, `replay` and `prompts` are
  retired into `VIEW_ALIASES` pointing at `runs`, `runs` and `skills`, so bookmarks, help chips
  and ⌘K history still land on a real surface — the same rule Day 28 applied to Health, Alerts,
  Wizards and Storage. Surface is 8 sections / 27 rows / 36 views, from 39.

  `nav.test.ts` now guards the class with reference identity: no component may be rendered by
  two nav entries. Negative-proven. Every existing test in that file compares a row's *label*
  to its render's title, which is why all three passed — "Activity" shared a root word with its
  render and "Identity" was listed in `ROOT_WORDS`.

  The help drawer went with them. `help.test.ts` failed on three topics that had no destination
  any more — but their prose was not stale, it was *mis-keyed*: the "Activity" topic described
  the live run monitor, which is what Runs renders, and the "Replay" topic described the run
  detail, which is also Runs. Both were folded into the `runs` topic as sections rather than
  deleted, and the tip that sent you to Replay for a post-mortem now points at the run detail.
  The Prompts topic was re-keyed to `skills`, the view it was always describing.

- **Fixed: `App.setActive` did not resolve `VIEW_ALIASES`, so an in-app hop to a retired view id
  rendered the first nav entry — Chat — until the hash round-trip corrected it a tick later.**
  `viewFromHash` resolved aliases; the in-app path did not. That is the failure the
  `VIEW_ALIASES` comment explicitly warns about, and it was already live: the Vitals bar's
  spend tile was wired to `onNavigate("budget")`, a view retired with "no live equivalent" and
  absent from `VIEW_ALIASES`, so the button promised "Go to today" and delivered Mission
  Control via the hash fallback.

  `setActive` now resolves aliases. The spend tile, having nowhere honest to go, became a
  readout: `Vital`'s `onClick` is optional and it renders a `<span>` rather than a `<button>`
  when absent. A control that looks clickable and is not is worse than one that never claimed
  to be. The other tiles, which do have destinations, stay clickable and are asserted to be.

- **Fixed: `AppNav.test.tsx` asserted the Runs tab strip had three tabs.** Those three tests
  were not wrong by accident; they were pinning the defect. Rewritten against Monitor, which
  genuinely has two facets, so the strip's behaviour stays covered instead of being deleted
  along with the row that broke it.

- **Fixed: the Approvals queue reported "the policy engine is auto-deciding" when it had failed to
  load.** `reload()` catches, sets `error`, and leaves `pending` at `[]` — so an unreachable
  daemon rendered the error banner *and* the most reassuring sentence on the screen. This is
  the queue where a click grants or denies a real action, so a silent fetch failure reading as
  an all-clear is the worst failure it can have. The empty state is now error-aware: it says
  the queue could not be read, and that the count is not a real zero.

- **Fixed: Mission Control reported a healthy system when the daemon was unreachable.** Same
  shape, worse scope: every hook in the view — pulse, spend, attention — caught and ignored, so
  four metrics stayed at their stub values and the page said "Nothing requires your eyes. The
  system is running cleanly." It is the one screen an operator opens to ask whether anything
  is wrong, so an unread pulse now raises a banner saying the numbers are the last values read,
  and the attention queue distinguishes "empty" from "unreadable".

- **Fixed: the three live views that had no test at all.** The audit measured 35 of 38 views
  covered; `Approvals`, `MissionControl` and `Chains` were the three that were not. All three
  have tests now — 26 cases between them — and **two of the three had the false-reassurance
  defect above**, found by writing the failure case first. `Chains` turned out to be already
  correct; its error path existed and was simply unasserted. Views with a test: 35/38 → 38/38.

  The failure case is the one worth keeping in each. "The thing did not load" is a state no test
  had been asserting, and on two of these three screens it was being rendered as good news.

- **Fixed: `kernel/tunnel` was one statement short of its 100% coverage ratchet on Linux, so
  `test (linux)` was red on `main` and nothing had reported it.** The ratchet requires 100%
  statement coverage on ten named packages and runs only on the Linux runner. Measured there
  (golang:1.26 container, the same metric the gate parses): `99.0%`, with exactly one
  uncovered block — `proc_unix.go:28.72,30.3`, the `_ = cmd.Process.Kill()` arm inside
  `killProcessTree`. That arm only runs when the process-group signal fails, and no test
  made it fail.

  `TestKillProcessTree_FallsBackWhenGroupMissing` now does, deterministically rather than
  racily. `killProcessTree` signals `-cmd.Process.Pid`, which names a real process group only
  when the child was made a group leader by `setProcessGroup`; this child is started *without*
  it, so it stays in the test binary's group, no group with that pgid exists, and
  `syscall.Kill` returns ESRCH on every run. No dependence on pid reuse, and none on a child
  that has already been reaped — the two ways this test would otherwise have been a flaky
  way to signal a stranger's process group. The test asserts its own premise via `getpgid`
  first, so it cannot pass vacuously if a future change makes children group leaders.
  Re-measured on Linux: **100.0%**, no function below 100%, stable over `-count=5`.

  This is pre-existing rot on `main`, not a regression from this branch: the audit's diff
  against `origin/main` is empty for this package. It was invisible because the job had no
  runner to run on.

- **Fixed: the voice/Jarvis coverage ratchet had been pointing at files that no longer
  existed, so `npm run test:coverage:voice` enforced nothing.** `vitest.voice-coverage.config.ts`
  still listed `src/lib/voice*.ts` and `src/views/{Jarvis,Voice,VoiceSetup}.tsx`, but the voice
  and Jarvis surfaces moved into feature slices (`src/features/voice/...`,
  `src/features/jarvis/...`) and took their tests with them. All nine configured test files and
  all eight configured sources were gone, and vitest exited 1 with *"No test files found"* —
  which failed `frontend-test` only by accident, on the wrong evidence, after the 1,454-test
  main suite had already passed and knip had already reported clean.

  All seventeen paths are remapped. The gate now runs: 9 files, 81 tests, and a real coverage
  report — which is how the second half of this becomes visible.

- **Fixed: the voice/Jarvis ratchet was enforcing nothing, and once it ran, it was not
  met.** With the paths repaired it reported statements 99.67% (622/624), branches 94.83%
  (441/465), functions 100%, lines 99.81% against a 100% threshold on all four. The gaps were
  real and are now closed — 100% on all four metrics, measured.

  They were the states every existing test mocked away, and each is a behaviour an operator can
  actually hit:

  - **The voice status endpoint rejecting.** `useVoiceStatus` catches the failure and sets
    `null`, and the card then says *"Voice status endpoint unreachable"* rather than
    *"reachable — provider not configured"*. Conflating those two tells an operator their
    provider is configured when the daemon is simply not answering. The two statements of
    `if (!stop) setStatus(null)` had never run.
  - **A null voice status**, which `r || {}` normalises rather than crashing on.
  - **The half-configured cases.** The card only renders when at least one of STT/TTS is
    unready, so the "ready" arm of each capability's label is reachable only in the mirrored
    case — STT ready with TTS unconfigured, and the reverse. Both are asserted, including that
    a provider name is shown for the *unconfigured* capability, since that name is the env var
    the operator has to fill in.
  - **An `/api/agents` payload with no `agents` key**, which is an answered request with
    nothing in it, not a failure.
  - **All four run statuses** (running / completed / failed / anything else) and a run carrying
    no intent. The dot colour is asserted on the class, not the label, because each status is
    a different branch of one nested ternary.
  - **An unready agent**, both with a reported status and without one — the latter is what
    renders the literal `offline`.
  - **A request that resolves after unmount.** All three polling hooks guard their
    `setState` with `if (!stop)`. React no longer warns about a state update after unmount, so
    nothing else would notice a regression: the guard would simply stop being the thing that
    runs. The test mounts, unmounts, *then* lets the daemon answer, over two cycles — one where
    the requests resolve and one where the voice request fails — because each hook fires once
    per mount and the success and catch guards are separate branches. This is also the only way
    to reach the false arm of those guards, which is why the branch ratchet needed it.
  - **A key save that fails.** `KeyField.commit` clears the draft only when the save
    succeeded, and every other save in the suite resolves. Wiping the field on failure would
    destroy the operator's work on the one interaction that broke, so both directions are now
    asserted: the draft survives a rejected save and is cleared after a successful one.

  9 files, 81 tests → 9 files, 91 tests. `npm run test:coverage:voice` exits 0.

- **Fixed: the Playwright specs were compiled by nothing.** `frontend/tsconfig.json`
  included only `src`, vitest does not run them, and no local run has a daemon to run them
  against — so a `SyntaxError` in `e2e/nav-audit.spec.ts` passed every local gate and failed
  only when CI parsed the file. `e2e/` is now in the include, verified by injecting a type error
  into a spec and watching `tsc` fail. The error itself was an `await` inside a non-async
  `.catch()` callback in the new alias-routing case.

- **Fixed: the retired nav entries changed the bundle, and `kernel/webui/dist` is committed.**
  Rebuilt (103 files, 0 absolute-path leaks, 0 CRLF pairs), which `frontend-dist-in-sync` had
  already flagged on every asset.

- **Fixed: the shell tool enforced its output budget on the wrong string.** The budget
  was applied to the concatenated stdout+stderr, and the status line was
  prepended *afterwards*, so a command that both overflowed and timed out shipped
  `MaxOutputBytes + len("timed out after 30s")` bytes to the model — 65,556
  against a cap of 65,536. The comment above the truncation block stated the
  intent ("enforce the model-facing budget"); the model reads `Result.Output`,
  not the concatenation. A budget the model can exceed is not a budget.

  The test meant to catch this could not decide anything: it drives a real
  `cmd.exe` through the real Warden, and its verdict turned on whether the
  command reached `DefaultTimeout` before overflowing — machine speed, not
  logic, and Windows-only, so CI never saw it. It is replaced by
  `render_budget_test.go`, a table over all eight shapes that is deterministic
  and runs everywhere.

- **Fixed: the Conductor store grew without bound and recopied itself on every
  event.** Wired once from `App.tsx` and folding every `conductor.*` event off
  the whole firehose, entries were keyed by correlation id with nothing ever
  removing one, and each fold rebuilt the entire map — O(events × runs) in a
  store with no reader at all since the view was retired. Now capped at the 20
  most recent runs, which is right whether or not the view returns. Ordering
  needed a monotonic insert counter, because `updatedMs` has millisecond
  resolution and a batch of runs folds inside one millisecond, which made
  "newest first" a claim rather than a guarantee.

- **Fixed: 98 packages declared more than one package comment.** Invalid Go:
  `go/doc` concatenates them, so the summary a developer or an IDE saw first
  was `Code extracted from alerter.go during the Day-133 god-file split`, with
  the real documentation below it. The blocks were moved below the package
  clause verbatim, and the genuine second descriptions were merged into their
  `doc.go` rather than dropped.

- **Fixed: 59 package comments had been silently replaced by that same split
  tooling, leaving no copy anywhere in the tree.** Regenerating
  `STRUCTURE.generated` over the damaged source would have destroyed the last
  good text. They were recovered from `52234e77`, the last commit before the
  splits; regeneration is now byte-identical to the docs already committed.

- **Fixed: the Windows e2e harness had been broken since 2026-07-06.** The shell
  twin was corrected to read API tokens from the daemon's token files, because
  the banner stopped printing full bearers; the PowerShell twin never got the
  same fix, so its regex could never match. It had been failing on "could not
  find OpenAI API token in daemon logs" ever since, invisible to CI.

- **Fixed: knip reported every live view's own export as unused.** `nav.tsx`
  loads views through `lazyNamed(loader, key)`, which reaches the named export by
  computed member access. knip saw the `import()` promise but not the member
  lookup. Acting on that report would have broken the console; the 38
  dynamically-imported modules are now declared as entry points.

- **Fixed: `nav:audit` piped through a POSIX `tail`,** making the script
  unrunnable on Windows.

- **Fixed: three `make check` gates were red, and one of them told you to delete a correct document.**
  A full-tree scan found the running system healthy — build, tests, static analysis, vulnerability
  scan, real-daemon e2e and the embedded SPA all green — while the layer that guards it had rotted
  in three places, all invisible because the CI runners were not reporting.

  `tools/sdkparity` extracted the daemon's REST routes by grepping for `mux.HandleFunc("…")`.
  The 2026-07-26 route-auth centralisation changed every registration to
  `router.Handle(path, policy, handler)`, so the pattern matched **nothing** and the generator
  produced an empty route table. `-check` then reported the (still correct) `docs/SDK-PARITY.md` as
  stale and printed a remedy — regenerate with `-out` — that would have deleted all thirteen routes
  and rewritten every SDK's coverage from `9/11` to `0/0`. The extractor now matches the call shape
  rather than one receiver name, and a guard test asserts a non-empty extraction against the real
  `restapi.go`: the absence of that single assertion is what let a seventeen-day regression pass for
  a documentation problem.

  `gitleaks` had been failing since the same commit, on the same day, for a related reason: the new
  `kernel/auth/auth_test.go` carries a synthetic `"0123456789abcdef"`-twice token proving
  `WriteTokenFile` truncates to `0123…cdef`, and `.gitleaks.toml`'s fixture allowlist predates the
  package. One commit took out two gates. The path is now allowlisted with its justification.

  `deadcodecheck` reported fifteen unreachable functions, addressed below.

- **Fixed: 31 environment variables the daemon reads were in no configuration surface at all.**
  Neither `agt config show` nor the Config Center knew about them, including
  `AGEZT_AGENTGW_TOKEN_SECRET` (the gateway token signing key) and
  `AGEZT_AWS_CREDENTIAL_PROCESS_ALLOWED` (which permits executing an external binary to mint
  credentials).

  The cause was structural. `TestConfigEnvVars_CoversCmdAgeztReads` scanned a hand-maintained list of
  eight directories, each added reactively after a refactor moved env-reading code somewhere new, so
  every extraction quietly shrank the guard's coverage — the test's own comment already recorded the
  invariant rotting once before. The scan is now an **exclusion** list over `kernel/`, `plugins/`,
  `internal/` and `cmd/agezt`: a new package is covered by default. Its matcher also widened past
  `os.Getenv(…)`, which had been blind to `const TokenSecretEnv = "AGEZT_…"` and
  `envLookup(lookup, "AGEZT_…")` — that blindness is why the hand count was 13 and the real number
  was 31.

  All 31 are in `configEnvVars` (presence only; values are never echoed) and all 31 now have Config
  Center fields, across `provider`, `interfaces`, `security` and two new sections, `files` and
  `run-health`. `AGEZT_CHATGPT_OAUTH` is the one exception to editability: it is the vault key
  holding the OAuth blob that "Sign in with ChatGPT" writes, so it renders read-only rather than
  inviting a pasted token.

- **Fixed: a daemon-wide budget breach was invisible to anything filtering by scope.** The three
  daily ceilings — daemon-wide, per-task-type, per-agent — each built their own `budget.exceeded`
  payload, and they had drifted: the task and agent ones carried a `"scope"` field, the global one
  did not. An operator or observer filtering budget events by scope therefore saw task and agent
  breaches but never a global one, which is the most important of the three. All three now report
  their scope.

- **Fixed: six tools were refused by policy on every call.** A tool's policy axis is declared in
  `kernel/edict`'s name switch — a different package from the tool — and nothing connected the
  two. A tool whose name never reached that switch resolved to a capability Edict doesn't govern,
  and an unknown capability is **default-denied**. So forgetting the edict edit didn't degrade a
  tool, it killed it: every call refused with `no trust level configured for "<tool>"`, on a daemon
  whose declared posture is allow-everything-unless-turned-off. Dead this way: **`conductor`**
  (the thinker/worker/verifier tool), **`market`** (the whole capability marketplace, for agents —
  the CLI and HTTP paths were fine, which is why the loop verified green), **`voice`**,
  **`image_generate`**, **`rerank`**, and **`file` with `op=glob`** (implemented and advertised in
  the tool's own schema, but the switch had no case for it). Each now rides a real axis: conductor
  on `code.exec`, voice/image/rerank on `provider.call`, glob on `file.list`, and the marketplace
  on a new `market.install` — its own axis rather than borrowing the MCP-specific one, since a pack
  can carry MCP servers *and* skills *and* host tools. Like every governed capability it ships at
  L4 (allow) per the max-autonomy posture.

  Two guard tests make the omission fail next to the tool registry instead of at run time: every
  boot tool must resolve to a governed capability *for every input its schema allows* (that clause
  is what catches an unmapped `op`), and the runtime's own tool set — which the registry package
  can't see, and which is where four of the six lived — gets the same check. Both were confirmed
  red against the old code.

  Worth noting for anyone auditing: `conductor` rides `code.exec` because its verifier runs the
  worker's code through an in-kernel call that never returns to the policy engine for a second
  decision. Gating the tool on the code-exec grant is what keeps "deny code.exec" from leaving a
  path that still executes code.

- **Fixed: a hot-swapped model or persona only reached some of the daemon.** `SetModel` (M816)
  and `SetSystem` (M710) exist so an operator can change the default model or identity without a
  restart — a provider reload after a key rotation calls the first, the persona surface calls the
  second. But six call sites read those fields off the boot config instead of the live one, so
  after such a change **delegated sub-agents, workflow LLM nodes, workflow drafting, and both
  memory-consolidation passes kept requesting the model the daemon started with**, and delegated
  runs kept appending the persona it started with. The usual reason to switch models is that the
  old one stopped being servable, which made this fail in the least legible way possible: chat
  worked, delegation and workflows failed on a model the operator thought they had replaced, and
  `KeyedModelChain`'s last-resort fallback fell back to the same dead model. All six now resolve
  through the run's effective config (below). Pinned by mutation-verified tests — both were
  confirmed red against the old code, one showing the lead on the new model and its child on the
  old one in the same run.

- **Fix: the web console forwarded every query argument as a string,** but the control plane's typed
  accessors (`argLimit`/`argFloat64`/`scheduleArgNumber`) reject string numbers. Memory's list
  hard-failed with `502 args.limit must be a number`, Overseer showed "0/0 agents" because its
  `/api/agents?limit=200` call was rejected, and every other `limit`/`since_ms`/`count` query arg
  silently fell back to its default (so "load more" page sizes never applied). Known numeric keys
  are now coerced at the proxy; an unparseable value still rides through as a string so the server's
  error names the real problem.

- **Fix: ChatGPT/Codex provider rejected every request that offered a dotted tool name.** The
  `openairesponses` adapter sent `agent.ToolDef` names verbatim, so `browser.read` / `browser.action`
  drew `400 "Invalid 'tools[N].name': string does not match pattern '^[a-zA-Z0-9_-]+$'"` — the whole
  request failed, and with ChatGPT as the only arm the run died with `all providers failed`. Every other
  tool-calling adapter (OpenAI, Anthropic, Bedrock, Cohere, Google, Vertex) already routes names through
  `plugins/providers/internal/toolname`; this one never adopted it. Now it does: `toolname.Maps` on
  encode for both the `tools` array and replayed `function_call` items, `toolname.RestoreCalls` on the
  response so a `tool_call` still routes to the real tool. Verified live: a request offering
  `browser.read` + `browser.action` is accepted and the model's call comes back as `browser.read`.

- **Fix: "Sign in with ChatGPT" served a frozen, dead model list.** The provider's models were a
  constant written when the adapter shipped (`gpt-5-codex`, `gpt-5`, `gpt-5-mini`) and `SeedChatGPTCatalog`
  wrote the catalog entry exactly once, so a signed-in install kept offering ids the backend had
  retired — the default `gpt-5-codex` now answers `400 "The 'gpt-5-codex' model is not supported when
  using Codex with a ChatGPT account."` (verified live), which the governor reads as unservable, taking
  the whole provider down. Model ids are now **discovered**:
  - `openairesponses.ListModels` calls `GET /backend-api/codex/models?client_version=…` — the same call
    Codex CLI makes (the `client_version` query param is required; omitting it is a 400) — with the same
    401 refresh-and-retry as `Complete`, and orders the reply by the backend's own priority.
  - `providerboot` resolves the surface from the backend, else the Codex CLI's `models_cache.json`, else
    a builtin snapshot; hidden (`visibility: "hide"`) entries stay out of the picker; results are memoized
    for 6h so reloads and sign-in status polls don't mean a request per call. A discovery failure degrades
    to the next source and never blocks boot.
  - `SeedChatGPTCatalog` now **refreshes** an existing entry when the set is authoritative (a builtin/offline
    set still never clobbers what's on disk), and a sign-in triggers a catalog refresh via the new
    `controlplane.Deps.ChatGPTSync` hook — the kernel still never imports the provider layer.
  - Per-model prompts: the backend now serves distinct `base_instructions` per model, so the adapter sends
    each model its own and falls back to the vendored `instructions.md` only for models discovery missed.
  - The sign-in responses carry `models` + `default_model`, so Setup pins a live model instead of the
    hardcoded `gpt-5-codex`, and `agt provider chatgpt status` prints the served list.
  - Verified live against a real subscription in an isolated home: 7 models discovered (default
    `gpt-5.6-sol`, 17.7 KB of per-model instructions), and a completion on the discovered default returns
    normally where `gpt-5-codex` 400s.

- **`overseer op=repair` could target a protected system guardian.** `op=edit`
  has refused System agents for exactly this reason, but `op=repair` did not — and
  a repair *runs* the target against a brief whose resolution can rewrite that
  agent's own `Soul`, which boot reconcile does not re-clamp. So an arbitrary
  agent could aim a repair at a guardian and behaviourally defang the fleet that
  supervises it, going around the `op=edit` guard rather than through it.
  Auto-repair already excluded System agents; the agent-reachable tool path now
  matches. Guarded in the tool layer, not in the shared kernel source: the
  operator's console/CLI repair button uses the same method, and an operator
  repairing their own guardian is legitimate — the same split `op=edit` documents.

- **The operator "Repair" button ran on an unguarded goroutine.** A fourth
  WF-001 site, missed in the original sweep because it is a closure inside a
  roster handler rather than in one of the runner packages: it answers "accepted"
  immediately and then drives a full governed run with nothing above it able to
  recover. A contained panic now reports as a `failed` phase on the same
  `agent.repair` operator-action event, so the console shows a failure instead of
  a request that never completes.

- **An AWS `credential_process` helper inherited the daemon's entire
  environment.** `cmd.Env` was never set, so an external credential helper — very
  often a third-party binary named by a config file, invoked *precisely* because
  the daemon should not hold the credential itself — was handed the vault
  passphrase, every provider API key and the console password. Its environment is
  now scrubbed. The non-secret AWS selectors that tell a helper *which* identity
  to produce (`AWS_PROFILE`, `AWS_REGION`, the config-file paths, …) are still
  forwarded, since dropping them would break the feature rather than secure it;
  `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`/`AWS_SESSION_TOKEN` deliberately are
  not, because producing those is the helper's job. Helpers configured through
  their own environment (a Vault-backed helper needing `VAULT_ADDR`, say) can be
  accommodated without weakening the default via the new
  `AGEZT_AWS_CREDENTIAL_PROCESS_ENV`, a comma-separated allowlist of extra names.
  The feature remains opt-in behind `AGEZT_AWS_CREDENTIAL_PROCESS_ALLOWED`.

- **Outbound webhook sink URLs were journaled and served verbatim, and for the
  three most common providers the URL *is* the credential.** A Slack, Discord or
  Teams incoming-webhook URL carries no separate token — possession of the URL is
  full authority to post as that integration — and none of the redactor's
  token-shaped rules matched a bare `https://` URL, so every sink appeared in the
  journal and on `/api/webhook_log` in full. Three templated redactor rules now
  mask the credential-bearing tail. Fixed in the redactor rather than at the API,
  so it applies before the journal write and covers `agt journal` and every other
  reader. The host and non-secret identifiers survive, because *which* sink failed
  is the whole point of the webhook log. **Note:** the journal is append-only and
  hash-chained, so URLs logged before this change cannot be scrubbed — rotate any
  sink URL that was already recorded.

- **Secrets scoped to the isolated execution tier were delivered into an
  un-isolated child process.** `shell` and `code_exec` chose their credential
  bucket from the isolation profile they *requested*, never from what the host
  would actually run. The requested profile defaults to `namespace`, but every
  non-Linux host downgrades that to no isolation at all — so on **Windows and
  macOS, on the default path**, `*_WARDEN` secret files and secret env vars (the
  ones an operator put in the isolated tier precisely because they did not trust
  the code) were mounted into a plain `cmd /S /C` child. The same held for a
  `*_DOCKER` bucket whenever the container backend was unavailable. The bucket
  now follows the *effective* profile. **Behaviour change, deliberately
  fail-closed:** on a host that cannot isolate, `*_WARDEN`/`*_DOCKER` secrets now
  stay home rather than arriving un-isolated — move such entries to `*_LOCAL`,
  which is an accurate statement of what was already happening. The engine is
  still asked for the original profile, so the existing
  `warden.profile_downgraded` event remains the operator's notice.

- **A vault could dictate its own unlock cost, without an upper bound.** Vault
  decryption validated a *floor* on the envelope's stored `kdf_iter` and then
  derived the key with that same attacker-supplied number. PBKDF2 is O(iterations)
  by design, so `kdf_iter: 2000000000` was not a slow unlock but a hang — and
  because the vault is opened during daemon **boot**, one edited integer wedged
  the entire service with no error. There is now a ceiling as well as a floor,
  checked before the derivation, with 50× headroom so a future release can raise
  the shipped count without stranding vaults it already wrote.

- **The ChatGPT sign-in status poll raced the OAuth callback.** The handler took
  the mutex, copied the login pointer out, released it, and only then read the
  `status`/`errMsg` fields the callback goroutine writes under that same mutex.
  Both reads moved inside the critical section. (Confirmed by Go's race detector.)

- **`kernel/warden`'s package doc promised isolation it does not implement.** The
  profile table read as a description of behaviour — "`ProfileNamespace`: Linux
  namespaces + cgroups + seccomp" — when what ships is `setpgid` plus best-effort
  `prlimit` on Linux, and nothing whatsoever anywhere else. `warden_linux.go` was
  already explicit about this; the package header a reader hits first was not, and
  it is the document that made the credential-bucket bug above look safe. Now
  states what each profile actually does on each platform.

- **A panicking auto-repair or detached workflow run took the whole daemon
  down.** Completes the WF-001 panic-firewall sweep at the three sites the
  workflow-runner fix explicitly left open. **Auto-repair** (`kernel/selfrepair`)
  had no `recover()` anywhere: its coordinator loop runs on a bare `go`, and each
  repair is dispatched on another one, driving providers, tools, plugin
  subprocesses, MCP servers and a mailbox post — so a panic in the fleet's own
  healer terminated the process. Both are now firewalled, and because `dispatch`
  is also what releases the per-agent in-flight claim, a contained panic no
  longer leaks the claim and wedges every later repair of that agent; the tick
  recover releases any candidate that was claimed but never launched. **Detached
  workflow runs** (`kernel/controlplane`) — the webhook fire-and-return path and
  `async: true` runs — reach the engine on a bare `go` *without* passing through
  the runner's `safeFire`, so one bad node killed the daemon after the caller had
  already been answered "accepted". A contained auto-repair panic is journaled as
  the new `selfrepair.panic` kind; a detached workflow panic reuses
  `workflow.panic`. Both regression tests were verified to fail without the fix,
  and they assert containment rather than survival: the auto-repair test requires
  the *next* repair to actually run, not merely that the process is still alive.

- **Governor routing/capability/budget events are now linked to their run.** The
  Governor's per-call decision events — `routing.decision`, `provider.fallback`,
  `rate.limited`, `budget.exceeded`, `capability.rerouted`, `capability.rejected`
  — were emitted without a correlation id, so they were orphaned from the run
  that triggered them: they didn't appear in the run timeline and `agt why
  <event-id>` on one resolved nothing. They now carry the request's correlation
  (matching `budget.consumed` and the new `capability.degraded`), so the full
  routing/spend story for a run is reachable from `agt why` and the run-detail
  view.

- **Rune-safe display truncation (codebase-wide).** A shared `strutil.Ellipsis`
  helper now backs every text truncation that reaches a user or the model: the
  provider-fallback reason in `agt status`, generated-plan node snippets, and AWS
  SSO/STS/web-identity error excerpts were all converted from byte slices to
  rune-safe cuts (joining the schedule-intent, coding-diff, and browser-text fixes
  below). No multi-byte UTF-8 rune (Turkish ç/ş/ğ, CJK, emoji, …) can be split
  into invalid output anywhere.

- **Rune-safe display truncation.** Three user-facing truncations — the schedule-
  intent shortener in `agt schedule` / cadence logs, the coding tool's diff
  output, and the **browser tool's extracted page text** sent to the model —
  sliced on a byte boundary, which could split a multi-byte UTF-8 rune (e.g. a
  Turkish ç/ş/ğ, or any non-English web page) into invalid output. All now cut on
  a rune boundary, so truncated intents, diffs, and fetched web text are always
  valid UTF-8. (The journal's own answer truncation was already rune-safe.)

- **`warden.executed` / `warden.profile_downgraded` events were not linked to
  their run.** They now carry the originating run's correlation id, so they show
  in the run timeline and are reachable from `agt why <event-id>`.

- **Bedrock Mistral/Cohere runs now report real token spend.** Those vendors'
  response bodies carry no token counts, so the governor saw zero spend and
  under-billed them. Agezt now overlays Bedrock's authoritative
  `X-Amzn-Bedrock-Input-Token-Count` / `-Output-Token-Count` response headers onto
  the usage when the decoded body has none — so cost accounting and per-run budget
  caps work for every Bedrock vendor. Vendors that already report inline counts
  (Anthropic, Nova, Meta-Llama, AI21 Jamba) keep their richer body-derived usage.

- **Non-streaming reasoning is no longer dropped.** When a run used a provider's
  non-streaming path (no token streaming), a reasoning model's chain of thought
  was captured on the response but never published as an `llm.reasoning` event —
  so it was invisible to every consumer (`agt pulse`, the ACP thought-chunk relay,
  the OpenAI API's `reasoning_content`); only its character count survived. The
  loop now emits the reasoning as a single ephemeral event on the non-streaming
  path too, so reasoning capture is uniform whether or not the provider streams.

- **Ollama now honours the run's token cap.** `MaxTokens` is forwarded as
  Ollama's `options.num_predict`, so a local model respects the same output limit
  every cloud provider enforces — previously the cap was silently dropped on
  Ollama. Uncapped runs are unchanged.

- **Credential vault: a corrupt or tampered vault file no longer crashes the
  process.** `decryptVault` now validates the nonce length before calling
  AES-GCM `Open` — Go's GCM *panics* (rather than returning an error) on a nonce
  that isn't 12 bytes, so a vault whose `nonce` base64-decodes to the wrong length
  (disk corruption, a truncated write, or deliberate tampering) would have crashed
  the daemon/CLI instead of failing cleanly. It now returns a clear
  "vault corrupt or tampered" error. (Ciphertext and salt lengths were already
  safe — GCM errors on a short ciphertext and PBKDF2 accepts any salt.)

- **The OpenAI-compatible API now reports real provider token usage.** The
  `usage` block on `/v1/chat/completions` and `/v1/responses` was a rough
  whitespace word-count estimate, so a cost-tracking client reading it got wildly
  wrong numbers (e.g. `prompt_tokens: 8` for a run that actually consumed 1406).
  The server now reports the real tokens the provider billed — summed across the
  run's LLM calls, folded from the journal's `budget.consumed` events — falling
  back to the estimate only when no usage was recorded (a free/local/mock model).
  New optional `UsageReporter` engine capability; verified end-to-end against a
  live gpt-5.5 gateway (`1406/11` vs the old `8/1`).

- **OpenAI-compatible providers no longer reject every tool-bearing request.**
  Agezt exposes a dotted tool name (`browser.read`), but OpenAI and strict
  openai-compatible gateways require tool names to match `^[a-zA-Z0-9_-]+$` and
  return a 400 ("does not match pattern") for the whole request. With the
  always-on mock fallback catching that error, **every run against a real
  OpenAI-compatible provider silently fell back to the mock** — invisible unless
  you inspected `provider.fallback` in the journal. The openai adapter now
  sanitises tool names on the wire (`browser.read` → `browser_read`, in both the
  streaming and non-streaming request, and in assistant tool-call history) and
  maps the name back on the response so the tool call still routes to the real
  tool. Verified end-to-end against a live gateway (gpt-5.5): a multi-turn
  tool-using run completed on the real provider with real token spend and **no**
  fallback.

- **`agt skill import` of a skill with no triggers/tools no longer errors.** The
  CLI sent the optional `triggers` / `tools_required` args as an explicit JSON
  `null` when the skill had none, which the daemon's strict array decoder
  rejected ("must be an array"). Those args are now omitted when empty, so a
  minimal skill (name + body only) imports cleanly. Surfaced while building
  `agt skill registry --install`.

- **Corrected stale references to now-shipped features.** `agt provider check
  --stream` printed "provider family X does not yet support streaming (M1.q only
  wires anthropic; others land in M1.q.x)" when a provider lacked a streaming
  adapter — but every first-party family (anthropic, openai, google, bedrock,
  vertex, cohere, ollama, openai-compatible) now streams, so the message was both
  unreachable for real families and wrong; it now accurately points at re-running
  without `--stream`. A credential-vault doc comment that called `agt vault
  encrypt`/`migrate` "(deferred)" was likewise updated — both commands ship.

- **A single oversized ACP message can no longer balloon memory.** Both the ACP
  server (driven by an IDE) and the ACP client (driving an external agent) read
  with a `json.Decoder`, which buffers a whole JSON value with no size limit — so
  one giant message could exhaust memory. ACP is newline-delimited JSON, so both
  now read with a line scanner capped at 8 MiB per message; an over-cap message
  is rejected instead of buffered. Completes the previous fix, which bounded the
  *accumulation* of streamed chunks but not a single huge one.

- **A runaway ACP agent can no longer balloon the daemon's memory.** The
  `acpagent` tool accumulated every streamed chunk into one buffer and only
  truncated it to 60 KiB at the end — so an external agent that streamed without
  end grew the buffer unbounded (and could OOM the daemon, taking every
  concurrent run with it) before the timeout reaped it. Accumulation now stops at
  the 60 KiB cap; the relayed answer is unchanged.

- **Sending an image to a non-vision model via the API or a channel now fails
  fast with a clear message.** The control plane already pre-checked a run's
  model for vision capability before spending a provider call (M91), but the
  OpenAI-compatible API and the chat channels call the run path directly and
  bypassed that gate — so an image attached to a non-vision model produced a
  cryptic downstream provider error (and a wasted call) instead of an actionable
  one. Both paths now run the same confirmed-or-reject vision gate up front: an
  unknown or known-non-vision model is refused with "model … does not support
  vision (image input)".

- **The `browser` tool's host allowlist is now enforced on redirects too.** Same
  gap as the `http` tool: the allowlist was checked only on the initial URL, so
  an allowlisted page that 302-redirected to an arbitrary external host would be
  fetched anyway (netguard still blocked internal IPs). The fetch client now
  re-checks the allowlist on each redirect hop and caps the chain.

- **The `file` tool no longer lets a new file escape through a symlinked parent
  directory.** Writing a not-yet-existing path (e.g. `linkdir/new.txt` where
  `linkdir` is a symlink to a directory outside root) was checked only
  lexically, so the new file could be created outside the workspace. The
  containment check now symlink-resolves the deepest existing ancestor of a new
  path and confirms it is inside root, while still allowing legitimate writes
  that create parent directories.

- **The `file` tool no longer lets an absolute path bypass its symlink
  containment.** A symlink inside the workspace root pointing outside it was
  correctly refused when reached by its relative path, but the absolute-path
  branch of the containment check skipped symlink resolution — so the same
  symlink could be read/written via its absolute path, escaping the workspace.
  Both branches now resolve symlinks and verify the real location is inside root.

- **The `http` tool's host allowlist is now enforced on redirects, not just the
  first URL.** netguard already blocks internal/metadata IPs on every hop, but
  the host allowlist was checked only on the initial URL — so an allowlisted host
  that returned a 302 to an arbitrary external host would send the follow-up
  request (carrying any headers the agent set, including `Authorization`) to a
  host the operator never allowed. The tool now re-checks the allowlist on each
  redirect hop and caps the chain, closing an allowlist-bypass / header-leak via
  open redirects.

- **The Responses API (`/v1/responses`) now accepts image input too.** Chat
  Completions already forwarded `image_url` parts (the prior change); the
  Responses surface ignored its `input_image` parts (where `image_url` is a bare
  string, a different shape). It now extracts them — tolerating both the string
  and `{url}` object forms — and forwards them to the run, so vision input works
  on both OpenAI-compatible endpoints. An image-only Responses input runs with a
  default instruction.

- **An image attached to a Discord slash command now reaches a vision model —
  inbound vision is complete across all three channels.** When a slash command
  carries an `ATTACHMENT` image option, the channel resolves it via
  `data.resolved.attachments`, downloads the CDN file after the fast interaction
  ACK (so the 3-second deadline is never at risk), and forwards it as a `data:`
  URL; an image-only command (no prompt text) is no longer rejected as "nothing
  to do". Non-image attachments are ignored.

- **An image shared in Slack now reaches a vision model.** Like the Telegram
  fix, the Slack channel ignored inbound file attachments. It now downloads each
  shared *image* file (`url_private`, authenticated with the bot token) as a
  `data:` URL and forwards it to the run; non-image files and files from
  non-allowlisted channels are skipped. (Discord slash-command attachments are
  the remaining inbound surface.)

- **A photo sent to the Telegram bot now reaches a vision model.** Inbound
  channel messages only carried text, so a user sending a picture (with or
  without a caption) got a text-only run and the image was lost. The Telegram
  channel now fetches the largest photo size (getFile → download, in the channel
  where the bot token lives), forwards it as a `data:` URL on the unified
  message, and the run threads it to the model via the same path the CLI and API
  use. A photo's caption becomes the message text; an uncaptioned photo runs with
  a default "describe the image" instruction. Photos from non-allowlisted senders
  are never fetched. (Discord/Slack inbound attachments are follow-ups.)

- **Agezt's OpenAI-compatible endpoint now accepts image input from clients.**
  The `/v1/chat/completions` server flattened multimodal content to text and
  silently dropped `image_url` parts, so a client sending a vision request to
  Agezt-as-a-gateway got a text-only run — the mirror of the provider-side gap
  just closed. It now parses `image_url` parts from user messages and forwards
  the URLs to the run (which the providers turn into the model's native image
  input), completing the round trip. An image-only message (no text) runs with a
  default "describe the image" instruction instead of being rejected as empty;
  a message with neither text nor image is still rejected. (Responses-API
  `input_image` parts are a separate shape, still a follow-up.)

- **Vision now also works on Vertex AI — every first-party provider is now
  covered.** Both Vertex encoders dropped image attachments: Anthropic-on-Vertex
  now emits a `type=image` base64 block, and Gemini-on-Vertex now emits an
  `inlineData` part, each before the text. With this, `agt run --image` reaches
  the model on every built-in provider — Anthropic, OpenAI, Gemini, Bedrock, and
  Vertex — plus the OpenAI-compatible vendors that wrap the OpenAI encoder.

- **Vision now also works for Claude-on-Bedrock.** The Anthropic-on-Bedrock
  encoder (the largest Bedrock use case) has its own copy of the Messages-API
  content-block builder, which also dropped image attachments. It now emits a
  `type=image` base64 block before the text block, matching the direct Anthropic
  provider. Covers both Bedrock request paths (streaming and non-streaming share
  the encoder).

- **Vision now also works on the Gemini provider — completing the mainstream
  set.** The Google `generateContent` encoder (`canonicalToGemini`) now emits a
  user message's image attachments as `inlineData` parts (base64 + mimeType)
  before the text part, instead of dropping them. With this, all three first-
  party providers — Anthropic, OpenAI, Gemini — deliver `agt run --image` to the
  model, and the OpenAI-compatible `compat` vendors (Groq, xAI, DeepSeek, …)
  inherit it through the OpenAI encoder. Covers both Gemini request paths
  (streaming and non-streaming share the encoder).

- **Vision now also works on the OpenAI provider.** Following the Anthropic fix,
  the OpenAI provider's `canonicalToOA` now emits a user message's image
  attachments as OpenAI's multimodal content-parts array (a `text` part followed
  by one `image_url` part per attachment, carrying the `data:` URL OpenAI accepts
  natively) instead of a text-only string. The message `content` field became
  polymorphic (string or parts array) without disturbing the text path — a
  tool-call-only assistant message still omits `content`, and a non-URL
  attachment is skipped rather than sent as an invalid `image_url`. Covers both
  the streaming and non-streaming request encoders.

- **`agt run --image` now actually sends the image to the model (Anthropic).**
  The flag stat-checked the file, gated the run against the model's vision
  capability, and journaled an attachment count — but only the *basename*
  travelled to the daemon, which no provider could resolve, so the picture never
  reached the model: vision was silently a no-op. The CLI now reads the bytes
  (the file is on the operator's machine, not the daemon's), forwards a
  self-describing `data:` URL, and the Anthropic provider emits it as a base64
  `image` content block on both the streaming and non-streaming paths. Supported
  types: png, jpeg, gif, webp; oversize files are refused client-side with a
  clear message against the 16 MiB control-plane request cap. (OpenAI/Gemini
  emission lands in follow-up milestones.)

- **A crashed daemon now gives an actionable CLI error, not "connection
  refused".** When the daemon left a stale runtime address (it crashed but its
  addr file remained), every `agt` command failed with a cryptic transport error,
  unlike the clear "start the daemon" hint shown when it was never started. The
  client now does a liveness probe and reports both cases the same way —
  "daemon recorded but not responding … (re)start the daemon". A server-side
  rejection (e.g. a bad token) is distinguished and not misreported as a crash.

- **The ACP server reports the real product version to IDEs.** Its
  `agentInfo.version` was a hardcoded `"0.1.0"`, so an editor connecting to a
  v1.0.0 daemon over the Agent Client Protocol displayed "agezt 0.1.0".
  `agentInfo` now sources its name and version from `internal/brand`, so it
  tracks the actual release (and won't drift on the next bump). The ACP
  `protocolVersion` is unchanged — it's a separate, correctly-constant field.

- **An empty or whitespace-only outbound message is now a no-op, not a failed
  send.** Every channel's send path (Telegram, Discord incl. slash-command
  follow-ups, Slack) returns early on blank text instead of POSTing it — the
  platforms reject an empty message (Telegram 400 "message text is empty", Slack
  "no_text"). This covers the proactive `Send` path (Pulse, `agt send`) — which
  had no guard at all — and whitespace-only agent answers that the inbound reply
  paths' exact-`""` check missed.

- **Long messages to Telegram and Discord are no longer dropped.** A reply over
  the platform's per-message limit (Telegram 4096 UTF-16 code units, Discord 2000
  characters) was sent as a single oversize request, which the API rejects — so
  the agent's answer never arrived. Outbound text is now split into sequential
  in-limit messages (breaking at newline/space boundaries where possible, with a
  hard cut for an unbroken run). A shared `channel.SplitText` does the splitting
  losslessly, counting UTF-16 code units so it's safe for both Telegram (counts
  those) and platforms that count runes/code points. Discord's slash-command
  follow-up path (a long answer to a `/command`) is chunked the same way, and
  Slack (40000-char limit) too — all three channels now split rather than drop.

- **Moonshot AI (Kimi) now works**, and an unrecognised provider package fails
  with an actionable error. Moonshot's official package (`@ai-sdk/moonshotai`)
  hit the same dead end DeepSeek did — classified as an unknown family and
  refused. It's now wired as OpenAI-compatible with its base URL
  (`https://api.moonshot.ai/v1`). And the error for a genuinely-unknown package
  no longer claims (falsely) that the case is "unreachable for any catalog entry";
  it now tells the operator to set the provider's npm to `openai-compatible` in
  `custom.json` if it speaks the OpenAI API — turning a dead end into a one-line fix.

- **DeepSeek now works.** Its official package (`@ai-sdk/deepseek`) classified as
  an unknown family, so `compat.Build` refused it outright with "provider family
  not yet supported" — a vendor named in the README that couldn't actually be
  used. It's now classified as OpenAI-compatible (its wire dialect) with its base
  URL carried, so it works with just a `DEEPSEEK_API_KEY`.

- **`AGEZT_PLUGINS` duplicate prefix is now a hard startup error.** Parsing of
  the plugin spec moved into a testable `plugin.ParsePluginSpec`. Previously two
  entries sharing a prefix (`search=/a,search=/b`) both spawned, and the second
  plugin's tools lost a name conflict to the first, emitting a misleading
  "conflicts with in-process version" warning while a second process ran
  unused. A repeated prefix is a config typo, not a request to run two plugins
  under one namespace, so it is rejected at startup — matching the
  already-strict `AGEZT_PLUGIN_PINS` / `AGEZT_PLUGIN_TOOLS` parsers. Malformed
  entries (missing `=`, empty prefix, empty path) are likewise hard errors now
  rather than silent warn-and-skip, so a typo can't leave the daemon quietly
  running with fewer tools than configured.

- **Three console lists silently dropped rows they could not identify.** Each was a
  de-duplication key built by *coercing* a possibly-absent field, which turns
  absence into a value that then collides with every other absence.

  `useCursorPager` merged every page through `String(r[idKey])`. For a row without
  that field the result is the truthy string `"undefined"`, so the guard written to
  *keep* unidentifiable rows (`if (id && seen.has(id))`) never fired for them: the
  first id-less row poisoned the seen-set and each later one was discarded as a
  phantom duplicate. The hook backs `/api/runs`, `/api/agents`, `/api/inbox`,
  `/api/board`, `/api/memory` and the twelve journal-backed `*_log` endpoints, and
  `AgentActivityRow.seq?` is declared optional — id-less rows are contract-legal
  input, not a hypothetical.

  `recentAttentionAlerts`, `attentionAlertCount` and `notableEvents` keyed each row
  on `e.id`, falling back to a kind-and-seq template. An event carrying neither field
  degrades that to a constant — `"task.failed-"` for every run failure — so two
  distinct failures collapsed into one: the cockpit strip, its badge and the mission
  timeline all undercounted real signals.

  All three now share one rule, `eventDedupKey` (`frontend/src/lib/rundetail.ts`),
  which tests *presence* (`!= null`, so a genuine `seq: 0` — the first journaled
  event — survives), namespaces `s`/`i` so `seq: 1` cannot collide with `id: "1"`,
  and returns `""` for a row that cannot identify itself. Callers must then keep the
  row rather than dedup on a shared constant. `mergeEvents` was already the only site
  getting this right; it is now the single source of truth instead of a lone good
  example, and it rejects a present-but-blank `id: ""`, which carries no information
  and would otherwise hand every blank-id event the same key.

- **Dismissing an alert that had no id or seq never stuck.** `rowOf` minted row
  identity from `e.id`, or else a kind-and-seq template whose seq term fell back to
  `Math.random()` — and that one value serves at once as the `mergeAlerts` dedup key,
  the React key, and the dismissal key persisted to `localStorage`. With neither field
  present it was different on every call, so `dismiss()` stored an id that could never
  match again: the alert resurfaced on the next mount indefinitely, and the 400-entry
  cap filled with orphaned random ids.
  Identity is now a pure function of event content, falling back to an FNV-1a digest
  of `kind|subject|correlation_id|ts_unix_ms`. Deliberately *not* a positional index:
  `rowOf` runs over the seeded live buffer, every SSE append and the journal
  backfill, whose results are merged and re-sorted by timestamp, so a position-derived
  id drifts as history backfills and un-dismisses the row in a new costume. Rows that
  do carry an id or a seq keep their exact previous shape, so dismissals an operator
  already saved still resolve.

- **`tools/changelog-split --emit` could destroy changelog history it cannot
  regenerate.** The split tree, not root `CHANGELOG.md`, holds the only copy of most
  released notes: root carries one version block while the tree holds `v1.0.0.md`,
  `v0.1.0.md` and ten `m*-m*.md` milestone slices, none of which root can rebuild.
  The tool treated root as its sole source anyway and pruned every `.md` outside the
  current write set, so an emit driven by root's two-line pointer deleted the
  tree-only releases and the buckets outright and rewrote `unreleased/current.md`
  from 86,688 bytes to 288 — and `--force`, added to let a maintainer adopt
  hand-held files, discarded that working set silently.
  Emit is now ownership-gated: every tree file the tool writes carries a trailing
  `generated by tools/changelog-split` comment, and a file without it is neither
  overwritten nor deleted. `--force` adopts such files but still cannot discard the
  working set — dropping lines that appear in no generated output needs
  `--discard-working-set`, which first copies `current.md` to a timestamped
  `.bak-` file. Loss is measured line-wise rather than by size, because a release
  slice legitimately shrinks `current.md` by moving `**M###**` chunks into buckets:
  relocated content is accounted for, only content with nowhere to go is refused.

- **Release files were addressed under a doubled name.** `versionHeaderRe` captures
  the tag verbatim, and real headers read `## [v1.1.0]`, so prefixing unconditionally
  produced `vv1.1.0.md`. `--verify` reported a missing release file and `--emit`
  would have written that stray name while pruning the real `v1.1.0.md`. The tag is
  now stripped of a leading `v` before the prefix, so both `## [1.0.0]` and
  `## [v1.1.0]` forms resolve to `v1.0.0.md` / `v1.1.0.md`.

- **The tool could not read its own output, so it was a one-shot migrator.**
  `renderMain` replaced root's released blocks and working-set content with a pointer
  plus a `## Releases` index, but `buildSplit` requires at least one version block and
  takes the working set from root — a second `--emit`, or `--verify` after the first,
  died with `no released version blocks found`. Root now round-trips: the working set
  and each released block are re-emitted verbatim, the pointer is added only when
  missing, and the derived index moves to the end, which required a companion parser
  rule that a version body ends at the next `## ` header of *any* kind — otherwise the
  index was swallowed into the last release's body and copied into its tree file, so
  root never reached a fixed point. This inverts a previously pinned invariant
  ("root should not inline released bodies"): the alternative was a tool that cannot
  be run twice. Two emits against one root now leave it byte-identical, and
  `--verify` reaches green once the tree is adopted.

- **`--verify` listed the same defects in a different order on every run.** It
  iterated the expected-file map directly, and Go randomises map order, so CI logs and
  any diff of gate output were un-reproducible. Paths are now sorted and printed in
  slash form, making the report identical across runs and byte-identical between
  Windows and POSIX.

- **A forced `--emit` could delete milestone history and still report success.** The
  loss gate inspected only one file: it worked out which lines an emit would drop by
  scanning every document it generates, but applied that accounting solely to
  `unreleased/current.md`. `--force` adopts every tree target the run writes, though,
  so a forced emit replaced a hand-held bucket whose content appears in no generated
  output — on a throwaway copy of the real tree one such run cut `m600-m649.md` from
  1,704 lines to 354 and exited 0, and the same path cost two `README.md` lines,
  three in `REORG-LOG.md` and sixty-five in `v1.1.0.md`. Under the decision that the
  split tree is canonical, those were the only copies. The accounting was already
  general, so the repair was to ask its question of every tree file this run writes,
  in sorted order for a reproducible refusal, with the root changelog still excluded
  because regenerating that index is the tool's job. A refusal still lands before the
  prune and before any write, so a blocked emit leaves the whole tree untouched, and
  `--discard-working-set` now backs up each affected file rather than only the working
  set. `treeguard_test.go` pins both halves: a hand-held bucket survives a forced
  emit, and a re-emit over a tree the tool already owns is never refused. The second
  assertion is what caught a regression in the fix itself, where the generated readme
  and reorg log were left out of the index, so an ordinary second run read its own
  `README.md` as entirely orphaned and broke emit idempotency.

- **The Rust SDK could serialize a number that is not valid JSON.** `Value::to_json`
  wrote every float through Rust's `Display`, which renders a non-finite value as
  `inf`, `-inf` or `NaN` — spellings `Value::parse` itself rejects. This is reachable
  through the parser, not only through hand-built values: Rust's `f64` conversion
  saturates instead of failing, so an overflowing exponent in a daemon response yields
  `+inf`, and `Value::Float` is a public variant, so a caller can hold `NaN` directly.
  A `parse` -> `to_json` -> `parse` round trip therefore dropped the value, breaking
  the crate's own round-trip invariant, and a request body assembled with `to_json()`
  was text the daemon could not decode. Non-finite floats now serialize as `null`, the
  choice `JSON.stringify` makes, so `to_json` always yields valid JSON. Returning an
  error instead was rejected on evidence: `to_json` discards the writer's `Result`, so
  an error would truncate the output silently — worse than the bug it reported. Finite
  values are untouched, including huge-but-finite ones and negative zero, and both
  `i64` extremes keep their exact form, so the fix cannot quietly corrupt a real cost
  or usage figure.

- **The Python SDK read one event stream differently from its sibling SDKs.**
  `_parse_sse` built each `data:` value with `.lstrip()`, but the `text/event-stream`
  rule removes exactly one space after the colon and treats everything past it as
  content; further leading spaces, and leading tabs, were destroyed. Leading whitespace
  ahead of a JSON value is invisible to `json.loads`, so the damage surfaced only on the
  `{"raw": ...}` fallback that carries a non-JSON payload — which is where it silently
  rewrote the text, stripping the indentation of every line of a multi-line event. The
  sharper half of the impact was cross-language: the Rust client strips a single space
  and the TypeScript client replaces a single leading space, so one stream parsed to
  different values depending on which SDK consumed it. (The Go client has no stream
  parser to compare against — its only `data:` occurrences are image URLs — so this was
  Python against Rust and TypeScript, not a three-way drift.) The value now loses one
  leading space, which is safe because `pyproject.toml` requires Python 3.9 or newer and
  the package is standard-library only; the asyncio client delegates to this same
  parser, so its streams were affected identically and are fixed by the same line.
  `event:` still trims rather than stripping one space — the same shape, but event names
  carry no whitespace, so it has no observable effect and was left alone rather than
  widening this change.

- **`--emit --force` dropped the releases that root only declares in its index.**
  `renderReadme`, `renderReorgLog` and `renderMain` built their release lists solely from
  root's parsed version blocks, and root carries a single such block, so an adopt run
  rewrote `README.md` and `REORG-LOG.md` without their `v1.0.0.md` and `v0.1.0.md` lines —
  content those files held and no generator could reproduce. Root's hand-written
  `Releases` index already declared the tag and date for both, but nothing parsed it, so
  the same two pointers vanished from root on the next render too.
  `parseDeclaredReleases` + `extraReleases` now feed declared releases into all three
  renderers, which also keeps root a fixed point: a second parse sees the same release set
  instead of a shrunk one.
  - The two pure-derived index files were exempted from the working-set loss gate so
    adoption can proceed at all; prose notes are **not** exempted, and a hand-written
    subsection count still counts as lost, because it is derived data no generator may
    silently rewrite.
  - Release *narrative* is a different kind of content and was not force-fed into an
    index: `v1.1.0.md`'s body lines belong in root's version block, which
    `renderVersion` re-emits verbatim, and moving them there is a content migration
    rather than a code change.
  - Proven on a throwaway copy: `--emit --force` without `--discard-working-set` exits 0
    with zero discarded lines and zero backups, and `--verify` reaches exit 0 after a
    re-emit. `TestGeneratedIndexFilesNameDeclaredReleases` asserts the release lines
    appear in generated **bytes**, so the absorption claim does not lean on the exemption;
    `TestDeclaredReleasesRoundTripIsStable` guards the fixed point and
    `TestAdoptingDerivedIndexFilesNeedsNoDiscardFlag` covers hand-held index files.
  - **The real tree is still not adoptable as committed.** Its working set contains four
    bare milestone references, so a release slice files a large chunk into a hand-held
    bucket and the generalized loss gate refuses the emit — the guard behaving correctly,
    not a regression.

- **`--discard-working-set` turned the changelog gate red on the tree it had just made
  safe.** `backupFile` writes its copy *beside* the file it preserves, producing
  `unreleased/current.md.bak-<UTC stamp>`, while `checkSplitTree` validates `unreleased/`
  against a strict allow-list — `current.md` or a bucket filename — and errors on anything
  else as an unexpected file. So taking the safety copy that the loss gate itself promises
  flipped `go run ./tools/changelog-lint` from green to red, and a committed backup would
  hold the gate red indefinitely. Self-inflicted this session: the backup mechanism and the
  widened gate are both recent additions, and neither had been checked against the other.
  - Fix is one anchored exemption matching the exact reference layout `20060102T150405Z`,
    so a look-alike with a malformed or missing stamp still errors. The backup is
    deliberately not shape-checked, because its purpose is to hold superseded bytes
    verbatim rather than present a valid layout.
  - Proven on the production path, not only a hand-written fixture:
    `--emit --force --discard-working-set` against a scratch copy generated
    `current.md.bak-…` and `v1.1.0.md.bak-…`, both measured as rejected by the old
    allow-list and accepted by the new one, and lint then exits 0 on that tree. An
    attribution control — appending one character to the stamp — sent the same tree red and
    restoring it returned green, so the exit code belongs to the exemption rather than to
    the tree.
  - `TestLintStillRejectsMalformedBackups` is the counter-direction guard: a stamp that is
    not a timestamp, an empty stamp, one missing its trailing `Z`, one with the wrong digit
    count, and the pre-existing unrecognized-file case all still fail the gate.
  - **Two findings reported, not fixed** (one issue per round): the same function silently
    *ignores* an unrecognized `.md` sitting at the split **root**, which is the
    mirror-image false green and exactly how a doubled-prefix release filename once went
    unnoticed; and the bucket allow-list matches any digit width, so a range like
    `m1-m2.md` is accepted.

- **That first finding is now fixed: an unrecognized markdown file at the split root fails
  the gate.** `checkSplitTree`'s root loop matched each filename against `releaseFileRe`,
  shape-checked the ones that hit, and had no rejection branch — anything that failed the
  pattern was passed over without a word, while the `unreleased/` loop three lines below
  already rejects unexpected files. The validator therefore enforced the rule in one
  directory and not the other, which is how `vv1.1.0.md`, the doubled-prefix filename
  `changelog-split` emitted before its filename fix, validated green while being referenced
  by nothing.
  - The new rule is deliberately narrower than the `unreleased/` one. That loop rejects
    *any* unexpected file; the root loop rejects only `.md`, because
    `TestCheckSplitTreeNoReleases` plants a non-markdown `notes.txt` at the root and depends
    on it being ignored. Full symmetry would have broken an existing test for a reason
    nobody asked for.
  - Discard backups keep their exemption. A pre-flight over the real tree confirmed all five
    committed root filenames are still accepted, so closing the hole cannot turn this
    repository's own layout red.
  - Proven by five stray names that each returned nil before the fix and are rejected after
    it. The counter-direction guard `TestLintAcceptsKnownRootFiles` (valid release files,
    root and unreleased backups, the required index pair, a subdirectory, `notes.txt`)
    passes both before and after, which makes it a non-regression check rather than a proof.
    The load-bearing check is end to end: a real `--emit --force --discard-working-set`
    writes `v1.1.0.md.bak-<stamp>` at the root and lint exits 0 on that tree, while planting
    `vv1.1.0.md` in the same tree returns exit 1 and removing it returns green — so the
    verdict belongs to the new rule and not to the tree.
  - **Still open:** the bucket allow-list accepts any digit width, so `m1-m2.md` is treated
    as valid; and neither changelog gate appears in any workflow file, so this stronger
    validator still runs automatically nowhere.

- **AWS `credential_process` credentials now refresh at expiry.** The IMDS and STS AssumeRole
  sources cache temporary credentials only until `Expiration` minus a 60-second refresh lead;
  the `credential_process` source parsed the helper's output but discarded `Expiration` and
  memoized it under a process-lifetime `sync.Once`, so a helper minting temporary credentials
  (the advertised aws-vault / 1Password wrapper case) was used exactly once per daemon life —
  after which every AWS signing call failed with `ExpiredToken` until restart. The helper is
  now re-run when the cached credential nears expiry, and a failed re-run is suppressed
  briefly instead of being retried for every credential name; helpers that advertise no
  expiry still run once.

- **The AWS credential lookups stop re-running doomed fetches.** One chain resolution probes
  three credential names in sequence, and each failed fetch used to be retried for the next
  name — up to three identical network calls per resolution (10-second timeout each) against
  a refused or black-holed endpoint, repeated for the daemon's lifetime. The AssumeRole,
  web-identity and SSO caches now suppress retries for 30 seconds after a failure (mirroring
  the IMDS layer's negative cache), so one resolution costs at most one doomed call and the
  chain still falls through to the next source.

- **Agent subprocess tokens can no longer exceed the parent's burst ceiling.**
  `CreateSubprocessToken` halved the parent's burst without a floor, so a parent capped at
  burst 1 halved to 0 — and the mint path re-defaults a zero burst to 10, handing the child
  ten times the operator's configured allowance. The halving now floors at 1, mirroring the
  expiry clamp (a subprocess never outlives its parent) and the HTTP mint path's identical
  clamp; regression tests cover the floor and the halving above it.

- **SSO role credentials without a session token are rejected.** `GetRoleCredentials` returns
  temporary STS credentials that always carry one, and the STS and web-identity parsers
  already refused token-less responses; the SSO parser accepted them, letting the chain pair
  SSO's key pair with a session token from another source — credentials that cannot sign
  together, surfacing as cryptic `SignatureDoesNotMatch` failures instead of a clear
  malformed-response error.

- **A truncated SSO token cache fails closed.** The AWS CLI always writes `expiresAt` to its
  SSO token cache — its own refresh depends on it — but a cache holding an access token with
  no expiry was previously treated as never-expiring, sending an ancient bearer token to the
  portal (an opaque 401) instead of the actionable error. Such a cache is now rejected at
  read time with the re-login guidance, before any network call.

- **`scripts/build.sh` no longer claims a build artifact it never produces.** The `build`
  target is a compile check — `go build ./...` writes no binaries — but it printed
  `Build complete: $(go env GOBIN)/agezt` and the header promised the same stamped binary as
  `make build`, which emits nothing either. The message and header now describe what the
  script actually does; runnable daemons come from `make install` or the dev scripts.

- **Agent-gateway rate limits are keyed per token, not per subprocess name.** Top-level tokens
  carry no subprocess id, so they all shared one bucket whose limits came from whichever token
  arrived first: a tighter-limited token rode a looser bucket (a limit bypass), or the reverse
  throttled a token on another's budget. Buckets are now keyed by the token's unique id, with
  regression tests proving a 1-request-per-minute token is actually refused past its budget
  while an unrelated token is untouched.

- **The shell tool's 64 KiB output budget is enforced on combined output.** Warden caps stdout
  and stderr each at the limit and the tool concatenated them, so a command with ~40 KiB on
  both streams shipped ~80 KiB to the model with no truncation marker — neither stream alone
  tripped its cap, so warden's truncation flag never fired. The renderer now tail-truncates
  the combined output to the budget and always marks it; under-budget output passes through
  byte-for-byte.

- **The shared HTTP router enforces the route method it records.** `Handle` validated,
  normalized and logged each route's method allowlist but never wired it: every route —
  including the console's POST-only mutation endpoints (`/api/files/delete`,
  `/api/rollback/apply`, `/api/login`, the plan-run stream, the workflow hooks) — accepted any
  HTTP method, and the route inspector reported a tighter policy than the server applied. A
  wrong method now draws 405 with an `Allow` header; the auth wrapper stays outermost, so
  unauthenticated requests keep their 401, and the empty-method migration default still
  accepts everything.

- **The TypeScript SDK leaked the SSE connection on every early stream exit.** `parseSSE()`
  released the stream reader without cancelling it, so a consumer that `break`ed out of
  `runStream()` / `mailboxWatch()` — the natural `if (event === "done") break` shape — left the
  underlying HTTP request and socket open for as long as the upstream kept the stream alive,
  one leaked connection per run; an exception in the consumer's loop body leaked identically.
  The reader is now cancelled in the same `finally`, aborting the request and closing the
  socket (a cancellation rejection is swallowed so the consumer's original error still
  surfaces). Bounded regression tests prove the server observes socket close after an early
  exit at both call sites.

- **`pulse` engine tests no longer race the goroutine against `t.TempDir` cleanup.**
  `Engine.Start` ran its heartbeat loop on a bare goroutine and the test helper tore the
  journal, state store and bus down as soon as the test function returned — so
  `TestBeatTriggersOnDemandTick` (and any other test that called `Start`) hit
  `t.TempDir RemoveAll cleanup: unlinkat .../002: directory not empty` under the race
  detector whenever `tickOnce` was still in flight when `t.Cleanup` ran. The engine now
  carries a `sync.WaitGroup` that the goroutine `Done`s on exit and the test helper
  `Wait`s before closing the journal, so `t.TempDir` cleanup only sees an idle goroutine.
  The CI `race-depth (linux, cgo)` job — which previously concluded success 6/12 over the
  dozen runs measured 2026-09-06 — flips to deterministic pass; verified locally on
  Windows with `go test ./kernel/pulse/ -count=3` (3 × 3 PASS) and full kernel regression
  `go test ./kernel/... -count=1` (85/85 PASS).

- **The netguard drift alarm was never armed.** `toolreg.Set.NetguardGaps` reports egress-guarded
  tools whose built instances do not implement `NetguardAware` — their SSRF refusals never reach the
  journal, so a blocked request looks identical to one that was never made. It shipped with Phase 2.2
  and only its own unit test ever called it, against a fixture `Set`; boot never ran it, so a real
  gap was undetectable. It now runs against the real built `Set` in `buildTools` and warns on stderr:
  an unjournaled refusal is a visibility loss, not an open door, so it degrades rather than refusing
  to boot. Against the current tree it fires nothing.

  Found because `deadcodecheck` runs the analyzer **without** `-test`, so "reachable" means
  "reachable from a binary". Adding `-test` would have cleared thirteen of fifteen findings in one
  line and hidden this class of bug permanently, so the strictness stays.

  Deleted rather than kept: `channelwire.BuildAll` (a duplicate of the manifest walk `main.go`
  already performs), `channelwire.Describe` (zero references anywhere), `channelwire.MissingFactories`
  (the real manifest-vs-factory check runs in `plugins/builtinchannels` against actual manifests),
  and the legacy pulse observer shim — `funcObservers`, `SetDiskWatch`, `SetProbeWatch` and the type
  switch they forced on every availability check, which collapses `diskWatchAvailable` and
  `probeWatchAvailable` into one method. Same-package test-only helpers moved into `_test.go` files
  instead of being allowlisted; exactly one symbol could not move (`toolreg.Names`, whose consumer is
  a ratchet in the package that registers its specs) and is pinned by `file|symbol`, never by
  directory, so the next dead function in that file is still reported.

- **Fix: `MetricGrid`'s Tailwind-class `cols` were applied as an invalid inline
  `grid-template-columns` value,** which the browser dropped — silently collapsing the Activity and
  Insights metric rows to one full-width card each. The class form now routes to `className`
  (regression-tested).

- **Fix frontend `lib/language.ts` regressions introduced during the C2 P2 `lib/languages.ts → lib/language.ts` rename.** The rename collapsed three behavioural guarantees that downstream tests (`languages.test.ts`) and consumers (`markdown.ts` inline file-mention parser, `FileMention.tsx`) depended on:
  - `extOf(".gitignore")` returned `"gitignore"` — restored to `""` (a leading dotfile has no extension).
  - `extOf("foo.dir/bar")` returned `"dir"` — restored to `""` (when the last `/` comes after the last `.`, the segment is a directory, not an extension).
  - `fileMentionRegex()` greedily consumed surrounding characters, producing tokens like `"see notes/x.md"` (whitespace) or `"(notes/x.md"` (punctuation); URLs like `https://example.com/x.md` matched the path portion after `://`. Restored the lookbehind/lookahead regex (`(?<=^|\s|[\(\["'])…(?=$|\s|[\)\]"'. ,;:!?])`) so the match is the exact path and the inline file-mention pipeline in `lib/markdown.ts` emits clean `{ t: "file", v: "notes/x.md" }` tokens.
  - Memoised the compiled regex (previous implementation rebuilt it on every call).
  - Updated the now-orphaned `lib/languages.test.ts` import to `./language` so `tsc --noEmit` is clean.
  - Verification: `tsc --noEmit` clean, `vitest run` 177 files / 1461 tests pass (including `languages.test.ts` 9/9, `markdown.test.ts` 25/25, `FileMention.test.tsx` 3/3), `go build ./...` and `go vet ./...` clean (frontend-only change).

- **A daily workflow trigger could be saved, shown, and never fire.** `dailyAtRe` accepts a
  one-digit hour (`9:05`), but the trigger runner decided "has today's time arrived?" by comparing
  that stored value **as a string** against `now.Format("15:04")`, which is always two-digit. Every
  possible clock value begins with `0`, `1` or `2`, and all three sort below `9` (`0x39`), so
  `"9:05"` read as "not yet due" for all 1440 minutes of the day.

  The failure was total and silent: `Save` accepted the config, `Validate` passed it, the console
  rendered "daily at 9:05", and the workflow never ran — no error, no journal record, nothing to
  point at. Any one-digit hour was affected; the zero-padded form operators copied from the field's
  `09:00` placeholder was always fine, which is why the defect survived review.

  Fixed at the single parse chokepoint rather than at the call site: `canonicalDailyAt` pads the
  hour in `TriggerSpec`, so the runner and the console detail view compare like with like. This
  also repairs rows already on disk — they are normalized on read, so no store migration is needed.
  `Validate` deliberately still accepts `9:05`: tightening the regex would have turned a
  previously-valid saved config into an error, and would have left existing broken rows broken.

  Proof: a full-day sweep through the real `Store.Save` → `StartTriggers` → `onTick` path, with a
  zero-padded control in the same store so a harness fault could not masquerade as the bug. Pre-fix
  the control fired once and `9:05` fired 0 times (exit 1); post-fix both fire once and the fire
  reason reads `cron daily 09:05`. Promoted as `TestCanonicalDailyAt`,
  `TestTriggerSpec_NormalizesDailyAt` and `TestCronTrigger_UnpaddedDailyAtFires` (which also pins the
  09:04 boundary, so padding cannot degrade into "always due").

- **The expense view's "This month" total could silently ignore a valid date.** A datalake `date` is free text. Verified on every write path: `Lake.Insert` documents "Fields are stored verbatim", `Lake.Update` merges the patch as-is, `handleDataInsert` (kernel/controlplane/datalake.go) forwards the raw JSON map, the agent's `db` tool (plugins/tools/db) forwards `in.Record`, and the console editor's own `coerce()` handles `number`/`money`/`bool`/`tags` but falls through to `return s` for a `date` field — there is no `type="date"` input in the frontend at all. So `"2026-9-5"` is a legal stored value from an agent or a keyboard, while `ExpenseView` assumed the canonical `YYYY-MM-DD` width.

  Two consequences, both silent. `String(date).startsWith("2026-09")` is false for `"2026-9-20"`, so that row vanished from the **money total** the owner reads on the dashboard. And the "recent" list used `localeCompare` on the raw string, where `"2026-9-5" > "2026-10-01"` because `'9'` (0x39) beats `'1'` at index 5 — September outranked October.

  Same root cause as the workflow `daily_at` defect fixed this round: a value compared as a string whose format was never canonicalized. `lib/datalakedate.ts` now holds the rule — `dayKey` pads to fixed-width `YYYY-MM-DD` and returns `""` for anything without an unambiguous calendar date, `monthKey` is its `YYYY-MM` prefix. Equal width plus zero padding is what makes lexicographic order equal chronological order; `""` is the lowest key, so an unreadable date sinks to the end of the list and matches no month rather than being guessed into one. Stored values are still displayed as written — only the comparison changed.

  Proof: both symptoms fail against the unfixed view — `'This month10,00' to contain '15,00'` and the ordering assertion returning `0`. Assertions compare money through the component's own `toLocaleString` options, because this machine's ICU renders 15 as `15,00` and a literal `"15.00"` would have tested the locale, not the code. Pinned as `datalakedate.test.ts` (16 cases, including a totality check that any key it returns is fixed-width, and one pinning the documented scope that month/day are range-checked but not calendar-validated per month) plus two `<Data/>` render tests. The same comparison survived in `CalendarView`, which the follow-on entry below closes.

  Both date suites pin the clock (`vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime`) with fixed literals rather than deriving fixtures from the wall clock. The first version derived the non-canonical spelling from the real date, which yields `2026-10-20` in October: that satisfies `startsWith("2026-10")`, so the month assertion would have PASSED against unfixed code purely depending on the day CI ran — verified by evaluating the old expression across months 09–12. A fixture that only bites on some dates proves nothing. Only `Date` is faked, so `findByText` still polls real timers.

- **The calendar agenda could file a past event as Upcoming.** `CalendarView` made three comparisons against the raw stored `date` string: an ascending `localeCompare` for the agenda order, plus `>= today` and `< today` to split Upcoming from Past. With `date` free text (see the preceding entry), `"2026-9-20" >= "2026-10-05"` is true because `'9'` (0x39) beats `'1'` at index 5 — so an event ten days in the past was listed as upcoming, and `"2026-10-20"` sorted above `"2026-10-9"`, putting the 20th before the 9th.

  Now every date in the view is routed through the shared `dayKey` once (`const day = (r) => dayKey(r.fields?.date)`) and all three comparisons use it, so the split and the ordering are chronological rather than textual. Reusing `lib/datalakedate` rather than re-deriving a parser here is the point: two views, one rule, no way for them to drift.

  One deliberate consequence: a date that cannot be read keys to `""`, which is below every real day, so it now lands in Past. Previously a garbage value like `"xyz"` outranked today's date ('x' > '2') and appeared in the upcoming list — an unreadable event is not evidence of something scheduled, so sinking it is the safer side.

  Proof: two failing tests captured before the change — `expected 2 to be 1` for the Upcoming count, and the soonest-first ordering returning `0`. Both are locale-proof: the counts come from the view's own `Upcoming · N` / `Past · N` headers, which render a plain integer, and no assertion touches `toLocaleString`. The clock is pinned with `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime`, because fixtures derived from the *real* date only discriminate on some days — a test that passes pre-fix depending on when CI runs proves nothing. Only `Date` is faked, so `findByText` still polls real timers. A third test in the same suite pins the sink-to-Past behaviour described above, so the deliberate change is enforced rather than merely asserted.

- **"This month" and the agenda split moved when the operator crossed a timezone.** Both bespoke data views derived "now" with `new Date().toISOString()`, which reports **UTC**, and then compared it against a stored `date` — a bare LOCAL calendar day carrying no zone. Within a day of a month edge the two frames name different months, so the answer depended on the operator's offset rather than on the data.

  The two views failed in opposite directions, which is why this is not a rounding detail. East of UTC (e.g. UTC+14) UTC still says September after the operator's October has begun, so the dashboard's "This month" money total dropped the entire current month. West of UTC the reverse: UTC already says October while the operator is still in September, so a future month's spend was reported as already spent, and the operator's OWN today sorted below `today` — today's events vanished from the agenda into Past. A fixed offset would correct exactly one of the two.

  `lib/datalakedate` gained `localDayKey` / `localMonthKey`, which read `getFullYear` / `getMonth` / `getDate` — the local frame the stored values are written in, and already the repo's idiom for a wall date (`unixToLocalInput` in `views/Schedules.tsx`). An invalid `Date` yields `""`, matching `dayKey`'s lowest-key contract. Both views call these once instead of inlining `toISOString()`, so the frame is decided in exactly one place.

  Proof: four tests fix ONE absolute instant and vary only `process.env.TZ`, with `Pacific/Kiritimati` (UTC+14) and `America/New_York` (UTC-4) chosen precisely because they straddle the boundary in opposite directions. Every stored date in them is already canonical `YYYY-MM-DD`, so padding cannot account for a failure and the timezone is the only axis under test. Pre-fix deltas were `expected 'This month5,00' to contain '40,00'`, `expected 'This month40,00' to contain '5,00'`, and Upcoming counts of `2` and `0` where `1` was correct. A date-independent `Total` assertion passed in all four cases, which is what rules out a render or harness fault rather than the bug. `process.env.TZ` was first verified to take effect mid-process on this platform (offsets `+840` / `-240` observed in a single run); each suite restores it, because TZ is process-wide state and `= undefined` would leave Node reading the literal string `"undefined"`.

- **Non-canonical dates are stopped at the source, on both write seams.** The three entries above made every consumer tolerant of any spelling; this one removes the need to be. A `date` field is free text on every write path — the console editor's `coerce()` handled number/money/bool/tags but fell through to raw text for `date`, and the kernel stored fields verbatim — so `"2026-9-5"` could still be written by an operator's freehand text or by an agent, leaving every future consumer to pay the canonicalization tax.

  The kernel is the authoritative seam: `handleDataInsert` (kernel/controlplane) and the agent's `db` tool (plugins/tools/db) both call `Lake.Insert`/`Lake.Update` directly, so a UI-only fix would have left agent-written rows non-canonical. `canonicalizeDateFields` normalizes the string values of fields the schema DECLARES as `date` — `"2026-9-5"` and `"2026/9/5"` become `"2026-09-05"`. Declaration is the trigger because the schema is explicitly advisory and records may carry extra keys: something that merely looks like a date in a text field is the operator's own content. The rule is deliberately stricter than the read-side `dayKey`: `dayKey` may truncate a timestamp to its day because it only feeds a comparison, but rewriting stored data that way would destroy the time the operator typed, so only a value that is EXACTLY one whole date is touched. Out-of-range and unparseable values are stored as written — never guessed at, and never rejected, so no previously-accepted write becomes an error. It is copy-on-write: `Insert` has always aliased the caller's map into the stored Record, and rewriting it in place would have mutated the caller's data as a side effect (pinned by test). `Update` normalizes only the patch, so an unrelated edit never quietly rewrites a stored value.

  The console editor's `coerce()` gained the same branch via `lib/datalakedate.canonicalDate`, so a freehand date leaves the UI already canonical and the optimistic row never shows the raw spelling. The two implementations mirror each other and their fixture tables are identical case for case (`datalakedate.test.ts` and `datewrite_test.go`), so they cannot drift silently across the language seam.

  Proof, kernel first: `datewrite_test.go` failed pre-fix with `stored date = 2026-9-5, want 2026-09-05`, `re-read date = 2026-9-5` (the raw form is what persisted to disk), and `patched date = 2026-10-2, want 2026-10-02`; four tests pass after, including the guards that an unrelated update does not rewrite a stored value, a schema-less collection stays verbatim, and a numeric value in a date field survives. Frontend: the editor-submit test drove the real modal and failed pre-fix with `expected to be called with ['/api/data/insert', …]` (Number of calls: 1 — the submit happened, with the raw spelling), plus two `canonicalDate` unit cases that failed on the missing export; all pass after. Two harness faults were caught and fixed on the way rather than trusted: the field label renders the name PLUS a type badge ("date date"), so an exact `getByLabelText` query missed it, and the new `coerce` branch initially called `canonicalDate` without importing it — surfaced by the test as a `ReferenceError` and confirmed by `tsc` as exactly the class of defect typecheck catches.

- **"Update available" meant merely "different", so a rolled-back catalogue offered a downgrade as an update.** `Manager.List` set `UpdateAvailable` from string inequality between the installed and catalogued versions. Inequality carries no ordering, so whenever the catalogue held an OLDER version than the installed one — a marketplace that rolled back, or shipped a prerelease of a release already installed — the listing advertised an update, and an operator following the badge would silently lose code. The field's own doc comment ("true when installed at a different version than catalogued") was the bug stated as a contract.

  There was no version comparator anywhere in the Go tree, and the market's own `semverRe` admits exactly the inputs where a string compare lies: multi-digit components (`"1.10.0"` sorts below `"1.9.0"`, since `'1' < '9'`) and prereleases (`"2.0.0-rc.1"` does not sort below `"2.0.0"` at all).

  `kernel/market/version.go` adds `compareVersions` with semver precedence: the numeric core first, then prerelease where absence beats presence, dot-separated identifiers compare numerically when both are numeric, numeric identifiers rank below alphanumeric ones, and a longer identifier list is higher when every shared identifier matches. Build metadata is ignored per spec. A version that does not parse falls back to plain string order rather than an error, because versions also arrive from `installed.json`, which an operator can hand-edit, and a browse listing must never fail — or panic — on malformed provenance. `List` now requires the catalogued version to be strictly newer.

  Proof: `TestListUpdateAvailableRequiresStrictlyNewer` drives the real `List` path over a stub `Library` (that interface exists precisely so catalogue sources plug in without market importing them) and failed pre-fix on exactly the ordering cases — `installed "2.0.0" vs catalog "1.9.0" (catalogue rolled back): UpdateAvailable = true, want false`, and identically for `"2.0.0" vs "2.0.0-rc.1"` and `"1.0.0" vs "1.0.0-beta.2"` — while the equal and genuinely-newer rows passed, which is what pins the failure to the ordering semantics rather than the harness. The comparator itself is pinned by the spec's own precedence chain (`1.0.0-alpha < 1.0.0-alpha.1 < 1.0.0-alpha.beta < 1.0.0-beta < 1.0.0-beta.2 < 1.0.0-beta.11 < 1.0.0-rc.1 < 1.0.0`), asserted in both argument orders, plus multi-digit cores and a malformed-input table that must never panic. Gates: the focused market suite is green with no regression to the existing install/uninstall/listing tests, and a full `go test ./...` run (sequentially, not concurrently with the frontend suite) is green across every package.

- **`market install` could silently downgrade an installed pack.** `Manager.Install` never consulted the existing install record: it resolved the pack, materialized it, then `RecordInstall` upserted by name — so installing an older pack overwrote provenance with no error anywhere, and `List`, which orders versions, would afterwards report nothing to update either. The agent tool always installs the catalogued version with no version argument at all, so a marketplace that rolled back would downgrade every agent-initiated install invisibly.

  `Install` now refuses a strictly-older version, reusing `compareVersions` — the one ordering rule — and its error names both versions and the supported path ("uninstall first", because Uninstall reverses the installed footprint before a fresh install records its own). The guard runs after `Validate` and before signature verification, vetting and materialization, so a refusal leaves no partial footprint and streams no misleading progress events. Re-installing the SAME version still works: "Idempotent: re-installing updates the record" is a documented contract, and a guard that over-refused would have silently broken it.

  Proof: three tests over the package's own fakes (`installguard_test.go`), sharing one store while the catalogue serves different versions of the same pack — the real `Install` path, no shortcuts. Pre-fix: `installing 1.9.0 over 2.0.0 succeeded: silent downgrade`, and `catalogue rollback to a previously-installed version succeeded` for the update-then-rollback sequence; the control test asserting same-version re-install and genuine updates succeed PASSED pre-fix, which is what makes it a guard against over-refusal rather than a third copy of the same assertion. Post-fix all three pass, together with assertions that the install record still names the newer version and that no second skill or MCP server was materialized. Gates: the full market suite is green, `go vet` and gofmt clean, and a full `go test ./...` run is green across every package — including the control-plane and CLI packages whose handlers call Install.

- **An unqualified pack resolution picked a marketplace alphabetically, not by version.** `compositeLibrary.ResolvePack` with no marketplace qualifier walked the synced marketplaces in the order `CachedMarketplaces` returns them — which is sorted by marketplace NAME — and returned the first hit. When two remotes carried the same pack, which version an operator or agent received was decided by the marketplaces' names: a marketplace sorting earlier held the clash even while carrying the older pack. The agent tool installs with no marketplace qualifier at all, so for a pack published by several sources the version was an alphabetical accident.

  Resolution now picks the NEWEST version across synced marketplaces, reusing `compareVersions`. Two policies are preserved and pinned by test: the built-in Official seed still wins any name clash ("a remote can't shadow Official"), even when a remote carries a strictly newer version — newest-wins deliberately does not reach past that pre-existing policy — and a QUALIFIED marketplace still returns exactly that marketplace's pack even when another carries a newer one, because qualifying is an explicit choice of source. Ties keep the alphabetically-first marketplace, so the choice stays deterministic.

  Proof: pre-fix exactly one test failed — `unqualified resolve with older pack in the alphabetically-first marketplace: got version 1.9.0, want 2.0.0` — while the mirror case (newer pack in the alphabetically-first marketplace) and both policy pins PASSED pre-fix, which is what makes them controls rather than restatements of the bug. The fixture drives the real sync path: two httptest marketplaces synced into one store under source names chosen so that iteration order and version order disagree. One fixture fault was caught before being trusted: the shadow-policy test initially synced a pack the builtin did not carry, so the builtin "won" by being the only source — vacuous. Both remotes now carry the builtin's own pack at a strictly newer version, so the policy is genuinely exercised. Gates: the full market suite is green, `go vet` and gofmt clean, and a full `go test ./...` run is green across every package.

  Known limitation, flagged rather than fixed: an explicit `version` argument for a REMOTE pack is still not honored — it was ignored before this change too (resolution was by marketplace name order); it now resolves deterministically to the newest. Honoring it needs a version-aware cache lookup and is a separate change — closed by the follow-on entry below.

- **An explicit version request for a remote pack is now honored; previously both remote branches silently ignored it.** `ResolvePack` dropped its `version` argument twice: unqualified resolution returned the newest version regardless of what was asked, and a qualified marketplace returned whatever it happened to have cached. An operator asking to install a pack at 1.9.0 could silently materialize 2.0.0 — the requested version never reached the resolution at all, so the install record and the skills that materialized were for a version nobody asked for.

  Both branches now honor the argument through `compareVersions` (so `+build` metadata is precedence-neutral, as everywhere else): an exact match is returned; anything else is an ERROR naming what was asked and what actually exists — `pack "x" not found at version 3.0.0 (cached: aaa-market@1.9.0, zzz-market@2.0.0)` unqualified, and `acme caches "x" at 1.9.0, not 2.0.0` when qualified — never a silent substitute. Resolution without a version is unchanged: newest across synced marketplaces, builtin Official still shadowing every clash.

  Proof: three tests over the same real-sync fixture (`libraryversion_test.go`, two httptest marketplaces synced into one store). Pre-fix: `asked for 1.9.0: got 2.0.0`, `asked for 2.0.0-rc.1: got 2.0.0` (a prerelease is not its release), `asked for 1.9.0: got 1.10.0` (multi-digit, where string order also lies), `asked for absent version 3.0.0, silently resolved 2.0.0`, and `qualified resolve silently returned a version other than the one requested` — while the row asking for the NEWEST passed pre-fix, the control that pins honor-or-error rather than blanket refusal. Post-fix every case passes, including assertions that the absent-version error names the requested and both cached versions so an operator can act. Gates: the full market suite is green, `go vet` and gofmt clean, deadcodecheck clean, and a full `go test ./...` run is green across every package — including the control-plane and CLI packages that pass `version` through from operator arguments.

- **The builtin Official catalogue silently ignored an explicit version request too — and it ran FIRST, so it shadowed the fix above.** `builtinmarket.ResolvePack` discarded its version parameter outright (`func (l *Library) ResolvePack(_, name, _ string)`): the builtin index is name → one pack and every builtin carries `1.0.0`, so asking for any other version silently returned 1.0.0. Worse, the composite library consults the builtin before the synced marketplaces, so a version a remote genuinely carries would have been silently substituted by the builtin's 1.0.0 before the version-honoring remote branches could run at all.

  `ResolvePack` now treats an explicit version as an exact request — honored when Official carries it, otherwise an error naming what Official actually has (`Official carries "x" at 1.0.0, not 2.0.0`), never a silent substitute. The refusal composes correctly: an unqualified composite lookup swallows a builtin miss and continues to the synced marketplaces, so a version Official lacks now resolves from a marketplace that has it, while a lookup qualified as `official` returns the error. To compare from another package without forking the rule, the comparator is exported as `market.CompareVersions` (17 call sites renamed — one rule, one name, no second implementation).

  Proof: `TestResolvePackHonorsExplicitVersion` over the real `New()` catalogue failed pre-fix with `asked "browseruse-pack" at 9.9.9, silently resolved 1.0.0`, while the controls — no version requested, and the catalogue's own version — passed before it. Post-fix the refusal's error names both the requested and the catalogue's version, so an operator can act. Gates: both touched packages green (`kernel/market`, `plugins/builtinmarket`), `go vet` clean, gofmt clean across all six changed files, deadcodecheck clean (the newly exported symbol is used cross-package, not dead), and a full `go test ./...` run is green across every package — including the control-plane and CLI packages that pass `version` through.

- **The generated changelog indexes would have listed an m1000+ bucket between m100-m199 and m200-m299.** `tools/changelog-split` ordered the bucket keys in both generated indexes — the README "Layout" listing and the reorg log's "Unreleased slices" — with byte sort. Bucket names are fixed-width only while every milestone is three digits: once the tree carries an m1000+ bucket, byte order places it after m100-m199 (`'-'` < `'0'` at index 4) but before m200-m299 (`'1'` < `'2'`), so an operator scanning either index for where recent work landed would find the newest slice buried in the middle of the list. The tree does not carry that bucket yet; it is one purely-four-digit subsection in the working set away from it.

  Both sorts now go through `bucketLess`, which orders keys by the milestone `bucketFor` itself names (parsing the leading number), with byte order as the deterministic tie-break for the two m600 buckets that share a starting hundred. Non-milestone keys (`current`) keep sorting first, as before. Because every bucket on disk today is three-digit, numeric and byte order agree on the current set — the emitted files do not change a byte, so emit idempotency over the existing tree is untouched, and the fix bites exactly when the four-digit bucket appears.

  Proof: two tests call the real renderers (`bucketorder_test.go` — pure functions taking the bucket map) with a fixture carrying every on-disk bucket plus m1000+. Pre-fix both failed with the predicted sequence (`[m100-m199 m1000+ m200-m299 …]`, wanting m1000+ last); post-fix both pass with the exact expected order. The idempotency and loss-gate suites still pass because the loss gate indexes generated documents as a set of lines, so reordering lines within a generated file cannot orphan content. Gates: the full changelog-split package (47 tests) green, `go vet` and gofmt clean, deadcodecheck clean, and a full `go test ./...` run green across every package.

- **A Library implementation that ignored an explicit version argument could silently substitute its own.** The market `Library` interface makes an explicit version an exact request, and both production Libraries honor it — but an interface cannot force a third-party implementation to. `compositeLibrary.ResolvePack` returned whatever the builtin seed handed back whenever it came with `err == nil`, so a contract-violating Library answered a request it did not satisfy with its own version, and `Install` would have materialized that unasked-for version.

  The composite now verifies what it was handed via `market.CompareVersions`: the builtin's answer is returned only when it carries the requested version (or no version was requested). A mismatch is treated as the miss it should have been — for an `official`-qualified lookup that is an error naming the returned and the requested version; for an unqualified lookup resolution falls through to the synced marketplaces, exactly as it does when a contract-honoring builtin answers "not at that version", so a remote genuinely carrying the version still serves the operator. The builtin shadow policy for unversioned lookups is untouched.

  Proof: two tests (`librarydefensive_test.go`) drive the composite with `fakeLib`, the package's existing one-pack Library stub, which by construction ignores the version argument — precisely the contract violation being guarded against. Pre-fix both failed on the substitution (`version-ignoring builtin silently substituted 1.0.0 for requested 9.9.9`; `builtin's 1.0.0 shadowed a marketplace carrying the requested 9.9.9`) while the no-version and own-version controls passed; post-fix the qualified case errors naming both versions, the unqualified case resolves the remote's 9.9.9, and with no remote carrying it the request still fails loudly instead of falling back. Gates: the full market package green, `go vet` and gofmt clean, deadcodecheck clean, and a full `go test ./...` run green across every package.

- **The control plane wrote its identity on disk in place (W3.60).** `runtime/control.addr`, `runtime/control.token` (the daemon's **primary admin token** — it authorizes everything, on any tenant) and `chat_prompts.json` (the operator's saved prompt library) were written with plain `os.WriteFile`, which opens the target with `O_TRUNC` and writes into it. Two consequences, both measured: a reader in **another process** — the CLI, the Go SDK and the Web UI proxy, none of them under the daemon's lock — can observe a **torn** file, and `os.WriteFile` applies its mode only when it **creates** the file, so the mode on disk was a property of *whoever wrote last*: a leftover **read-only** file from an earlier run kept its mode and made the daemon's own write fail outright ("Access is denied"). The prompt library is the sharp end of it, because `kernel/app/persona` **drops an unparseable** library rather than failing the read — a torn file therefore does not surface as an error, it surfaces as an **empty library**, with the operator's prompts gone and no reason given.

  All three now go through the platform's canonical writer, `internal/atomicfile`: a unique temp file in the target's directory, `fsync`, `chmod`, then a rename over the target. A reader never sees a half-written file; the file is **replaced** rather than rewritten, so a reader that already holds it open keeps a whole file; and the mode is **re-asserted on every write**, so a leftover file's mode cannot survive and cannot stop the write. The control plane names the platform's writer **directly** — `internal/...` is a foundation layer, so this costs no import edge — and the architecture ratchet went from 13 to **10** raw-write call sites (the import ratchet is unchanged at 13).

  Proof: seven permanent tests over the writer's **guarantee** rather than its mechanism — the file's identity changes when it is rewritten (measured through an **open handle**, because a Windows path stat does not carry the file index), the file ends up writable by its owner, the content is whole, a reader holding the file open never sees a torn one, and a leftover read-only file cannot stop the daemon's own write. Twelve mutations, twelve caught, in two independent passes with identical logs; one of them is measured by the archcheck call-site gate rather than by a test. Gates: archcheck (315 packages, 13 import and 10 call sites), the dead-code, dependency, SDK-parity, structure, changelog and doc-claims gates, `go vet`, `staticcheck`, gofmt, and a full `go test ./...` run are green.

- **The sandbox wrote the files it runs in place (W3.61).** The code_exec tool wrote the **entry script** the interpreter runs, the **extra files** the program reads and the **stdin file** the program reads with plain `os.WriteFile`; the execution profile wrote the **vault's value** — the secret file mount it hands to the child process by path — the same way. `os.WriteFile` opens the target with `O_TRUNC` and writes into it, so a reader in another process sees a **torn** file — and the reader here is a **child process**, or (for the SSH/K8s/Modal/Daytona backends) **another machine** that receives the workspace. A short script is not an error the interpreter can report: it may be a **valid prefix that runs and stops early**. A short secret mount is a **partial API key** in the child, which reads as an authentication failure rather than as a broken file. And `os.WriteFile` applies its mode only when it **creates** the file, while a **project** workspace keeps its files across calls — so a leftover **read-only** file made the write **fail outright** (`EACCES` on POSIX, "Access is denied" on Windows), stopping the sandbox from running the operator's code at all.

  All four writes now go through the platform's canonical writer, `internal/atomicfile`: a unique temp file in the target's directory, `fsync`, `chmod`, then a rename over the target. A reader never sees a half-written file; the file is **replaced** rather than rewritten; and the mode is **re-asserted** on every write, so a leftover file's mode cannot survive and cannot stop the write. The architecture ratchet went from 10 to **6** raw-write call sites (the import ratchet is unchanged at 13 — `internal/...` is a foundation layer, so naming the platform's writer directly costs no edge).

  One **deliberate behaviour change**: the stdin write's error used to be **swallowed** (`_ = os.WriteFile(...)`), and it is now reported like every other write in the same function. The program **reads** that file, so a silently missing stdin reads as EOF and looks exactly like an operator who typed nothing.

  Proof: ten permanent tests over the writer's **guarantee** — the file's identity changes when it is rewritten (measured through an **open handle**), the file ends up writable by its owner, the content is whole, a reader holding the file open never sees a torn one, a leftover read-only file cannot stop the write, and a failed stdin write is reported. Twelve mutations, twelve caught, in two independent passes with identical logs; two of them are measured by the archcheck call-site gate rather than by a test. The **first** pass reported two survivors, and both were a **test gap** rather than a code gap: a test that asserts the **content** cannot tell a rename from a truncate, because the bytes a reader sees are whole either way — so the guarantee was re-measured where it lives, in the file's **identity**. Gates: archcheck (315 packages, 13 import and 6 call sites), the dead-code, dependency, SDK-parity, structure, changelog and doc-claims gates, `go vet`, `staticcheck`, gofmt, and a full `go test ./...` run are green.

- **A published marketplace could be half-written, and a corrupt one was silently emptied (W3.62).** `agt market publish` writes the pack body and the marketplace index into a directory that is **meant to be served statically**, and two parties read what it writes: **remote clients**, which fetch `marketplace.json` and every pack it lists (`kernel/market/sync.go`), and **the publisher itself**, which reads the index back on the next publish to merge the new pack in. Both files were written with plain `os.WriteFile`, so a client could fetch a **half-written** index (invalid JSON, sync fails) or a pack it could not verify.

  Worse, the publisher's own read-back **ignored the parse error** (`_ = json.Unmarshal(existing, &mp) // a corrupt index is overwritten fresh`). A half-written index therefore did not fail the publish: it was treated as "there is no catalogue here" and the index was written fresh with **only the pack being published** — so every pack published before it was **silently dropped from the catalogue**. The pack files stayed on disk, nothing listed them any more, and the operator was never told. The same happened to an index corrupted by anything else.

  Both writes now go through the package's own `atomicWrite` (a unique temp file, `fsync`, `chmod`, then a rename over the target), and the read-back **refuses** instead of resetting: a corrupt index fails the publish and **names the file**, so the operator can move it aside (to start a new catalogue) or repair it. The corrupt file is left exactly as it was — it is the operator's evidence and their decision. A marketplace directory with **no** index yet still publishes a fresh one: "no index" is a first publish, not corruption. The architecture ratchet went from 6 to **4** raw-write call sites (the import ratchet is unchanged at 13 — this package already imports the platform's writer).

  Proof: five permanent tests — the pack and the index are **replaced** (measured through an **open handle**, because a Windows path stat does not carry the file index) and hold the new content, the index keeps **every** published pack, a corrupt index is **refused** with the file left untouched and the earlier pack intact, a leftover **read-only** file cannot stop the next publish, and the published files stay **readable by others** because the directory is served. Ten mutations, ten caught, in two independent passes with identical logs; one of them is measured by the archcheck call-site gate rather than by a test. The **first** pass reported two build errors, and both were the **mutation's** defect rather than the code's: skipping the index write left a variable **declared and not used**, and writing the pack empty did the same — a build error says nothing about the behaviour, so both mutations now write an empty slice of the same variable and the **test** does the catching. Gates: archcheck (315 packages, 13 import and 4 call sites), the dead-code, dependency, SDK-parity, structure, changelog and doc-claims gates, `go vet`, `staticcheck`, gofmt, and a full `go test ./...` run are green.

- **The browser wrote its tab state in place (W3.63).** The tab state is the
  browser session's **memory**: one JSON file per session and tab, holding
  the tab's final URL and the snapshot refs a later call can reuse. It is
  read back by `resolveTabURL` (to fill in the URL of a `tab_id` the caller
  passed) and by `ResolveTabRef` (to turn a `ref` into a selector), it
  **survives daemon restarts**, and there is **no mutex** around the save and
  the read — so two concurrent `browser.action` invocations can interleave.
  It was written with plain `os.WriteFile`, so a reader could observe a
  **torn** state: a state that does not parse fails the next call loudly,
  but a state that **does** parse can carry a **truncated URL** — and the
  driver would then navigate to it. The mode had the same problem as
  everywhere else: `os.WriteFile` applies its mode only when it **creates**
  the file, the state file survives across calls and restarts, and a leftover
  **read-only** state made the next save **fail outright** (`EACCES` on
  POSIX, "Access is denied" on Windows) — the browser stopped recording the
  tab at all.

  The state is now written through the platform's canonical writer
  (`internal/atomicfile`): a unique temp file, `fsync`, `chmod`, then a
  rename over the target. It is **replaced** rather than rewritten, the mode
  is **re-asserted** on every write, and a reader always sees a whole state.
  The architecture ratchet went from 4 to **3** raw-write call sites (the
  import ratchet is unchanged at 13 — `internal/...` is a foundation layer).

  Proof: five permanent tests — the state is **replaced** (measured through an
  **open handle**, because a Windows path stat does not carry the file index)
  and holds the new URL and refs, a reader holding it open sees a **whole**
  file, a leftover **read-only** state cannot stop the next save, the state
  is not readable by others, and it stays inside the session root. Six
  mutations, six caught, in two independent passes with identical logs —
  including one that **truncates the saved URL** (the hazard itself) and one
  measured by the archcheck call-site gate. The **first** pass reported one
  build error, and it was the **harness's** fault rather than the code's:
  the mutation that reverted the tab state left the `atomicfile` import
  unused, and the harness was supposed to remove that import as part of the
  mutation. Gates: archcheck (315 packages, 13 import and 3 call sites), the
  dead-code, dependency, SDK-parity, structure, changelog and doc-claims
  gates, `go vet`, `staticcheck`, gofmt, and a full `go test ./...` run are
  green.

- **The kernel reached into a module for a pure function (W3.64).** The
  "do-it-for-sure" loop — run a task, verify it was actually accomplished,
  retry with the verifier's gap fed back, up to a bounded budget — lived in
  `kernel/modules/work/assure`, and the run engine reached across a module
  boundary to call it. The package was **measured before it was touched**, and
  the measurement said it **was never a module**: no store, no file, no bus,
  no model, no clock — it held two closures (`RunFn`, `VerifyFn`), a budget and
  a loop. The rows (`Verdict`, `Attempt`, `Result`) and the verdict parser had
  been in the contract layer since W3.31, so what was left in the module was
  the loop and a set of **aliases and delegations** — a pass-through package
  whose only production reason to exist was a name for something else.

  The loop now lives in the contract layer, in
  `kernel/contract/assureapi/loop.go`, beside the rows it produces: the
  contract's own rule is "rows, constants and pure functions only", and the
  loop is a pure function — the same shape as `contract/reasoningapi`'s
  runner and `contract/workflowapi`'s runner. The module package is
  **deleted**, and with it the kernel's last edge into a module's
  implementation: after this slice the kernel reaches **no module
  implementation at all** (the only module imports left in `kernel/runtime`
  are `agents/api` and `reasoning/api`, and an `api` package is the one
  import a module may make across boundaries).

  **Nothing an operator can observe changed.** `KernelAPI.RunAssured` returned
  `(string, assure.Result, error)` where `assure.Result` was a type alias for
  the contract's `Result`, so the interface, the callers and the wire are
  identical; the module's `ParseVerdict` was a delegation to the contract's
  parser. The loop's body is unchanged line for line.

  Proof: twelve permanent tests in the contract package — the seven loop
  tests moved with the loop, the three malformed-verdict cases moved with the
  parser, and two **new** ones (the attempt number is **one-based**, and the
  history carries every attempt) because the mutation run found the attempt
  number was never asserted. Ten mutations, ten caught, in two independent
  passes with byte-identical logs — including the two that name the loop's
  real contract: the verifier must judge the **ORIGINAL** task (a
  gap-augmented task is a different task, so "complete" would mean something
  else), and the gap must reach the next attempt (a retry that does not know
  what was missing is a blind retry). The architecture ratchet went from 13 to
  **12** import edges; the forbidden-call ratchet is unchanged at 3, and those
  three sites are already atomic by another means. Gates: archcheck (314
  packages, 12 import and 3 call sites), the dead-code, dependency,
  SDK-parity, structure, changelog and doc-claims gates, `go vet`,
  `staticcheck`, gofmt, and a full `go test ./...` run are green.

- **The adapters reached into a layer-3 package to render a conversation
  (W3.65).** The OpenAI-compatible API and the Web UI Chat view both fold a
  multi-turn conversation into a single Agezt intent (the governed loop is
  single-intent by design), and both reached into `kernel/convo` — a
  **layer-3** package — to do it. An adapter may reach the contract and the
  platform layers and nothing else, so both edges were architecture debt the
  ratchet was counting. The package was two symbols in one file
  (`Turn{Role, Text}` and `TranscriptIntent(turns)`) whose only import was
  `strings`: no store, no file, no bus, no model, no clock — a package that
  holds no state is not a module. The row and the rule moved to
  `kernel/contract/convoapi`, the package is **deleted**, and the
  OpenAI-compatible API, the Web UI Chat view and the app layer's summarizer
  all name the contract. **No behaviour changed**: the rule's body is
  identical, no exported signature names the row, and the row is not a wire
  row.

  Proof: nine permanent tests — the six that travelled with the rule and
  three new ones the mutation run demanded, because the rule's **doc
  comment** promised three things no test asserted ("Role is
  case-insensitive", "system and developer are leading guidance", "a lone user
  turn"). Ten mutations, ten caught, in two independent passes with
  byte-identical logs; the eleventh thing this slice moved is measured by the
  architecture ratchet, which went from 12 to **10** import edges. The
  **first** pass reported two skips, and both were the **harness's** fault —
  one anchor did not exist, and the other was the sharp one: the harness
  compared the mutated file with the original using PowerShell's `-eq`, which
  is case-insensitive, so the mutation that lowercases the "User:" label
  looked like no change at all. Gates: archcheck (314 packages, 10 import
  and 3 call sites), the dead-code, dependency, SDK-parity, structure,
  changelog and doc-claims gates, `go vet`, `staticcheck`, gofmt, and a full
  `go test ./...` run are green.

- **The pulse module reached into the runs module for one function (W3.66).**
  The pulse's optional LLM salience refine asks a model to score a delta, and
  the model's answer has to become a **typed value** — the structured-output
  path, `agent.GenerateObject` — and `kernel/pulse` reached **into the runs
  module** to call it. A module may not name another module; the host injects
  the path. The memory module got that treatment in W3.57; the pulse module
  had not. The path is not the memory module's and not the pulse module's — it
  is the way a model answer becomes a typed value — so it now lives in the
  provider's own contract, `kernel/contract/llm` (`llm.Generator`), and
  `memoryapi.Generator` is an **alias** of it: one spelling for one thing.
  The daemon injects it (`Generator: agent.GenerateObject`); a host that wires
  no path gets **no** refine — the severity score stands and nothing pretends
  a model was asked.

  Proof: six permanent tests over a path that was **entirely untested** before
  this slice — the refine asks the injected path and the model is asked about
  *this* change, the refine is opt-in (`PULSE_LLM=on`), no path means no
  refine and no panic, an unusable answer is a skip rather than a zero score,
  and the model's score is bounded to [0,1] — plus the daemon's own end-to-end
  test: with a mock provider the journal must carry a `pulse.salience` event
  whose reason and score are the model's. Without that test a daemon that
  forgot to inject the path would look exactly like a daemon with the refine
  switched off: the pulse keeps working, it just gets quieter, and nothing
  reports that the refine is dead. Ten mutations, ten caught, in two
  independent passes with byte-identical logs, two of them aimed at the
  wiring. The architecture ratchet went from 10 to **9** import edges. Gates:
  archcheck (314 packages, 9 import and 3 call sites), the dead-code,
  dependency, SDK-parity, structure, changelog and doc-claims gates, `go
  vet`, `staticcheck`, gofmt, and a full `go test ./...` run are green.

### Removed

- **The last architecture allowlist entry, and the module's handle behind it.**
  `tools/archcheck/allowlist.txt` carried one line for years:
  `cross-module kernel/modules/agents/selfrepair -> kernel/runtime`. The
  self-repair module no longer imports the daemon, so the line is gone and both
  allowlists hold comments only — `go run ./tools/archcheck -summary` reads
  **340 packages, 0 violations, 0 allowlisted import violations and 0
  allowlisted call sites**. Every module boundary in the tree is now a rule the
  gate enforces rather than a line in a debt ledger. Eight new tests hold the
  line: five in the module (the daemon's package may not be imported; the
  ports answer for the host that supplied nothing; the wake refuses; the scan
  arrives in the module's own vocabulary; the profile binding is asked of the
  host) and three in the daemon (every port is filled; the profile door really
  binds the run; a host with no kernel holds no healer).

- **The console's test-only modules — nine of them, and the chain that fell
  with them.** `lib/{catalog,insights,routingSuggest,snapshot,telemetry,toolbox}.ts`,
  `components/{FlightRecorder,JarvisPresenceCard}.tsx` and
  `components/ui/advanced.tsx` were imported only by their own tests: leftovers
  of retired views (Catalog, Insights, Routing, Backup snapshot, Toolbox,
  Dashboard) and two components nothing rendered. knip could not catch them —
  it counts a test's import as usage — so the boundary measurement did. Deleting
  them fell a chain: `lib/replay.ts` existed only to serve the deleted
  `FlightRecorder`, and the voice feature's `index.ts` barrel existed only to
  re-export `transcribeAudio`, which had moved down to the shared layer. Both
  are gone, with their tests.

- **The `api-keys` and `configcenter` features.** Neither was a feature: both
  were shared primitives wearing a feature's name, and each was reachable from
  three others (`Models & Keys`, `Connections`, `Channels`, `Voice`, `Setup`).
  They live in `src/components/apikeys/` and `src/components/configcenter/`
  now, where the shared layer belongs.

- **`contract/fixtures/` — the self-validating fixtures.** Eight hand-written
  event payloads and `fixtures_test.go` (194 lines) checked a fixture's own
  shape instead of asking any emitter to produce it: they could not fail when
  the daemon changed. The two fixtures the console actually reads moved next to
  their only consumer (`frontend/fixtures/`); the other six, their Go test and
  the package are gone. A payload the daemon produces now belongs in
  `sdk/fixtures/` — recorded, not written by hand.

- **`tools/sdkparity` and `docs/SDK-PARITY.md`.** The static report scraped the
  daemon's routes with a regex over `kernel/restapi/restapi*.go` and each SDK's
  sources for the same strings; its `-check` failed only when the REPORT was
  stale, and it never failed because an SDK lacked a route. The routes now come
  from a table and the SDKs hold generated constants, so the coverage question
  is a test. `make sdk-parity` becomes `make sdk-gen-check`.

- **Removed: the kernel's reach on the world model (W3.54).** The kernel held
  the world-model module's concrete graph and **opened the graph's file**
  itself; the reflection engine and the run executor named the module's
  concrete type as well. The kernel now holds the **contract's ports** —
  `worldmodelapi.Graph` (**fourteen** verbs) and `worldmodelapi.Store`
  (**eight** verbs) — and the module keeps the entity, relation, scored,
  neighbour, upsert and decay-options rows, the kind and verb vocabularies and
  the empty-name sentinel as **aliases**.
  The **active rules travel with the rows**: `Entity.Active()` and
  `Relation.Active()` decide whether a node still counts, and a Go type alias
  cannot carry methods — so the rules moved with the rows into the contract.
  The **publisher is a port, not the bus**: the graph journals through a
  one-verb port that answers with the event's id (the entity's provenance),
  because the durable envelope carries the hash chain and the contract layer
  may not name it.
  The graph is built by a **builder the daemon injects** and the file is the
  daemon's: `cmd/agezt`'s composition root opens `worldmodel/worldmodel.json`
  and hands over the builder, and the kernel calls it with the store it was
  given and its own publisher — so the graph journals through the kernel's bus
  without either side naming the other's implementation.
  A kernel with **no** graph registers **no world tool** (a tool that calls
  into nothing would answer the agent with a panic), the reflection engine
  decays nothing, and the app layer refuses every surface ("the world model is
  not available on this daemon"). The architecture ratchet went from 37 to 33
  edges.
  No behaviour changed: the graph is still the same store, under the same
  directory, journaling the same events.

  - **Removed: the kernel's reach on the skill library (W3.55).** The kernel
    held the skills module's concrete forge and **opened the library's file**
    itself; the run executor, the context selector, the marketplace and the
    control plane named the module's concrete type or rows as well. The kernel
    now holds the **contract's ports** — `skillapi.Curator` (**twenty**
    verbs), `skillapi.Store` (**five** verbs) and a one-verb
    `skillapi.Publisher` — and the module keeps the scored, activation-directive
    and hygiene-report rows, the three sentinels and the retrieval/directive
    rules as **aliases**.
    The **rules travel with the rows**: the retrieval ranking decides which
    skill is offered to a run and the directive parser decides what the run's
    intent really says once the control line is stripped — both are pure
    functions over the contract's rows, so they moved with the rows into the
    contract.
    The **port is split, not widened**: `skillapi.Forge` stays at its five
    verbs (the seam the agent-facing tool drives, and the one every plugin's
    fake implements), and the wider surface the kernel, the control plane and
    the app layer need is the `Curator`, composed of narrow ports so each
    keeps a single meaning.
    The **publisher is a port, not the bus**: the forge journals through a
    one-verb port that answers with the event's id (the skill's provenance),
    because the durable envelope carries the hash chain and the contract layer
    may not name it.
    The forge is built by a **builder the daemon injects** and the file is the
    daemon's: `cmd/agezt`'s composition root opens `skills/skills.json` and
    hands over the builder, and the kernel calls it with the store it was
    given and its own publisher — so every transition journals through the
    kernel's bus without either side naming the other's implementation. A
    **tenant** curates its own skills, because the library lives under the base
    dir.
    A daemon with **no** library answers instead of panicking: the kernel
    holds a nil port (the status and the metrics report zero), and the app
    layer refuses every surface ("the skill library is not available on this
    daemon"). The architecture ratchet went from 33 to 28 edges.
    Also removed as dead: the module's `WithCorrelation` (a context key
    nothing ever read) and the kernel's `SkillStore()` accessor (called from
    nowhere, and the only reason the kernel needed the file store's type).
    No behaviour changed: the library is still the same store, under the same
    directory, journaling the same events.

- **Removed: the kernel's reach on the memory (W3.57).** The kernel held the
  memory module's concrete manager and **opened the memory's file** itself; the
  run executor, the control plane, the agent gateway and the context selector
  named the module's concrete type or rows as well, and the module itself
  reached into the **runs** module for the structured-output path. The kernel
  now holds the **contract's ports** — and the contract `memoryapi` is **new**:
  the memory had no contract before, and that was the whole reason the layers
  above it had to name the module. It carries the rows (`Record`,
  `RememberSpec`, `Scored`, the type and evidence vocabularies, the profile,
  brain, hygiene, audit and clean reports), the **sentinels**
  (`ErrRecordNotFound`, `ErrEmptyContent`), the **rules** (`ValidType`) and the
  **ports**: a six-verb `Store`, a one-verb `Publisher`, a **nine-verb**
  `Reader`, a **five-verb** `Writer`, a **five-verb** `Maintainer`, a
  **three-verb** `Distiller`, a one-verb `Tooler`, a `ReaderWriter` and the
  `Manager` — the composition of the halves. The module keeps every name as an
  **alias**, so there is one row and one spelling of it and `errors.Is` matches
  on both sides of the module boundary.
  The **port is split six ways, not widened**: the gateway only looks notes up
  and writes them, so it takes the `ReaderWriter`; the context selector only
  reads, so it takes the `Reader`. A single wide port would have handed the
  gateway the whole memory lifecycle (audit, prune, distil).
  The **rules travel with the rows**: `Record.Active()`, `Record.Suspended()`,
  `Record.Expired()` and `Record.Usable()` decide whether a note still counts,
  and a Go type alias cannot carry methods — so the rules moved with the rows
  into the contract. `ValidType` is the same story: the membership set is part
  of the type's meaning.
  The **structured-output sentinel moved too**: `llm.ErrNoObjectGenerated` is
  the contract's and `kernel/agent` keeps the name as an alias — that is what
  lets the `memory -> kernel/agent` edge go at all, because the path became a
  **port** (`memoryapi.Generator`) the **daemon injects** and the module never
  names the runs module. The **publisher answers with the event's id**, not the
  envelope: the durable envelope carries the hash chain and the contract layer
  may not name it, and what the manager needs is the id — the record's
  `SourceEvent` provenance. The **context seam lives in the contract**
  (`WithCorrelation`/`CorrelationFrom`/`WithScope`/`ScopeFrom`): a context key
  is an identity, and two packages that each define one would not see each
  other's values. The **test seam stays off the port**: `SetEmbedder` is
  deliberately not a port verb — the embedder is a live-configuration seam
  given at construction time.
  The memory's file is the **daemon's**: `cmd/agezt`'s composition root opens
  `memory/memory.json`, hands over the store, names the module through the
  **builder** and injects the generator; the kernel calls the builder with the
  store and its own publisher, so the manager journals through the kernel's bus
  without either side naming the other's implementation.
  A daemon with **no** memory answers instead of panicking, and the answers
  differ by direction: the **reads** answer **"no memory"** (through the
  kernel's nil-safe surface), and the **writes refuse** with `ErrNoMemory`
  rather than calling into nothing — the refusal is deliberately not a silent
  no-op, because "nothing was forgotten" and "there is nothing to forget" are
  different answers. The architecture ratchet went from 24 to 18 edges.
  No behaviour changed: the memory is still the same store, under the same
  directory, journaling the same events, and the same notes reach the same
  runs.

- **Removed: the adapters' reach on the message board (W3.59).** The control
  plane held the board module's concrete `*board.Store` — and **opened the
  board's file itself** as a read fallback — the REST mailbox held the
  concrete store, and the self-repair module named the module for **one row**
  (the message). The board's surface had **three shapes** — the contract's
  port, the module's concrete store and the app layer's own copy of the same
  **eleven** methods — and the last two are what the layers above the module
  had to name. The contract `boardapi` needed **nothing new**: the store's
  port was already there (the board **tool**, a plugin, has taken the store
  through it since W3.21, and the tool registry has held it since W3.39a), so
  what was left were the **adapters** and the **module** naming the module
  anyway. The control plane, the REST mailbox and self-repair now speak
  `boardapi.Store` / `boardapi.Message`, and the app layer's own interface is
  an **alias** of the contract's port — one shape instead of three.
  The daemon converts the concrete store to the port **where the value is
  still concrete**. That is not academic: the board store is opened **late**
  and the daemon leaves it nil when it could not be opened, so a nil
  `*board.Store` handed to self-repair's `Mailbox` interface would have been a
  **non-nil** interface — the callee's nil guard would not have fired and the
  first escalation would have dereferenced a board that was not there.
  **Behaviour change**: the control plane's **read fallback** is gone. It used
  to open a fresh read-only view of the board's file when nothing was wired,
  so a board that **could not be opened** looked like a board with **no
  messages** — a silent lie, while the writes were already honest about it.
  A control plane with no board now answers **"the board is not available on
  this daemon"** on the reads **and** the writes, and the REST mailbox keeps
  its **503**. In the daemon's real topology nothing changes: the daemon
  opens the board and wires it.
  The architecture ratchet went from 16 to 13 edges.

- **Removed: the kernel's reach on the MCP registry (W3.58).** The kernel held
  the extensions module's concrete MCP store and **opened the registry's file**
  itself; the marketplace named the module's rows as well. The kernel now holds
  the **contract's ports** — the contract `mcpapi` already existed (the
  agent-facing MCP tool is a plugin and may reach the contract and nothing
  else), and it gains the `ToolDef` row, the `Conn` port (**three** verbs:
  `Tools`, `Call`, `Close`), the `Dialer` and `HTTPDialer` **seams**, the
  `ErrNotFound` sentinel and the `Registry` store port (**six** verbs: `Add`,
  `SetEnabled`, `Remove`, `Get`, `List`, `Count`) — and the module keeps every
  name as an **alias**, so there is one row and one spelling of it and
  `errors.Is` matches on both sides of the module boundary.
  The **port is split, not widened**: the catalog layer only lists, so it takes
  the **one-verb** `RegistrationReader` instead of the whole registry; the
  lifecycle drives the six verbs through the kernel.
  The **dialers became the host's seams**: the clients live in the module and
  the kernel may not name them, so the daemon injects `mcp.Dial` and
  `mcp.DialHTTP`. The old **fallback** — the kernel calling `mcp.Dial` itself
  when no dialer was configured — was exactly what kept the edge alive, and it
  is gone: a kernel with no dialer now **refuses** the attach with a readable
  error, because a nil func value would panic at the call.
  The registry's file is the **daemon's**: `cmd/agezt`'s composition root opens
  `mcp/servers.json` and hands over the port; a registry that cannot be opened
  is a **startup error**, and because the file lives under the base dir a
  tenant keeps its own registry. The module is **not bus-bound** — the
  lifecycle journaling lives one layer up, so there is no publisher port and no
  builder to inject.
  A daemon with **no** registry answers instead of panicking, and the answers
  differ by direction: the **reads** answer **"no servers"** and the **writes
  refuse** with `ErrNoMCPRegistry` rather than calling into nothing. The
  **nil-port surface lives in the kernel and only there** — the catalog now
  reads through the kernel's nil-safe reader instead of the raw port, which is
  a nil-able thing the control plane used to call `List()` on. The architecture
  ratchet went from 18 to 16 edges.
  No behaviour changed: the registry is still the same store, under the same
  directory, journaling the same events, and the same servers are still offered
  to the same runs.

- **Removed: the kernel's reach on the roster (W3.56).** The kernel held the
  agents module's concrete store and **opened the roster's file** itself; the
  run executor, the control plane and the agent gateway named the module's
  concrete type or rows as well. The kernel now holds the **contract's ports**
  — `agentapi.Store` (**eight** verbs: `Add`, `SetEnabled`, `SetRetired`,
  `Update`, `Remove`, `Get`, `List`, `Count`), `agentapi.Reader` (**two**
  verbs) and a one-verb `agentapi.RepairSource` — and the module keeps the
  profile row, the repair result and the two sentinels (`ErrNotFound`,
  `ErrRetired`) as **aliases**, so `errors.Is` matches on both sides of the
  module boundary.
  The **port is split, not widened**: the gateway only looks agents up, so it
  takes the two-verb reader; the control plane drives the lifecycle, so it
  takes the eight-verb store; a repair pass takes the one-verb repair source.
  A single wide port would have handed the gateway the whole agent lifecycle.
  The **rule travels with the row**: the autonomy runbook — a profile's
  trigger/route/recovery/sleep contract — moved with the profile it judges into
  the contract, because the control plane's wake evidence, the run executor's
  sub-agent prep and the daemon's cadence all build the same payload and may
  not name the module to reach the rule. The clock seam (`SetNowForTest`)
  deliberately stays **off** the port: a port is what the layers above the
  module may call, and a clock hook is not theirs.
  The roster's file is the **daemon's**: `cmd/agezt`'s composition root opens
  `roster/roster.json` and hands the kernel the port, and the kernel never
  opens a roster of its own — so a **tenant** keeps **its own** agents, because
  the roster lives under the base dir. This roster is **not** bus-bound: the
  kernel presses the journal, so there is no publisher port and no builder to
  inject.
  A daemon with **no** roster answers instead of panicking, and the answers
  differ by direction: the reads answer **"no agents"** (through the kernel's
  nil-safe helpers), and the writes refuse with "the roster is not available on
  this daemon". The architecture ratchet went from 28 to 24 edges.
  The nil port is why the reads had to move: the app layer's overseer source,
  the guardians' host and the control plane's operation builders took a method
  value from the port, and a method value taken from a nil interface panics
  before the first call — they now go through the kernel's nil-safe readers.
  No behaviour changed: the roster is still the same store, under the same
  directory, journaling the same events.

- **Removed: the kernel's reach on the objective library (W3.53).** The kernel
  held the OKR module's concrete store and **opened the library's file** itself.
  The kernel now holds the **contract's store port** — `okrapi.Store`, nine
  verbs (`Create`, `Get`, `List`, `AddKeyResult`, `LinkTask`, `UnlinkTask`,
  `SetStatus`, `Archive`, `ObjectivesForTask`) — and the module keeps the
  objective, key-result, progress, create and filter rows, the status constants
  and the three sentinels as **aliases**, so there is one row and one spelling
  of it.
  The **rollup rule travels with the row**: "does this goal count as met?" was
  a method on the objective, and a Go type alias cannot carry methods — so the
  rule moved with the row into the contract, and the module's objective is an
  alias that keeps it.
  The port carries **no clock**: the six verbs that stamp a row take
  `nowMS int64`, because the contract layer may not name a clock and a port
  that reads one cannot be tested deterministically.
  The **library's file is the daemon's**: `cmd/agezt`'s composition root opens
  `okr/okr.json` and hands the kernel the port, and a library that cannot be
  opened is a startup error. Because the library lives under the **base dir**,
  each **tenant** curates its own objectives.
  A daemon with **no** library answers three ways, on purpose: the list answers
  the **empty** list; the named read **refuses** (a named thing cannot be
  answered from an empty library — "unknown objective" would blame the id);
  and the write surfaces refuse ("the objective library is not available on
  this daemon") — there is nowhere to write. The architecture ratchet went from
  38 to 37 edges.
  No behaviour changed: the objectives are still the same store, under the same
  directory, rolled up the same way.

- **Removed: the kernel's reach on the curated exemplar library (W3.52).** The
  kernel held the taste module's concrete store and **opened the library's
  file** itself. The kernel now holds the **contract's store port** —
  `tasteapi.Store`, five verbs (`Create`, `Get`, `List`, `ForScope`, `Delete`) —
  and the module keeps every row (`Exemplar`, `CreateSpec`, `Filter`) and the
  `ErrNotFound` sentinel as **aliases**, so there is one row and one spelling of
  it. The **library's file is the daemon's**: `cmd/agezt`'s composition root
  opens `taste/taste.json` and hands the kernel the port, and a library that
  cannot be opened is a startup error. Because the library lives under the
  **base dir**, each **tenant** curates its own exemplars — a tenant can never
  curate the primary's taste anchors.
  The port is the module's whole public surface and no more, and it **carries no
  clock**: `Create` takes `nowMS int64`, because the contract layer may not
  name a clock and a port that reads one cannot be tested deterministically.
  A daemon with **no** library answers two different ways, on purpose: the
  **read** surface answers the **empty** list ("no exemplars" is an honest
  answer, and a nil list would make every reader a potential panic), while the
  **write** surfaces refuse ("the exemplar library is not available on this
  daemon") — there is nowhere to write. The architecture ratchet went from 39
  to 38 edges.
  No behaviour changed: the exemplars are still the same store, under the same
  directory, injected into the same runs.

- **Removed: the kernel's reach on the catalog (W3.51).** The kernel held the
  catalog module's concrete store, **opened the catalog's directory** itself
  and handed the module's concrete row to the run executor, to the governor's
  pricing table and to the scheduled system task. The kernel now holds the
  **contract's** rows and ports — the `Catalog` aggregate (with the **nine
  rules** about it: the down-routing that picks a tool-capable sibling, the
  vision sidecar's choice, the council's seats, the pricing table's lookup),
  the **store** port (five verbs — what the layers above actually drive) and
  the **syncer** port (one verb). Both the directory and the syncer are the
  **daemon's**: `cmd/agezt` opens `catalog/` and hands the kernel the ports;
  the scheduled system task reaches the syncer through the kernel, because the
  module that drives a sync may not name the module that fetches.
  The rules had to travel with the row: a Go type alias cannot carry methods,
  so a rule that stayed in the module could not be reached by the layers above
  it. The syncer's URL and timeout are **parameters, not fields** — a port
  cannot carry mutable state that a caller would have to reach through.
  A daemon with **no** catalog answers two different ways, on purpose: the
  **read** surface answers the **empty** catalog ("no providers" is an honest
  answer, and a nil snapshot would make every reader a potential panic), while
  the **write** surfaces refuse ("the catalog library is not available on this
  daemon") — there is nowhere to write. The architecture ratchet went from 43
  to 39 edges.
  No behaviour changed: the catalog is still the same store, under the same
  directory, with the same lifecycle.

- **Removed: the kernel's reach on the standing-order library (W3.50).** The
  kernel held the standing module's concrete store, **opened the library's
  file** itself and handed the module's concrete type to the run executor and
  to the control plane. The kernel now holds the **contract's store port** —
  `standingapi.Store`, seven verbs (`Add`, `SetEnabled`, `Update`, `Remove`,
  `Get`, `List`, `Count`) — and both the library's file and the library's
  **residents** are the **daemon's**: `cmd/agezt` opens
  `standing/standing.json`, and a library that cannot be opened is a startup
  error. The residents (the event runner and the cron ticker) are built by the
  composition root over that very store, so the kernel's port and the
  residents read the same rows.
  The port is the module's whole public surface and no more: a wider port
  would let a caller reach past the library's own rules (the store validates,
  assigns ids and protects the identity fields the mutator must not touch), and
  a narrower one would force a second shape to be kept in step with it.
  **`ErrNotFound` moved to the contract** — the kernel compares against it (the
  edit path turns "not found" into "the order does not exist") and the kernel
  may not name a module; the module keeps the name as an alias, so the two are
  the same error value and every comparison still holds. The layers above the
  module now name the **contract's** rows (`standingapi.Order`) instead of
  reaching a module to say so.
  A host may now open a kernel **without** a library, and the kernel, the app
  layer (on all five of its surfaces), the guardians' host and the control
  plane's roster surfaces refuse ("the standing library is not available on
  this daemon") or read the port defensively instead of dereferencing nothing.
  The architecture ratchet went from 46 to 43 edges.
  No behaviour changed: the library is still the same store, under the same
  file, with the same lifecycle.

- **Removed: the kernel's reach on the typed schedule library (W3.49).** The
  kernel held the cadence module's concrete store, **opened the library's
  file** itself and held the module's concrete resident; the run-executor
  interface and the control plane named the module's rows. The kernel now
  holds the **contract's ports** — `cadenceapi.HostStore` (twenty verbs: the
  agent-facing tool's eleven plus the nine the host drives) and
  `cadenceapi.Engine` (four verbs: start it, wait for it, wait until it is
  idle, ask how many runs are in flight) — and both the library's file and
  the resident are the **daemon's**: `cmd/agezt` opens
  `cadence/schedules.json`, and a library that cannot be opened is a startup
  error. The resident is built by the composition root over that very store
  and handed over with `SetScheduleEngine`, so the kernel's port and the
  resident read the same rows.
  The port's width is the **weakest holder's**: the agent-facing schedule tool
  keeps the narrow eleven-verb port, and the host's port embeds it, so the two
  shapes cannot drift. The app layer now refuses on every surface when there
  is no library ("the schedule library is not available on this daemon")
  instead of dereferencing nil, and the control plane's roster surfaces read
  the port defensively. The architecture ratchet went from 49 to 46 edges.
  No behaviour changed: the library is still the same store, under the same
  file, with the same lifecycle.

- **Removed: the kernel's reach on the workflow library (W3.48).** The kernel
  held the workflow module's concrete store, **opened the library's file**
  itself and **built the module's engine**; the control plane named the
  module's rows. The kernel now holds the **contract's engine port** —
  `workflowapi.Engine`, eight verbs (`Save`, `Restore`, `SetEnabled`,
  `Remove`, `Run`, `TestNode`, `Draft`, `Refine`) — and both the library's
  file and the engine are the **daemon's**: `cmd/agezt` opens the library,
  and after `Open` it builds the engine over that library and over the
  kernel's own ports (`k.WorkflowPorts()`) and hands it over with
  `SetWorkflowEngine`. The engine's ports are the host's governed paths (its
  bus, its governor, its tool runner, its approvals), so a workflow run keeps
  the host's policy checks, its audit arc and its spend attribution.
  The port's width is the **weakest holder's**: the agent-facing plugin keeps
  the **read side only** (`Get`, `List`), because a plugin that could remove
  or disable a stored workflow would be editing the daemon's library; the
  host's port (`workflowapi.HostStore`) carries the lifecycle verbs, and the
  kernel's own face stays the read side. The rows that travel with the port
  moved to the contract — the host capabilities (`Ports`), the run's
  `Provenance`, the `Trigger` that fired it, the halt sentinel, and the
  approval rows — so there is one copy of each.
  A host may now open a kernel **without** an engine, and both the kernel and
  the app layer refuse ("the workflow engine is not available on this daemon",
  "the workflow library is not available on this daemon") instead of
  dereferencing nothing. The architecture ratchet went from 51 to 49 edges.
  No behaviour changed: the library is still the same store, under the same
  file, with the same lifecycle.

- **Removed: the kernel's reach on the task board (W3.47).** The kernel held
  the workboard module's concrete store, drove seventeen of its methods
  through it and opened the board's file itself; the control plane named the
  module's rows. The kernel now holds the **contract's host port** —
  `workboardapi.HostStore`, twenty verbs — and the store file is the
  **daemon's**: `cmd/agezt` opens it and hands it over. The port's width is
  the host's, not a copy of the store's method list: the agent-facing plugin
  keeps the **read side only** (`Get`, `List`), because a plugin that could
  claim, complete or archive a task would be driving another agent's work
  item. Two rules moved with the port — the not-found error and the retry
  rule — so there is one copy of each.
  A host may now open a kernel **without** a board, and both the kernel and
  the app layer refuse ("the task board is not available on this daemon")
  instead of dereferencing nothing; the proof path distinguishes "no board"
  from "no such task" again. The architecture ratchet went from 53 to 51
  edges. No behaviour changed: the board is still the same store, under the
  same file, with the same lifecycle.

- **Removed: the kernel's reach on the marketplace (W3.46).** The kernel held
  the market module's concrete `*market.Manager`, built the `market` agent tool
  itself and named the module's rows. It now holds the **contract's port** —
  `marketapi.Manager`, eight verbs, the width the control plane actually
  drives — and the five rows that port carries moved to the contract with the
  module keeping every name as an alias. The **tool is the daemon's** now: it
  drives the contract's port, so the composition root builds it and hands it
  over like any other tool, and the `MarketTool` knob is gone from
  `runtime.Config` — the kernel no longer builds a tool, so a knob that said
  "build it" would be a lie.
  The wiring had to preserve **tenant isolation**: the primary kernel and every
  tenant share one tool map, so each kernel now gets its **own** tool, bound
  to its **own** kernel's port. A tenant's kernel never gets a manager, so its
  tool reports the marketplace as unavailable — exactly as before — instead of
  borrowing the primary's manager and installing packs into the primary's
  Forge and MCP registry.
  The kernel also learned to live without a marketplace: the port is nil until
  the daemon wires one, and the tool answers "marketplace is not available on
  this daemon" instead of reaching for a manager the kernel does not have. The
  architecture ratchet went from 54 to 53 edges. No behaviour changed: the
  tool is still registered under the same name, it is still governed by the
  same capability guard, and an install still materializes into the same
  subsystems.

- **Removed: the kernel's reach on the script-tool store (W3.45).** The kernel
  opened the toolforge store, held the module's concrete type and called eight
  methods on it. The daemon now opens the file and hands the kernel the
  contract's port, so the kernel reaches the module no more: the two-verb
  read port the tool registry holds stays exactly as narrow as it was, and a
  wider host port carries the lifecycle verbs the host drives. The module's
  "no such tool" and "not tested" answers became contract rows, because they
  are the answers the host gives. A store that cannot be opened is still a
  startup error — now the daemon's to raise — and a kernel with no store
  refuses every forge operation instead of crashing.

- **Removed: the kernel's reach on the three media tool packages (W3.44).** The
  kernel built the voice, image and rerank tools itself, which meant it named
  the packages they live in — and the adapter seams they are built over. The
  daemon now builds the three tools over its own seams and hands them to the
  kernel as ordinary tools, and the seams themselves became contract rows
  (`kernel/contract/mediaapi`), so the kernel names the contract instead of the
  tool package. The kernel keeps the one accessor it needs — `k.Voice()`,
  which answers "is speech configured?" for the daemon's channel paths and the
  web UI — now with the contract's row. The two tools that persist bytes write
  into the daemon's own artifact store, the same store the kernel holds. The
  architecture ratchet went from 59 to 55 edges. No behaviour changed: the
  tools are still registered under the same names, they are still governed by
  the same capability guard, and their bytes still land in the same place.

- **Removed: the kernel's reach on the artifact module (W3.43).** The kernel
  opened the content-addressed artifact store and the metadata index over it,
  and held both concrete types; the daemon now opens both and hands the kernel
  the contract's ports (`kernel/contract/artifactapi`), so the kernel reaches
  neither the module nor its implementation. The index port is **split**: the
  four verbs a tool may use stay on `artifactapi.Index`, and the six verbs the
  host uses — count, find, record a ref, count the stale entries, collect, and
  install the ref guard — live on the wider `artifactapi.HostIndex`. A plugin
  that receives the index therefore still cannot collect entries, and still
  cannot switch off the journal's protection of the bytes the journal still
  names. The architecture ratchet went from 61 to 59 edges. No behaviour
  changed: a store that cannot be opened is still a startup error — now the
  daemon's to raise — and the journal's ref guard is still installed by the
  kernel, because the journal is the kernel's.

- **Removed: the kernel's reach on the data lake module (W3.42).** The kernel
  opened the personal data lake and held its concrete type; the daemon now
  opens it, seeds its built-in collections and hands the kernel the contract's
  port (`kernel/contract/datalakeapi`), so the kernel reaches neither the
  module nor its implementation. The architecture ratchet went from 63 to 61
  edges. No behaviour changed: a lake that cannot be opened is still a
  startup error — now the daemon's to raise — and a seeding hiccup is still
  best-effort.

- **Removed: the kernel's reach on three modules it did not need (W3.41).** The
  kernel named the workboard's proof module and the assurance module for rows
  that the contract layer already publishes — the modules keep those names as
  aliases, so the kernel now names the contract's rows and the two module
  edges are gone. The seat catalog was the third: it is the daemon's file, so
  the daemon opens it and hands the kernel a port (`kernel/contract/seatapi`),
  and the kernel no longer opens a module's store. The architecture ratchet
  went from 66 to 63 edges; no behaviour changed, and a catalog that cannot
  be opened is still a startup error — now the daemon's to raise, not the
  kernel's.

- **Removed: the kernel's second, unreachable copy of its own read surface
  (W3.40).** The kernel used to wire a sub-manager that nothing ever called:
  it was built during startup and then read by nobody, because the kernel's
  own accessor methods read the fields directly. It was a duplicate of that
  surface — forty-eight functions with their own tests — and it made the
  kernel's reach look twice as wide as it was: eleven of the architecture
  ratchet's allowlisted edges existed only for that package. Nothing
  observable changed; the kernel answers exactly the same surface it did
  before, and the ratchet went from 77 to 66 edges.

- **Removed: dead architecture (W0.5).** `kernel/runtime/compose` and `kernel/workflowexec`
  (unimported half-extractions), the unwired duplicate delegate tools in `kernel/delegation`,
  the second definitions of `ErrHalted`/`ErrNoVisionModel` (same text, different identity —
  now one value re-exported), `update.Service.DrainTimeout`, and the never-implemented
  channel/provider/memory/storage/tunnel plugin kinds in `.project/agezt-contract.jsonc` (the
  out-of-process plugin surface is tools-only). `codegen-in-sync` compared a gitignored file
  and could never fail; it now builds the generated package.
- **Removed: `internal/apperrors`.** All four of its functions were `fmt.Errorf("%s: %w", …)` with a
  nil guard, `Wrap` and `Wrapf` took a `context.Context` they discarded, and the `Code` type it
  exported along with eight error-code constants had zero references anywhere in the tree. At 43
  call sites against roughly 250 error returns it was neither a convention nor an abstraction —
  just a second way to spell the first one, and the half-adoption meant a reader had to know both.

  All 43 sites now use `fmt.Errorf` directly; error strings are byte-identical. The nil guard was
  dead weight too — every one of the 43 was already inside an `if err != nil`, including the three
  that returned it bare from a helper (checked individually rather than assumed, since a nil there
  would have turned a `nil` return into a `%!w(<nil>)` error).

  The prose convention the package documented — package-prefixed messages, `Err*` sentinels,
  always `%w` — was the part worth keeping, so it moved to `docs/ARCHITECTURE.md` § Error
  Convention, where it applies to all of the code instead of a sixth of it.
- **The epistemic guard's rule moves into the platform (W3.73).** The sixth
  slice of the runtime's dissolution, and the first one that moves a **rule**
  rather than a family. The guard lived in the daemon (325 lines across
  `kernel/runtime/epistemic.go` and `epistemic_helpers.go`): it read the
  journal's memory, weighed the failures it found against their age and
  decided whether a tool call needs a human before it runs. A rule that owns
  no store is the platform's, and the target architecture says where
  infrastructure lives — so the rule moved to
  `kernel/platform/policy/epistemic`, over three host ports: the journal's
  walk, the clock and the tool map. Every port is a way to ask and never a way
  to reach, and every port is optional: a host with no journal answers "nothing
  is known" and the guard treats the tool as novel, which is the safe
  direction. The daemon keeps the doors: `kernel/runtime/epistemic.go` is now
  60 lines of port wiring and a forwarder, and the approval bundle reads the
  platform's confidence row instead of keeping a copy of the table — two
  copies of a table are two tables. The daemon's behaviour did not change:
  the same thirteen verdict fields reach the policy hook and the same rows
  reach the `policy.decision` journal entry, and the three daemon-level tests
  that already covered it were not touched. The kernel's verb count did not
  move (242 → 242) and no contract row was added — the guard has no refusal to
  share, because a host with no journal is not an error but a host with no
  memory. `kernel/runtime` is 8,802 lines, down from 9,080, and
  `kernel/platform` is 3,013, up from 2,557. The roadmap had listed this
  candidate for `modules/knowledge`; it is the platform's, and the slice is
  what settles that.
- **The policy hook's guards move into the platform (W3.74).** The seventh
  slice of the runtime's dissolution, and the second one that moves a **rule**.
  The daemon's tool-call policy hook held three fail-closed guards — the
  epistemic escalation, the intent/regret gate and the prompt-injection guard
  — plus the session grant's arbitration, which answers the Edict Ask axis
  and nothing else. Those are rules, not plumbing: they own no store, they
  publish nothing, and every host asks the same ones. They now live in
  `kernel/platform/policy/guards`, over the evidence the host gathers: the
  order (the first guard that raises wins, so the operator is shown one
  reason — the guard's own), the grant's reach, and the prompt-injection
  mode, whose rows the daemon keeps as aliases so `cmd/agezt` and every test
  keep speaking the daemon's vocabulary. The daemon keeps the doors: it reads
  the context, it publishes `intent.confirmation_required`,
  `policy.auto_approved` and `prompt_injection.warned`, and it submits the
  approval. The verdict's shape, the events and the live HITL path did not
  change, and no caller outside the runtime did either — 0 production files in
  `kernel/app`. The daemon's line count barely moved (8,796, down from 8,802):
  moving a rule moves the conditions, not the lines — the host's wiring took
  their place, and the wiring was always there, inside the conditions. What
  moved is the ownership: the platform holds 167 lines of rule that every host
  asks, and the daemon holds none.
- **The policy hook's admission rules move into the platform (W3.75).** The
  eighth slice of the runtime's dissolution, and the third one that moves a
  **rule**. The policy hook was not finished after W3.74: the guards moved, but
  the hook still owned the capability resolution — which policy axis a call is
  judged on, from the tool's own declaration, the plugin manifest overlay and
  the name switch, in that order, ignoring a declaration that names an axis
  Edict does not govern — and the approval bundle's tables: the effect class,
  the predicted effects, the affected resources, the rollback notes and the
  confidence the operator is shown. Those are rules, not plumbing, so they moved
  to `kernel/platform/policy/admission`. The one thing the platform cannot have
  is the tool map — the host builds the tools — so the lookup is a port: a way
  to ask for a definition by name. The daemon keeps its overlay and its tool
  map, and asks. The agent-noise policy stayed in the daemon: it reads the
  run's context and the daemon's own state, and owns both. The bundle's shape
  and the capability resolution did not change, and no caller outside the
  runtime did either — 0 production files in `kernel/app`. `kernel/runtime` is
  8,687 lines, down from 8,796, and `kernel/platform` is 3,381, up from 3,180.

- **The durable run tickets move into the runs module (W3.76a).** The ninth slice
  of the runtime's dissolution, the first slice of the run engine programme and
  the first one that moves a family **with its store**. The durable run ticket
  was split in half: `kernel/resume` (328 non-blank production lines) held the
  rows — the `Ticket`, its kinds and statuses, the `Store` with its atomic
  write, its size cap and its quarantine — while `kernel/runtime/resume.go` (211
  lines) held the rules: which runs carry a ticket at all, which of those may
  be resumed, and whether a finished run's ticket survives. A rule that owns no
  store is the platform's (W3.73); a rule that owns a store is a module's, and
  the target architecture gives the runs module the resume tickets. The whole
  family now lives in `kernel/modules/runs/resume`: the rows, the three rules
  (`CarriesTicket`, `TerminalOutcome`, `JudgeResumability`) and the capture
  (`Setting.Reconstructible`, `Facts`, `Build`, which assembles the ticket and
  asks the rule for the verdict so the two cannot drift). The daemon keeps the
  doors — it reads the run's context, hands the facts over and publishes the
  events. The ticket format, the resumer's behaviour, the run context and the
  `runexec` kernel API did not change, and no contract row was added: the wake
  provenance uses the existing `agentapi.WakeContext`. `kernel/runtime` is 8,695
  lines, up from 8,687 — moving a rule moves the conditions, not the lines — and
  `kernel/modules` is 25,844, up from 25,266.

- **The steering moves into the runs module (W3.76b).** The tenth slice of the
  runtime's dissolution and the second slice of the run engine programme.
  W3.76a took the durable tickets; this one takes the steering — the other half
  of the target architecture's line for the runs module ("run registry, resume
  tickets, steering/interventions"). The family was split across three
  packages: `kernel/runtime/steer.go` (180 non-blank lines) held the surface
  (`runControl`), `kernel/runtime/steer_ops.go` (183 lines) held the
  operations, and `kernel/intervention` (69 lines) held the wire grammar. The
  operations touch the daemon in exactly four ways — the live run, the bus, the
  cancel and the clock — so the family is port-shaped: `kernel/modules/runs/steer`
  now owns the surface (`Control`) and the operations (`Service`, over four
  named ports), and `kernel/modules/runs/intervention` owns the grammar. The
  daemon keeps the doors: `kernel/runtime/steer.go` is 40 lines of verbs, each
  one line, delegating to the module's service. The verbs kept their names,
  their signatures and their meaning — the application layer's port and the
  operator UI are untouched — so the kernel's verb count stays 242 and the
  contract grows by no rows. `kernel/runtime` is 8,391 lines, down from 8,695,
  and `kernel/modules` is 26,346, up from 25,835.

- **The run context moves into the runs module (W3.76c).** The eleventh slice of
  the runtime's dissolution and the third slice of the run engine programme.
  W3.76a took the durable tickets, W3.76b the steering; this one takes the run
  context — the vocabulary a run carries. The family was split across six
  daemon files: `kernel/runtime/runctx.go` (66 non-blank lines: the `ctxKey`
  enum, the run's own rows, the `WakeContext` alias), `runctx_agent.go` (143:
  the profile binding), `runctx_basic.go` (160: the dispatch knobs),
  `runctx_security.go` (99: the grants), `runctx_wake.go` (94: the wake half)
  and `prompt.go` (88: the profile's system prompt). The measurement said it
  was the cheapest of the four run-engine families — 562 lines, 5 files, zero
  `*Kernel` coupling, zero stored state — and a family with no store, no rule
  and no handle is a vocabulary: it belongs to the module whose thing it
  describes. So the whole vocabulary moved to `kernel/modules/runs/runctx`
  (seven files, 692 lines): the keys, the setters, the getters and the run's
  own types, with one spelling. Three parts did not move, and why: the wake
  provenance and the tool allowlist are contract rows (`agentapi`, `toolapi`),
  and the module's setters are thin delegates over them; the prompt-injection
  mode is the platform's rule (W3.74), so the daemon keeps the name
  (`kernel/runtime/promptinjection.go`); the resume handshake (`WithResumeOwned`,
  `WithResumeSeed`) is the daemon's boot protocol and stays in
  `kernel/runtime/resume.go` with its own key type. The daemon keeps the doors
  — the Kernel accessors, plus two new ones (`k.WithAgentProfile`,
  `k.WithMaxCost`), so a host that holds a kernel handle
  (`kernel/modules/agents/selfrepair`) binds a run without reaching into
  another module — and there is no facade: the hosts name the module directly.
  The move creates no new import edge and it closes one. 39 new permanent tests
  in the module and 8 new in the daemon, on top of the 7 that moved with the
  code they test. 54 mutations, 54 caught in two independent passes with
  byte-identical logs (SHA-256 `58E51D9E1997145F81A30FA5AD167EA9B8A385058C649167ADF7651885E4CA78`); the calibration recorded seven
  compile errors and every one was the mutation's fault, and five mutations
  survived the first pass — each of them a gap in the tests rather than a dead
  rule, and each now has a test that asks the rule the question it could not
  answer before. `kernel/runtime` is 7,809 lines, down from 8,391, and
  `kernel/modules` is 27,038, up from 26,337.

- **The run registry moves into the runs module (W3.76d).** The twelfth slice of
  the runtime's dissolution and the fourth slice of the run engine programme.
  W3.76a took the durable tickets, W3.76b the steering, W3.76c the run
  context; this one takes the run registry — the first of the three nouns the
  target architecture names for the runs module ("run registry, resume tickets,
  steering/interventions"), and the last one left in the daemon. The family was
  split in half: the daemon held the state (the live-run map, the halt latch,
  the drain waitgroup, the suspend latch) behind six public verbs (`Halted`,
  `SetHalted`, `Runs`, `RunsMu`, `RunWG`, `Suspending`), while
  `kernel/runtime/lifecycle` (3 files, 267 non-blank lines) held the operations
  and reached that state through a seven-verb `KernelAPI` port. The manager
  needed the daemon to read and write four things and to perform two side
  effects it could not perform itself (`Suspend` — the daemon's restart
  protocol — and `PublishBus` — the daemon's bus). A family whose data is the
  module's own is the module's family, so the whole thing moved to
  `kernel/modules/runs`: the store (`kernel/modules/runs/registry/registry.go`,
  118 lines, with a lock discipline that is the store's own — `Lock`/`Unlock`
  are public because the daemon's compound cleanups must hold it across the
  fan-out, tree, steer and spawn locks, and that order starts at it) and the
  operations (`kernel/modules/runs/lifecycle/`, 3 files, 205 lines, over a
  two-verb `Host` port). The daemon keeps the store handle; its verb count
  falls 244 → 238, `kernel/runtime` is 8,686 lines recursive (down from 8,968),
  `kernel/modules/runs` is 2,086 (up from 1,763), and the contract and the
  application layer grow by nothing. 8 new module tests, the 9 that moved with
  the code they test, and 5 new daemon tests. 30 mutations, 30 caught, in two
  byte-identical passes (SHA-256
  `6BD9ACF83BBFB504F9AC3367DC7EE7281C8C9E421DCA02EBDE1F48FDE489BCCF`); the
  calibration recorded one mutation that changed nothing (a slice's capacity is
  not its length), three compile errors that were each the mutation's fault, and
  one survivor that was a test gap in the new code — `SetHalted` had no test at
  all, so the gap was closed.

- **The prompt assembly moves into the runs module (W3.76e).** The thirteenth
  slice of the runtime's dissolution and the fifth slice of the run engine
  programme. W3.76a took the durable tickets, W3.76b the steering, W3.76c the
  run context, W3.76d the run registry; this one takes the prompt — the layer
  that decides what a run knows before it starts: the live identity, the
  operator profile, the taste exemplars, the recalled memory, the resolved
  world entities, the activated skills and the host-environment preamble. The
  family was split across six daemon files (714 non-blank production lines:
  `prompt_run.go` 189, `prompt_context.go` 109, `prompt_environment.go` 178,
  `prompt_env.go` 15, `context_selection.go` 78, `subagent_inject.go` 145).
  The measurement said the family has ZERO public verbs — every function was
  unexported — and eight dependencies: four contract rows the daemon already
  holds (memory, taste, world, skills), a config snapshot, and three things
  the module cannot do for itself (the live identity, the bus, the clock). So
  it moved to `kernel/modules/runs/prompt` (six files, 756 lines) and the
  daemon keeps the two doors (`BuildRunPrompt`, `InjectHostEnvironment`) and
  the three-verb host port: its verb count stays 238, the contract grows by no
  rows and the application layer by no files. `kernel/runtime` is 8,161 lines
  recursive (down from 8,686) and 7,269 at the upper level (down from 7,794);
  `kernel/modules/runs` is 2,842 (up from 2,086). 23 module tests (8 moved
  with the code they test, 15 new) and 4 new daemon tests. 40 mutations, 40
  caught, in two byte-identical passes (SHA-256 `E0CA08EB71289D707D0E5612C8C6ADDD41A0E576A27E2A8D412AFCF1F8341395`); the calibration
  recorded two gaps in the new tests — a manifest that says "something was
  chosen" without saying what, and a system-agent test that ran with empty
  stores — and one mutation that left a loop variable unused, which is a
  compile error rather than a kill.

- **The delegation engine moves into the runs module (W3.76f).** The fourteenth
  slice of the runtime's dissolution and the sixth slice of the run engine
  programme. W3.76a took the durable tickets, W3.76b the steering, W3.76c the
  run context, W3.76d the run registry, W3.76e the prompt; this one takes the
  delegation engine — the layer that decides who may delegate what, under which
  bounds, with which identity. The family was split across two trees: six
  daemon files (794 non-blank production lines: `subagent.go` 15,
  `subagent_prep.go` 303, `subagent_exec.go` 102, `subagent_run.go` 131,
  `subagent_spend.go` 54, `subagent_tool.go` 189) and the vocabulary package
  at the kernel's root (`kernel/delegation`, 100 lines). The measurement said
  the family touches the daemon in FOURTEEN ways — the roster, the live model,
  the live identity, the halt latch, the correlation mint, the bus, the
  journal, the steering registry, the skill forge, the run registry, the
  fan-out tally, the tree tally, the spawn handles, the child's loop
  configuration and the child loop — so the slice began with a port, not with
  a copy. The seam is policy versus mechanism: the module owns the policy and
  the state it needs (the fan-out tally, the tree-total tally, the async spawn
  handles), the daemon keeps the mechanism (the child's loop configuration and
  the child's loop). The port is `delegation.Host` — fourteen doors — and the
  daemon's implementation is `kernel/runtime/subagent_doors.go`. The config
  crosses as a LIVE provider, because the delegation caps are operator
  settings and a snapshot would freeze them. The retry vocabulary moved into
  its own package (`kernel/modules/runs/retry`) because both the root-run
  retry and the delegation's child retry need it, and the daemon owns the
  identity of its halt error, so `errors.Is(err, runtime.ErrHalted)` still
  holds. `kernel/runtime` is 6,573 lines at the upper level (down from 7,269)
  and 7,465 recursive (down from 8,161); `kernel/modules/runs` is 4,082 (up
  from 2,842). The daemon's verb count stays 238, the contract grows by no
  rows and the application layer by no files. 47 module tests (10 moved with
  the code they test, 37 new), 9 retry tests and 7 new daemon tests. 55
  mutations, 55 caught, in two byte-identical passes (SHA-256
  `42B6AC05F384D62615B52064DA280A7EBDFB8F724E9F9011B48B70538990D51D`);
  the calibration recorded four gaps in the new tests — the tree root, the
  spawn's subject, the child's parent correlation and the flat-backoff clamp —
  and one harness finding: a `-run` pattern that matches no test exits zero,
  which read as a survivor.
- **The loop configuration moves into the runs module (W3.76g).** The fifteenth
  slice of the runtime's dissolution and the seventh slice of the run engine
  programme. W3.76a took the durable tickets, W3.76b the steering, W3.76c the
  run context, W3.76d the run registry, W3.76e the prompt, W3.76f the
  delegation engine; this one takes the **loop configuration** — the shape
  every governed run's loop must have, whether it is a root run or a delegated
  child. The family was split across three daemon files
  (`kernel/runtime/loopconfig.go` 100, `toolpolicy.go` 95, `toolsearch.go` 151
  non-blank lines) plus the elision half of `runexec_helpers.go` (44) — the
  elided-output summarizer, which shared a file with the retry wrappers it had
  nothing to do with. The measurement said the family was port-shaped: it
  touches the daemon in seven ways (the effective configuration, the live tool
  surface, the tool-phase service, the bus, the policy hook, the noise-policy
  hook, the artifact port, the model catalog) and it owns no stored state of
  its own. So the slice began with a port, not with a copy. The seam is **rule
  versus state**: the module owns the rule — which knobs the loop gets, which
  tools it is offered, which selector chooses them, how its context is
  budgeted, when its outputs are offloaded and summarized — and the daemon
  keeps the state the rule is built from. The port is `loopcfg.Deps`, seven
  collaborators, and two decisions are worth naming: the configuration crosses
  as a **projection, not a snapshot** (the daemon's effective configuration is
  per-run — the daemon-wide config, the operator's live edits and this agent's
  own overrides — so the daemon reads it for every run and projects the knobs
  the loop needs), and the catalog crosses as an **accessor**
  (`func() *catalogapi.Catalog`), because the daemon swaps it on reload (M477)
  and a captured pointer would freeze the context window. The daemon keeps one
  door (`kernel/runtime/loopcfg_doors.go`: the projection, the wiring and
  `BuildLoopConfig`); its three files and the elision half of
  `runexec_helpers.go` are gone, and the retry half of that file stayed — the
  retry vocabulary is the daemon's, and the delegation engine's own lives in
  `kernel/modules/runs/retry` since W3.76f. The **application layer** moved one
  call site: `kernel/app/runs/run_dryrun.go` now asks `loopcfg.AgentTools`,
  because the dry-run plan and the run must shape the tool set with the same
  rule or the plan could list a tool the run would not offer. The measurement
  that moved: `kernel/runtime` 56 files / 6,573 lines → 54 / 6,281 (recursive
  62 / 7,465 → 60 / 7,173), `kernel/modules/runs` 37 / 4,082 → 43 / 4,601, the
  daemon's public verbs 238 → 238, the contract's new rows 0, the application
  layer +3 lines (one call site and its comment). The measurement that did NOT
  move: the **family's** own line count went up (390 → 597) — *moving a rule
  moves the CONDITIONS, not the lines*; the module's lines are the moved lines
  plus the port, the projection and the documentation of both. The family was
  under-tested: five test functions between three files, and nothing at all
  for the assembler. The module now carries 38 test functions (5 moved with the
  code, 33 new) and the daemon 12 more (393 → 400: 8 door tests, 4 ratchet
  tests). 56 mutations, 56 caught, in two byte-identical passes; the
  calibration recorded five findings, and every one was either a gap in the
  tests (the noise policy's pruning, the deferred selector, the discovery
  bound, the auto-budget flag) or a fault in the mutation (a deny-list early
  return that changed nothing — an equivalent mutation; and eight compile
  errors, each the mutation's fault, because a removed binding or import became
  unused — the two rules that could not survive that, the cost function and
  the rescue marker, are now package-level values in the module).

- **The control plane's `Cmd*` constants.** The five hand-written
  `kernel/controlplane/protocol_commands*.go` files (1,515 lines) and the 325
  `Cmd*` string constants they declared are gone. Every reference — 1,162 of
  them across 597 files — now names the operation through the catalogue in
  `kernel/contract/opapi`. The values are unchanged, so nothing on the wire
  moved; the `whoami` command stays native by design, and is now the one
  catalogue name without a typed operation behind it. The pre-existing
  registry ratchet was repointed at the catalogue rather than deleted, so the
  dispatch surface is still pinned to the declared vocabulary.

- **The CLI's command vocabulary has one home.** `agt`'s **46** command domains
  and **311** sub-commands were written out **four or five times** each — the
  dispatcher's `switch args[0]`, the usage line, the unknown-sub-command
  message, the "subcommand required" guard and the help table — and the copies
  had already drifted (nine stale lists; `agt agent`'s own usage line was
  missing `authority`). The names now live in **one table per domain**,
  `cmd/agt/commands_dict.go`, and everything else derives from it: the
  dispatchers look the table up instead of switching, and **35** messages
  (usage lines, unknown-sub-command messages, guards, the help table) print the
  derived list rather than a copy of it. The table also names the catalogue
  operation each command drives — **247** commands, by the catalogue's
  constants, so a name the catalogue does not carry does not compile. The
  command names, the domains, the exit codes and the wire protocol did not
  change; the derived lists are simply correct now (`agt agent` names
  `authority`, `rollback` names `preview` next to `dry-run`). Two domains were
  written by hand rather than forced: `provider creds` opened its credential
  store before dispatching, and `seats list` fell through to the listing below
  the switch — both now point at the table like every other domain. A new
  ratchet, `cmd/agt/commands_dict_ratchet_test.go`, proves that no message
  spells a command list out any more, that a command's operations match the
  handler that runs it, and that no dispatcher keeps a list of its own; it was
  proved to fire by two reverted mutations (an operation swapped in the table,
  and a usage line written out by hand again).

- **The CLI's top-level vocabulary has one home.** The 71 top-level commands were
  written out twice — `cmd_register.go` declared them (name, aliases, runner) and
  `help_data.go` declared the same names again with their summaries and usage
  blocks — and the root dispatcher switched on `args[0]` a third time to answer
  "version" and "help" before the registry ever saw them. The names now live in
  **one table**, `cmd/agt/commands_top.go`: the registry is derived from it and
  the help overview is derived from it, so the two copies cannot drift. The root
  dispatch keeps no list of its own any more; `agt version` is a real command
  (it used to be a no-op stub the root dispatcher answered instead), and the
  router's three dead fields — `Description`, `HelpLong`, `HelpHandler`, none of
  which was ever read — are gone. The command names, the aliases, the exit codes
  and the help output did not change. A new ratchet,
  `cmd/agt/commands_top_ratchet_test.go`, proves that no file registers a command
  outside the table, that no file switches on `args[0]`, that no name is answered
  by two commands, that every command has a runner, a summary and a usage block,
  and that the registry and the help overview are the table; it was proved to fire
  by two reverted mutations (a second registration outside the table, and an alias
  that shadowed another command).

- **The console's route table has one home.** The Web UI bound **198** routes
  by hand across two tables (`kernel/webui/webui_read_routes.go`,
  `webui_write_routes.go`), and the application layer repeated a third of the
  same paths on **118** operation specs as an `opapi.Spec.HTTP` "hint" that no
  production code ever read. The console's binding now lives in **one place**,
  `kernel/contract/opapi/http.go` — next to the operation names it binds, which
  is the only layer that sees every operation (70 of the 198 routed operations
  have no spec literal at all, so no generator reading the specs could have
  covered them). The catalogue holds **203** routes (36 reads, 41 reads with
  arguments, 64 writes, 57 JSON writes, 5 streamed), each naming the operation
  by its constant, the method, the path and the argument allowlist; the console
  derives its routes from it in one loop and binds one proxy per kind. The two
  route tables (509 lines), the `writeRoute` type, the `opapi.HTTP` type and
  the `Spec.HTTP` field are gone, along with the 118 path copies and the 86
  test clauses that compared them — the tests that carried a real promise
  ("this operation has no public route") were repointed at the catalogue. Eight
  new tests guard the line: the catalogue's invariants, the console's (no file
  in the console may declare a path of its own), and the strongest one — every
  operation the console binds is one **the daemon registers**, because the
  console routes by name and an unregistered name answers 502. Proved to fire
  by two reverted mutations (a route registered outside the catalogue, and a
  catalogue entry bound to a hand-written operation name). The console answers
  at the same paths, with the same methods, allowlists and timeouts; the
  operation names and the wire protocol did not change.

### Fixed

- **You can answer what a tenant's agent asks.** In the guarded profile such a question waited where
  nobody could see or answer it, and was refused after 30 minutes. Now it is among yours in the
  console, `agt approvals` and `agt status`, with the tenant's name, and "always" changes that
  tenant's rules only. Questions of tenants do not go to your chats.
- **The installers give the console and the REST API their own ports.** Both used
  8787, so the console took it and REST stayed off while the installer's health
  check passed on a console page. New installs use 8787 for the console and 8800
  for REST. An existing install keeps its REST address and gets the console on
  8788; `expose` now targets the console. The default version is v1.1.0, not v1.0.0.
