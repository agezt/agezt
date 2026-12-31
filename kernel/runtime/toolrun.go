// SPDX-License-Identifier: MIT

package runtime

import (
	"context"
	"encoding/json"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
	"github.com/agezt/agezt/kernel/modules/runs/runctx"
	"github.com/agezt/agezt/kernel/platform/toolpipeline"
)

// compile-time check: Kernel satisfies the shared pipeline dependency interfaces.
var _ toolapi.ToolLookup = (*Kernel)(nil)
var _ toolpipeline.PolicyChecker = (*Kernel)(nil)
var _ toolpipeline.EventPublisher = (*Kernel)(nil)
var _ toolpipeline.NoiseNotifier = (*Kernel)(nil)

// LookupTool implements toolapi.ToolLookup.
func (k *Kernel) LookupTool(name string) (toolapi.Tool, bool) {
	t, ok := k.mergeMCPTools(k.mergeScriptTools(k.tools))[name]
	return t, ok
}

// CheckPolicy implements toolpipeline.PolicyChecker.
func (k *Kernel) CheckPolicy(ctx context.Context, tc llm.ToolCall) agent.PolicyVerdict {
	return k.policyHook(ctx, tc)
}

// PublishEvent implements toolpipeline.EventPublisher.
func (k *Kernel) PublishEvent(spec event.Spec) error {
	_, err := k.bus.Publish(spec)
	return err
}

// NotifyNoise implements toolpipeline.NoiseNotifier.
func (k *Kernel) NotifyNoise(ctx context.Context, tc llm.ToolCall, res toolapi.Result) {
	k.completeAgentNoiseNotify(ctx, tc, res)
}

// RunTool executes one registered in-process tool under the same schema and
// policy gate used by agent/workflow tool calls, then journals tool.invoked and
// tool.result under corr. The implementation is delegated through the injected invocation port.
func (k *Kernel) RunTool(ctx context.Context, corr, callID, toolName string, args json.RawMessage) (toolapi.Result, error) {
	return k.RunToolWithLookup(ctx, corr, callID, toolName, args, k)
}

// RunToolWithLookup also admits invocation-local adapters, without modifying
// the registered tool map or bypassing the shared policy/audit machinery.
func (k *Kernel) RunToolWithLookup(ctx context.Context, corr, callID, toolName string, args json.RawMessage, lookup toolapi.ToolLookup) (toolapi.Result, error) {
	actor := runctx.ActorFromCtx(ctx)
	if actor == "" {
		actor = toolapi.AgentFromContext(ctx)
	}
	if actor == "" {
		actor = "tool"
	}
	ctx = runctx.WithActor(ctx, actor, corr)
	cfg := k.effectiveConfig(ctx)
	res, err := k.toolInvoker.Invoke(ctx, toolapi.Invocation{
		CorrelationID: corr, CallID: callID, Name: toolName, Input: args, Lookup: lookup,
		Artifacts: k.artifacts, ArtifactThreshold: cfg.ArtifactThreshold,
	})
	if agent.ObservationBoundaryForTool(toolName, res, "").Trust == toolapi.ObservationUntrusted {
		agent.TellRead(ctx) // a workflow, say, that an agent runs hands it what this tool read
	}
	return res, err
}
