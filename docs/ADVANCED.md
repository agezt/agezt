# Advanced features

These work and are tested, but one person running one assistant does not need them.
None of them does anything until you use it. `agt help --all` lists the commands.

## Objectives (`agt okr`)

Objectives own key results. Key results link workboard tasks and turn their proven
completion into a percentage, so fleet activity reads as progress toward a goal.

## Seats (`agt seats`)

Presets for how a workboard task runs (isolation, model tier, tool tier), on top of
who runs it.

## Tenants (`agt tenant`)

`AGEZT_MULTITENANT=on` keeps several isolated homes in one daemon. Create and list
them with `agt tenant create/list/token/rm`. A run goes to one with
`agt run --tenant <id>` or the `X-Agezt-Tenant` header, authenticates with that
tenant's own token, and is written to that tenant's own journal. The tenant's agents work in
`tenants/<id>/workspace` and see only that home; they have no `schedule`, `standing`, `notify`,
`send_media`, `board` or `config`, which act for the owner. They also start no programs (`shell`,
`code_exec`, `coding`, `acp_agent`, `mcp`, `tool_forge`): those run as the daemon's user and reach
the owner's files. `AGEZT_TENANT_PROGRAMS=on` allows them for all tenants after a restart; see T8 in
[THREAT-MODEL.md](THREAT-MODEL.md). When a tenant's
agent has to ask, the question waits among yours, in the console and in `agt approvals`, and
says whose it is. "Always" then holds for that tenant only. Tenants cannot answer, and their
questions do not go to your chats.

## Peers (`agt peers`)

`AGEZT_PEERS` names other AGEZT daemons. The agent then gets the `remote_run` tool
and can hand a task to a peer over its REST API.

## Tunnels

`AGEZT_TUNNEL=cloudflare` opens a `https://*.trycloudflare.com` Quick Tunnel to the
console. `ngrok`, `tailscale`, `tailscale-funnel` and `AGEZT_TUNNEL_CMD=<command>`
also work (put a path with blanks in quotes). The daemon adds the public host to its
allowlist and closes the tunnel on exit. `agt status` and the settings under Tunnel /
External Access show the address, or why there is none. Set a console password first. To reach your assistant
from a phone you do not need a tunnel: use Telegram.
