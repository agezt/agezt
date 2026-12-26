// SPDX-License-Identifier: MIT

package toolapi

// The tool-invocation context: what a Tool's Invoke may learn about the run it
// executes in, beyond its own input. The agent loop and runtime stamp these
// values; tools only read them. The key types are unexported so a value can be
// set only through these functions — which is also why they live with the
// contract rather than in the loop: a tool and the loop must share one key.

import (
	"bytes"
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
)

// DefaultContextRescueMarker is the stable marker a tool can include in its
// textual result to request preservation across compaction. It is deliberately
// namespaced so ordinary tool JSON does not trip it accidentally.
const DefaultContextRescueMarker = "_agezt_context_rescue"

// corrKey is the unexported context key under which the running loop stashes the
// current run's correlation id, so a Tool's Invoke can attribute its own side
// effects (journaled mutations, posts, learned skills) to the run that caused
// them — without threading the id through every tool's input schema.
type corrKey struct{}

// WithCorrelation returns a child context carrying the run's correlation id. The
// agent loop wraps each tool invocation's context with this so tools that mutate
// kernel state (e.g. the skill tool authoring a procedure) can journal under the
// originating run. An empty id leaves the context unchanged.
func WithCorrelation(ctx context.Context, id string) context.Context {
	if id == "" {
		return ctx
	}
	return context.WithValue(ctx, corrKey{}, id)
}

// CorrelationFromContext returns the run correlation id stashed by the loop, or
// "" if the context carries none (e.g. a direct tool unit test). Tools should
// treat "" as "no run to attribute to" and fall back to their own source tag.
func CorrelationFromContext(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	if id, ok := ctx.Value(corrKey{}).(string); ok {
		return id
	}
	return ""
}

// agentKey carries the slug of the named roster agent a run executes AS (M851),
// so a tool's side effect can be attributed to the agent that caused it — "this
// memory was added by researcher" — not just to the run. Empty when a run is the
// daemon's default identity (no named agent); tools then fall back to a generic
// source ("operator"/"agent").
type agentKey struct{}

// WithAgent returns a child context tagged with the acting agent's slug. The
// runtime stamps it when a run executes AS a named roster agent, alongside the
// correlation id, so provenance-aware tools (memory, skills) can record who.
// An empty slug leaves the context unchanged.
func WithAgent(ctx context.Context, slug string) context.Context {
	if slug == "" {
		return ctx
	}
	return context.WithValue(ctx, agentKey{}, slug)
}

// AgentFromContext returns the acting agent's slug stashed by WithAgent, or ""
// when the run is the daemon's default identity (or in a direct unit test).
func AgentFromContext(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	if s, ok := ctx.Value(agentKey{}).(string); ok {
		return s
	}
	return ""
}

// Conversation is the chat a run answers: which channel, which chat in it, and
// the topic when the chat has threads.
type Conversation struct {
	Channel string `json:"channel"`
	// Account is the account of the channel the chat belongs to: "telegram" for
	// the default one, "telegram#work" for a named one.
	Account string `json:"account,omitempty"`
	ChatID  string `json:"chat_id"`
	Thread  string `json:"thread,omitempty"`
	// Sender is who wrote there. In a shared chat, only this person's later
	// messages are answered with the conversation in mind.
	Sender string `json:"sender,omitempty"`
}

type conversationKey struct{}

// WithConversation marks a run as started from a chat. Sub-agents inherit it.
func WithConversation(ctx context.Context, c Conversation) context.Context {
	return context.WithValue(ctx, conversationKey{}, c)
}

// ConversationFromContext returns the chat the run was started from, if any.
func ConversationFromContext(ctx context.Context) (Conversation, bool) {
	c, ok := ctx.Value(conversationKey{}).(Conversation)
	return c, ok && c.Channel != "" && c.ChatID != ""
}

// workdirKey carries the run's per-agent working directory (M792): a
// workspace-RELATIVE subdirectory the file and shell tools operate inside
// when a run executes AS a named agent whose profile names one.
type workdirKey struct{}

// WithWorkdir returns a child context carrying a workspace-relative workdir.
// Defense-in-depth: absolute paths and any form of `..` escape are refused
// here (the context stays unchanged) even though the roster profile already
// validates the same rule — a tool must never receive an escaping workdir.
func WithWorkdir(ctx context.Context, workdir string) context.Context {
	w := cleanRelWorkdir(workdir)
	if w == "" {
		return ctx
	}
	return context.WithValue(ctx, workdirKey{}, w)
}

// WorkdirFromContext returns the per-agent workdir set by WithWorkdir, or ""
// (operate at the workspace root) when the run carries none.
func WorkdirFromContext(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	if w, ok := ctx.Value(workdirKey{}).(string); ok {
		return w
	}
	return ""
}

// cleanRelWorkdir normalises a workdir to forward slashes and rejects
// absolute or escaping shapes ("" on any violation).
func cleanRelWorkdir(w string) string {
	w = strings.TrimSpace(w)
	if w == "" {
		return ""
	}
	s := filepath.ToSlash(w)
	if filepath.IsAbs(w) || strings.HasPrefix(s, "/") ||
		s == ".." || strings.HasPrefix(s, "../") || strings.Contains(s, "/../") || strings.HasSuffix(s, "/..") {
		return ""
	}
	return s
}

type outsideTextKey struct{}

// WithOutsideText marks a tool call of a run that has read text from outside, such as a
// web page or a mail. What such a run writes down may be somebody else's words.
func WithOutsideText(ctx context.Context) context.Context {
	return context.WithValue(ctx, outsideTextKey{}, true)
}

// ReadOutsideText reports whether WithOutsideText marked ctx.
func ReadOutsideText(ctx context.Context) bool {
	marked, _ := ctx.Value(outsideTextKey{}).(bool)
	return marked
}

// Indent is json.MarshalIndent for the output of a tool: <, > and & stay as they are.
// Escaped, a web page costs the model several times as many tokens.
func Indent(v any) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}
