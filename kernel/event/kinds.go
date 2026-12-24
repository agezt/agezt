// SPDX-License-Identifier: MIT

package event

import "github.com/agezt/agezt/kernel/contract/eventapi"

// Kind is the canonical event-kind discriminator (e.g. "agent.spawned").
// Kinds are pinned by the wire contract (.project/agezt-contract.jsonc) and
// grow append-only as new layers land (DECISIONS B0b). Never renumber or
// rename an existing kind; only add new ones.
//
// The TYPE is the contract's (kernel/contract/eventapi) so the contract's
// own rows — the publish port, the journal's read projection — can name it
// without reaching into this package. The VOCABULARY below stays here: it
// is the registry this package owns, and the guard test over it
// (registry_guard_test.go) reads this file.
type Kind = eventapi.Kind

// Base set — Milestone 0.5 ("core-core"). The remainder of the kinds enum
// is added as their layers come online (Pulse, Memory/Forge, Channels,
// Operability, …). See INDEX.md §2 for the full destination list.
const (
	// Agent lifecycle (P0-LIFE-04). agent.spawned/suspended/resumed/died/crashed
	// were declared here for years and never emitted (W1.6); deleted. Run
	// lifecycle is task.* and subagent.spawned.
	KindAgentRetry Kind = "agent.retry"

	// Task / orchestration (tool-loop core; DAG layer adds plan/node kinds
	// later per DECISIONS B0d).
	KindTaskReceived  Kind = "task.received"
	KindTaskCompleted Kind = "task.completed"
	// KindTaskAbandoned marks a run that was received but never completed
	// in a prior daemon session (a crash mid-run, or a run that errored and
	// emitted no completion). Published once at boot during orphan
	// reconciliation, so `agt runs` shows it as "abandoned" instead of
	// "running" forever (M28).
	KindTaskAbandoned Kind = "task.abandoned"
	// KindTaskFailed is the terminal event for a run that started
	// (task.received) but errored out instead of completing — a provider
	// error, an exhausted iteration budget, or a cancelled/timed-out
	// context. Emitted live by the agent loop on any error return after
	// task.received (best-effort), so `agt runs` can tell a real failure
	// apart from a true orphan (M28) and `agt runs stats` (M29) can split
	// the success rate. The payload carries {error, reason} where reason ∈
	// {error, max_iters, canceled, timeout}. The boot-time abandon
	// reconciliation treats task.failed as terminal (a failed run is not
	// abandoned) (M30).
	KindTaskFailed Kind = "task.failed"

	// Multi-agent orchestration (P6-MULTI-01). A lead agent delegates a
	// bounded task to a sub-agent via the `delegate` tool; the spawn is
	// journaled under the PARENT correlation (carrying the child correlation)
	// so `agt why <parent>` shows the delegation, and the child correlation is
	// the drill-down into the sub-agent's own run.
	KindSubAgentSpawned Kind = "subagent.spawned"

	// An ASYNCHRONOUSLY delegated sub-agent finished (M881). Published under
	// the PARENT correlation (carrying the child correlation and outcome) the
	// moment the child's run returns — the push-based completion signal that
	// pairs with delegate(async=true) + delegate_await. Synchronous
	// delegations don't emit this: their completion is the tool result itself.
	KindSubAgentCompleted Kind = "subagent.completed"

	// Tool calls (the in-process Tool interface, DECISIONS B0a).
	KindToolInvoked Kind = "tool.invoked"
	KindToolResult  Kind = "tool.result"

	// LLM/provider traffic (canonical, dialect-free; SPEC-15).
	KindLLMRequest   Kind = "llm.request"
	KindLLMResponse  Kind = "llm.response"
	KindLLMToken     Kind = "llm.token"
	KindLLMReasoning Kind = "llm.reasoning" // ephemeral: a reasoning-model chain-of-thought delta (M317)
	// ephemeral: the connection was lost partway through an answer and it is
	// being asked for again; drop the llm.token / llm.reasoning text shown since
	// the last llm.request.
	KindLLMRestarted Kind = "llm.restarted"

	// Control plane (P0-CTRL-*).
	KindHalt   Kind = "halt"
	KindResume Kind = "resume"

	// KindAnomalyDetected records the anomaly auto-halt circuit breaker tripping
	// (SPEC-06 §5): a runaway signal (e.g. tool-call rate exceeding the ceiling
	// within a window) that auto-engages a halt. Journaled so `agt why`/`agt
	// journal` explain WHY the daemon halted itself.
	KindAnomalyDetected Kind = "system.anomaly"

	// KindInfo is a generic informational event for daemon lifecycle notices
	// that don't warrant their own kind (first use: the self-update checker's
	// update.available / update.applied notices, M860).
	KindInfo Kind = "info"

	// Policy / Edict (P1-EDICT-*).
	KindPolicyDecision Kind = "policy.decision"
	// KindPolicyChanged records a runtime mutation of the policy engine's
	// hard-deny rules (operator added/removed a deny rule over the control
	// plane). The deny floor is security-critical, so every change is an
	// auditable event in the same journal as the decisions it governs.
	KindPolicyChanged Kind = "policy.changed"
	// KindPolicyAutoApproved: a session-scoped operator grant satisfied an
	// approval-class capability without prompting.
	KindPolicyAutoApproved Kind = "policy.auto_approved"
	// KindPromptInjectionWarned: the prompt-injection guard saw an effectful
	// action downstream of directive-like untrusted content and did NOT block it
	// (warn mode, or the operator trusted the run).
	KindPromptInjectionWarned Kind = "prompt_injection.warned"

	// Governor (P1-CONDUIT-*).
	KindRoutingDecision  Kind = "routing.decision"
	KindBudgetConsumed   Kind = "budget.consumed"
	KindProviderFallback Kind = "provider.fallback"
	// One provider being retried IN PLACE with backoff on a transient error
	// (rate limit / 5xx / network blip) before the chain falls back (M882).
	KindProviderRetry Kind = "provider.retry"
	// A provider's circuit breaker tripping open (skipped for a cooldown after
	// repeated failures) or recovering closed (M997).
	KindProviderBreakerOpen   Kind = "provider.breaker_open"
	KindProviderBreakerClosed Kind = "provider.breaker_closed"
	KindBudgetExceeded        Kind = "budget.exceeded"
	// The day's spend passed 80 % of a daily ceiling, once per day and scope.
	KindBudgetNearLimit Kind = "budget.near_limit"
	KindRateLimited     Kind = "rate.limited"
	// KindBudgetCapInert records that a per-run cost cap (--max-cost / M166) was
	// set on a run whose effective model has no known pricing, so the cap can never
	// trip (spend computes as $0). An advisory at run submission (M169) — the
	// run-time counterpart to the dry-run "will not bind" warning. Payload:
	// {model, cap_microcents}.
	KindBudgetCapInert Kind = "budget.cap_inert"
	// KindBudgetUnpriced records that a model had no known price (catalog +
	// fallback table miss). In strict-pricing mode (M193) the request was refused;
	// otherwise it was billed at the unpriced fallback rate so it still consumes
	// ledger headroom — charging $0 there silently bypassed every spend ceiling
	// (BIZ-001). Emitted in BOTH modes, so an operator can see which models are
	// missing prices before turning strict mode on. Payload: {model} in strict
	// mode; {model, charged_microcents, in_rate, out_rate, reason} when billed.
	KindBudgetUnpriced Kind = "budget.unpriced"
	// KindBudgetCeilingSet records that an operator adjusted the global daily
	// spend ceiling at runtime (M607) via the control plane / Web UI cockpit —
	// the audit trail for the "ayarla" knob. Payload: {ceiling_mc,
	// prev_ceiling_mc, spent_today_mc}. Distinct from budget.exceeded (the cap
	// tripping) — this is the cap itself being moved.
	KindBudgetCeilingSet Kind = "budget.ceiling_set"
	// Live run steering (M608) — the operator "flies" a running agent from the
	// cockpit. KindRunPaused/Resumed/Stepped record the control actions (emitted
	// by the kernel the instant the operator acts); KindRunSteered records the
	// loop actually folding an injected directive into the next prompt (emitted
	// by the agent loop at the iteration boundary where it takes effect).
	// Payloads carry {correlation_id} and, for steered, {directive, iter}.
	KindRunPaused  Kind = "run.paused"
	KindRunResumed Kind = "run.resumed"
	KindRunStepped Kind = "run.stepped"
	KindRunSteered Kind = "run.steered"
	// KindRunIntervention records the protocol-level intervention transaction:
	// primitive, scope, lease, idempotency key, and resulting run-control state.
	KindRunIntervention Kind = "run.intervention"
	// Council of Elders (M837) — a panel of differently-modelled advisors debates a
	// question and converges to a consensus. These events are the audit trail an
	// operator (and `agt why`) reads to see who said what and how the council
	// decided, AND the live feed the Web UI follows to watch a deliberation unfold
	// (M987). KindCouncilConvened opens it {question, seats:[{seat,model}], rounds};
	// KindCouncilBrief carries the dated web research brief grounding the panel
	// {as_of, count, results:[{title,url,snippet}], text}; KindCouncilStarted marks
	// a member beginning its turn {seat, model, round}; KindCouncilOpinion records
	// one member's position {seat, model, round, text, chars, error};
	// KindCouncilConsensus records the verdict {consensus, dissent}.
	KindCouncilConvened  Kind = "council.convened"
	KindCouncilBrief     Kind = "council.brief"
	KindCouncilStarted   Kind = "council.member.started"
	KindCouncilOpinion   Kind = "council.opinion"
	KindCouncilConsensus Kind = "council.consensus"
	// Conductor (M997) — the asymmetric, verify-driven orchestrator: a Thinker
	// plans, a Worker (usually a different model) solves, and a Verifier checks
	// (running the worker's code when it can), looping until accepted. These
	// events are the audit trail (`agt why`) and the live feed the Web UI follows
	// to watch a run unfold. KindConductorStarted opens it {task, thinker, worker,
	// verifier, rounds, plan}; KindConductorStep records one role action {role,
	// model, round, text|verdict/reason, exec, error}; KindConductorDone records
	// the outcome {passed, rounds, answer}.
	KindConductorStarted Kind = "conductor.started"
	KindConductorStep    Kind = "conductor.step"
	KindConductorDone    Kind = "conductor.done"
	// KindTaskContinued records that a run exhausted its tool-round budget
	// (MaxIter) without a final answer and was AUTOMATICALLY continued (M833) —
	// the loop injected a "keep going" turn and granted another batch of rounds
	// instead of failing with max_iters. Payload: {attempt, of, iters_so_far}.
	// The audit trail for "why did this run keep going past the cap"; bounded by
	// MaxAutoContinue, so a run can't continue forever silently.
	KindTaskContinued Kind = "task.continued"
	// KindPolicyCompacted records that the durable policy overlay was compacted to
	// a snapshot (M176). Its payload {through_seq, content_hash} binds the on-disk
	// snapshot to the tamper-evident journal: at boot the snapshot is trusted only
	// if its content hash equals the latest journaled value, so a snapshot file
	// edited to loosen policy (e.g. shell→L4) is rejected and the journal — the
	// immutable source of truth — is folded instead.
	KindPolicyCompacted Kind = "policy.compacted"
	// KindNetguardBlocked records an outbound connection the egress guard
	// refused at dial time (M109) — a tool (http/browser) tried to reach an
	// internal/metadata address. An audit signal for SSRF / prompt-injection /
	// exfiltration attempts.
	KindNetguardBlocked Kind = "netguard.blocked"
	// KindCapabilityRejected records a pre-flight rejection of a request
	// because the target model lacks a required capability (M25 strict
	// mode: a tools-bearing request to a non-tool model).
	KindCapabilityRejected Kind = "capability.rejected"
	// KindCapabilityRerouted records a pre-flight model REMAP: a
	// tools-bearing request to a tool-incapable model was down-routed to a
	// tool-capable alternative instead of being rejected (M37 down-routing).
	// Payload: {from_model, to_model, capability, tools_requested}.
	KindCapabilityRerouted Kind = "capability.rerouted"
	// KindCapabilityDegraded records that a requested capability was SILENTLY
	// downgraded rather than rejected or rerouted: the request proceeds, but on
	// a model that can't honour the feature natively (M381: a JSON-mode request
	// to a provider family with no native structured-output switch, which falls
	// back to prompt-instructed JSON). Makes the otherwise-invisible degradation
	// auditable. Payload: {model, capability, reason}.
	KindCapabilityDegraded Kind = "capability.degraded"
	// KindMeshLoopRefused records that a cross-node delegation (M8 mesh) was
	// refused because its hop count exceeded the limit — a federation loop was
	// stopped. Payload: {hop, max_hops}. (M210)
	KindMeshLoopRefused Kind = "mesh.loop_refused"
	// KindContextCompacted records that the agent loop trimmed its own context to
	// stay under a budget before a provider call (SPEC-10 §3): the oldest tool
	// OUTPUTS were elided to stubs while system + recent turns were protected.
	// Makes the otherwise-invisible drop auditable. Payload: {elided, reclaimed_chars,
	// context_chars_before, context_chars_after, budget}. (M393)
	KindContextCompacted Kind = "context.compacted"
	// KindContextSelection records the run-time context selector's manifest:
	// which memory/world/skill candidates were injected, which plausible
	// candidates were rejected, and why. Failure analysis reuses this kind with
	// phase="failure_analysis" so omission suspects are tied to the exact
	// rejected set that existed before the failed run.
	KindContextSelection Kind = "context.selection"
	// KindIntentInterpreted records the interpreter's formal reading of the user
	// utterance before any executor/tool action consumes it. Payload excludes raw
	// utterance text and uses a hash plus compact intent metadata.
	KindIntentInterpreted Kind = "intent.interpreted"
	// KindIntentConfirmationRequired records that ambiguity plus regret risk
	// forced targeted human confirmation before a proposed action could execute.
	KindIntentConfirmationRequired Kind = "intent.confirmation_required"

	// Warden (P1-WARD-*).
	KindWardenExecuted          Kind = "warden.executed"
	KindWardenProfileDowngraded Kind = "warden.profile_downgraded"
	KindWardenLimitExceeded     Kind = "warden.limit_exceeded"

	// Approval / HITL (SPEC-06 §3.4).
	KindApprovalRequested Kind = "approval.requested"
	KindApprovalGranted   Kind = "approval.granted"
	KindApprovalDenied    Kind = "approval.denied"
	KindApprovalTimeout   Kind = "approval.timeout"

	// Config Center (config.access, rating-based access control): every
	// agent read of a config value, with the decision — never the value.
	KindConfigAccess Kind = "config.access"

	// Operations: every state-changing control-plane op, journaled by the
	// dispatcher — op name, caller, arguments with secrets redacted — and
	// then its outcome. Read-only ops are not journaled.
	KindOpInvoked   Kind = "op.invoked"
	KindOpCompleted Kind = "op.completed"
	KindOpFailed    Kind = "op.failed"

	// Scheduler / DAG (SPEC-02 §4; TASKS P1-SCHED-*).
	KindPlanStarted   Kind = "plan.started"
	KindPlanCompleted Kind = "plan.completed"
	KindPlanFailed    Kind = "plan.failed"
	KindNodeStarted   Kind = "node.started"
	KindNodeCompleted Kind = "node.completed"
	KindNodeFailed    Kind = "node.failed"

	// Catalog / provider ecosystem (SPEC-15 §1; TASKS P1-CONDUIT-04).
	KindCatalogSynced             Kind = "catalog.synced"
	KindCatalogSyncFailed         Kind = "catalog.sync_failed"
	KindCatalogDiscoveryCompleted Kind = "catalog.discovery_completed"
	KindCatalogDiscoveryFailed    Kind = "catalog.discovery_failed"

	// Pulse — the proactive heart (SPEC-03). Every stage emits its own
	// event so `agt why` reconstructs tick→delta→score→initiative→brief.
	KindPulseTick       Kind = "pulse.tick"
	KindObserverDelta   Kind = "observer.delta"
	KindSalienceScored  Kind = "salience.scored"
	KindInitiativeTaken Kind = "initiative.taken"
	// KindInitiativeAct (M999) is the ACTIONABLE initiative signal: emitted on its
	// own subject (pulse.initiative.act / .ask) when Pulse judges an observation
	// actionable and autonomy is enabled, so a standing order can bind and fire a
	// governed run. Distinct from initiative.taken (the per-delta summary) so the
	// chain audit and event counts stay clean.
	KindInitiativeAct Kind = "initiative.act"
	KindBriefingSent  Kind = "briefing.sent"
	KindPulsePaused   Kind = "pulse.paused"
	KindPulseResumed  Kind = "pulse.resumed"
	// KindJournalRecovered is the first event of a chain resumed after Open
	// quarantined a corrupt suffix: break seq, reason, quarantined files.
	KindJournalRecovered Kind = "journal.recovered"
	// KindPulseDropped is the synthetic, never-journaled notice the pulse
	// stream sends a subscriber that fell behind and lost events.
	KindPulseDropped Kind = "agezt.pulse.dropped"
	// KindSelfRepairPanic records a RECOVERED panic in the auto-repair
	// coordinator, which subscribes to the pulse observer and dispatches a
	// governed repair run on a bare `go`. That run drives providers, tools,
	// plugin subprocesses and a mailbox post, so before the firewall (WF-001) a
	// panic anywhere in the fleet's own healer took the whole daemon down.
	// Journaled so a contained crash stays diagnosable, mirroring
	// KindStandingError and KindWorkflowPanic.
	KindSelfRepairPanic Kind = "selfrepair.panic"

	// Channels (SPEC-04 §1). Inbound/outbound messages normalized to
	// UnifiedMessage; the Unified Inbox folds these by correlation.
	KindChannelInbound  Kind = "channel.inbound"
	KindChannelOutbound Kind = "channel.outbound"
	// KindChannelAnswered records that a chat got an answer after the message it
	// belongs to was done with: scheduled work, or a run that a restart
	// interrupted. channel.outbound records the sending; this one names the
	// person it was for, so that their next message is read with it in mind.
	KindChannelAnswered Kind = "channel.answered"
	// KindChannelError records a recovered panic in inbound-message handling, so a
	// malformed message that trips a handler bug stays diagnosable (`agt journal`)
	// rather than vanishing into a silent recover.
	KindChannelError Kind = "channel.error"

	// Memory-lite (SPEC-05 §2; ROADMAP §2.3). The store is content-
	// addressed and journaled so `agt why` can explain every belief.
	KindMemoryWritten    Kind = "memory.written"    // a record created/reinforced/revived
	KindMemoryRetrieved  Kind = "memory.retrieved"  // records surfaced into a run's context
	KindMemoryForgotten  Kind = "memory.forgotten"  // a record tombstoned (soft delete)
	KindMemoryPruned     Kind = "memory.pruned"     // soft-deleted records hard-removed (M857)
	KindMemorySuperseded Kind = "memory.superseded" // a record replaced by a newer version
	// KindMemoryConsolidated (M804): one brain-distillation pass merged
	// clusters of related records into consolidated summaries.
	KindMemoryConsolidated Kind = "memory.consolidated"
	// KindMemoryProfiled (M1000): one operator-profile distillation pass
	// synthesized the operator's profile facets from accumulated memory.
	KindMemoryProfiled Kind = "memory.profiled"
	// KindMemoryPromoted (M915): a private (scoped) record was shared — its
	// scope tag cleared so it joins the brain every agent recalls.
	KindMemoryPromoted Kind = "memory.promoted"
	// KindMemorySuspended marks a retained record as barred from active recall
	// because it expired or failed an epistemic hygiene check.
	KindMemorySuspended Kind = "memory.suspended"
	// KindMemoryCleaned records a retention-hygiene pass that hard-deleted
	// low-value records that never belonged in long-term memory.
	KindMemoryCleaned Kind = "memory.cleaned"

	// World model (SPEC-05 §3). The entity/relation graph is content-
	// addressed and journaled so `agt why` can explain why "the portfolio"
	// resolves to those repos, and so the graph is diffable/revertible.
	KindWorldEntityUpserted   Kind = "worldmodel.entity.upserted"   // a node created/reinforced
	KindWorldRelationUpserted Kind = "worldmodel.relation.upserted" // an edge created/reinforced
	KindWorldRetrieved        Kind = "worldmodel.retrieved"         // entities resolved into a run's context
	KindWorldForgotten        Kind = "worldmodel.forgotten"         // a node/edge tombstoned (soft delete)

	// Forge — auditable self-improvement (SPEC-05 §5). Skill lifecycle is a
	// journaled state machine so `agt skill history` and `agt why` explain
	// every create/promote/quarantine, and revert is non-destructive.
	KindSkillCreated     Kind = "skill.created"          // a draft skill authored (by Forge or operator)
	KindSkillPromoted    Kind = "skill.promoted"         // draft→shadow→active (or un-quarantine)
	KindSkillQuarantined Kind = "skill.quarantined"      // pulled from production
	KindSkillReverted    Kind = "skill.reverted"         // a reversal appended (never an edit)
	KindSkillRestored    Kind = "skill.restored"         // status restored from an operator checkpoint
	KindSkillActivated   Kind = "skill.activated"        // active skills injected into a run's context
	KindSkillShadowEval  Kind = "skill.shadow_evaluated" // a shadow skill judged against a completed run (M400)
	KindSkillShared      Kind = "skill.shared"           // a private (per-agent) skill promoted to the shared pool (M942)
	KindSkillReassigned  Kind = "skill.reassigned"       // a skill's owning agent changed (M942)

	// Standing orders (SPEC-16 §4) — durable event/cron wake rules; their
	// lifecycle is journaled so the changelog / `agt standing` can explain them.
	KindStandingCreated Kind = "standing.created"
	KindStandingUpdated Kind = "standing.updated" // paused/resumed/edited
	KindStandingRemoved Kind = "standing.removed"
	KindStandingFired   Kind = "standing.fired" // a trigger matched → the order's plan was launched
	// KindStandingError records a recovered panic while running a fired order, so a
	// crash in one order's plan (a buggy tool/plugin reached via the run) stays
	// diagnosable (`agt journal`) instead of taking down the whole daemon.
	KindStandingError Kind = "standing.error"

	// Agent roster (M783) — durable named agent profiles (slug + soul + model
	// + budget + memory scope). Lifecycle is journaled so `agt why` and the
	// changelog can explain how an agent came to exist.
	KindRosterCreated Kind = "roster.created"
	KindRosterUpdated Kind = "roster.updated" // edited/paused/resumed
	KindRosterRemoved Kind = "roster.removed"

	// Reflection — meta-cognition (SPEC-05 §6). The system reviews its own
	// behaviour from the journal and recalibrates; the report (observations,
	// adjustments applied, advisory proposals) is itself journaled.
	KindReflectionCompleted Kind = "reflection.completed"

	// Outbound webhooks (P7-API-02). The webhook dispatcher POSTs journal
	// events to operator-configured endpoints; each delivery attempt's outcome
	// is itself journaled so `agt journal grep webhook` audits what left the
	// system. The dispatcher never re-delivers webhook.* events (no feedback
	// loop).
	KindWebhookDelivered Kind = "webhook.delivered" // a 2xx delivery
	KindWebhookFailed    Kind = "webhook.failed"    // exhausted retries (error or non-2xx)

	// Scheduled intents (autonomy). The cadence resident fires operator-
	// configured intents on a timer through the normal governed loop; each
	// firing is journaled so `agt journal grep schedule` shows what the system
	// did on its own and `agt why` links the firing to the resulting run.
	KindScheduleFired Kind = "schedule.fired"

	// KindAssureVerdict is journaled by the "do-it-for-sure" loop after each
	// attempt's completion check (M651): it carries the attempt number, whether
	// the verifier judged the task complete, and the remaining gap if not — so
	// `agt why` can show why an assured run retried (or stopped).
	KindAssureVerdict Kind = "assure.verdict"

	// KindBoardPosted is published when an agent posts to the shared message board
	// (M656). Its subject is "board.<topic>", so a standing order can trigger on a
	// specific topic (e.g. "board.acil-mudahale") or all of them ("board.*") — the
	// primitive that lets one agent's post WAKE another agent. Payload carries the
	// topic, the optional from-role, and the message length.
	KindBoardPosted Kind = "board.posted"

	// KindCodeExecuted is published once per `code_exec` run (M683): the agent
	// wrote and ran a program. Payload carries {language, project?, code_bytes,
	// exit_code, timed_out, net, profile_effective, duration_ms} so `agt why` and
	// the run timeline show what code ran and how it ended. The warden additionally
	// emits its own warden.exec for the underlying process.
	KindCodeExecuted Kind = "code.executed"

	// Script-tool forge (M794) — agent-authored code promoted into durable,
	// callable tools (forge_<name>), executed through the code-exec sandbox.
	// Lifecycle is journaled so `agt why` can explain how a tool came to be,
	// who tested it, and when it went live (or was pulled).
	KindScriptToolCreated     Kind = "scripttool.created"
	KindScriptToolUpdated     Kind = "scripttool.updated" // edit (code changes demote to draft)
	KindScriptToolTested      Kind = "scripttool.tested"  // a sandbox test of the current code (ok true/false)
	KindScriptToolPromoted    Kind = "scripttool.promoted"
	KindScriptToolQuarantined Kind = "scripttool.quarantined"
	KindScriptToolRemoved     Kind = "scripttool.removed"

	// MCP self-install (M796) — runtime-attached Model Context Protocol
	// servers. Registering/attaching is the governed self-install path
	// (`mcp.install` Edict capability); every lifecycle transition is
	// journaled so `agt why` explains how a server's tools became callable.
	KindMCPAdded    Kind = "mcp.added"
	KindMCPUpdated  Kind = "mcp.updated" // enabled/disabled (auto-attach flag)
	KindMCPAttached Kind = "mcp.attached"
	KindMCPDetached Kind = "mcp.detached"
	KindMCPRemoved  Kind = "mcp.removed"

	// Workflow engine (M798) — durable typed-node graphs. CRUD plus one
	// started/node.../completed|failed arc per run, all under subject
	// "workflow.<name>", so the console canvas can replay a run live and
	// `agt why` explains what each node did.
	KindWorkflowSaved     Kind = "workflow.saved"
	KindWorkflowUpdated   Kind = "workflow.updated" // enabled/disabled
	KindWorkflowRemoved   Kind = "workflow.removed"
	KindWorkflowRestored  Kind = "workflow.restored"
	KindWorkflowStarted   Kind = "workflow.started"
	KindWorkflowNode      Kind = "workflow.node" // one node executed (ok/error, fired port)
	KindWorkflowCompleted Kind = "workflow.completed"
	KindWorkflowFailed    Kind = "workflow.failed"
	// KindWorkflowPanic records a RECOVERED panic while running a fired
	// workflow — distinct from workflow.failed, which is a node returning an
	// error. A workflow executes third-party code (plugin subprocesses, MCP
	// servers, scripts) on a bare `go`, so without the firewall in
	// kernel/workflow's runner a single bad node took the daemon down (WF-001).
	// Journaled so a contained crash stays diagnosable via `agt journal`,
	// mirroring KindStandingError.
	KindWorkflowPanic Kind = "workflow.panic"
	// KindWorkflowDrafted (M802): the copilot turned a plain-language
	// description into a validated (but UNSAVED) workflow graph.
	KindWorkflowDrafted Kind = "workflow.drafted"

	// Workboard (Phase 4) — durable typed tasks with claims, heartbeats,
	// comments, links, and auditable status transitions.
	KindWorkboardTaskCreated    Kind = "workboard.task.created"
	KindWorkboardTaskUpdated    Kind = "workboard.task.updated"
	KindWorkboardTaskClaimed    Kind = "workboard.task.claimed"
	KindWorkboardTaskHeartbeat  Kind = "workboard.task.heartbeat"
	KindWorkboardTaskCommented  Kind = "workboard.task.commented"
	KindWorkboardTaskLinked     Kind = "workboard.task.linked"
	KindWorkboardTaskDependency Kind = "workboard.task.dependency"
	KindWorkboardTaskDispatched Kind = "workboard.task.dispatched"
	// Proof loop ("PROOF > VIBES"): a task's acceptance criteria were judged
	// against produced artifacts + traces. Proved = criteria satisfied and the
	// task reached done; Unproven = it parked in review with the gap visible.
	KindWorkboardTaskProved   Kind = "workboard.task.proved"
	KindWorkboardTaskUnproven Kind = "workboard.task.unproven"

	// OKR spine (Phase 2): objectives own key results that roll up proven
	// workboard tasks. Achieved fires when every key result crosses its target.
	KindOKRObjectiveCreated  Kind = "okr.objective.created"
	KindOKRObjectiveUpdated  Kind = "okr.objective.updated"
	KindOKRObjectiveAchieved Kind = "okr.objective.achieved"

	// Taste overlay: curated "what good looks like" exemplars were injected into
	// a run's system prompt (kernel/modules/knowledge/taste).
	KindTasteInjected Kind = "taste.injected"

	// Capability marketplace (control plane): pack and source changes, plus the
	// ephemeral install/uninstall progress stream.
	KindMarketPackInstalled     Kind = "market.pack.installed"
	KindMarketPackUninstalled   Kind = "market.pack.uninstalled"
	KindMarketSourceAdded       Kind = "market.source.added"
	KindMarketSourceRemoved     Kind = "market.source.removed"
	KindMarketSynced            Kind = "market.synced"
	KindMarketInstallProgress   Kind = "market.install.progress"
	KindMarketUninstallProgress Kind = "market.uninstall.progress"

	// Host CLI toolbox: an install was requested / finished, and its progress stream.
	KindToolboxInstallRequested Kind = "toolbox.install.requested"
	KindToolboxInstalled        Kind = "toolbox.installed"
	KindToolboxProgress         Kind = "toolbox.progress"
)
