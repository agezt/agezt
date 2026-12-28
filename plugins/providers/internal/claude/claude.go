// SPDX-License-Identifier: MIT

// Package claude knows what the generations of Claude accept in a request. The adapters
// for Anthropic, Bedrock and Vertex share it: each new generation refuses settings that
// the one before asked for.
package claude

import (
	"regexp"
	"strconv"

	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/plugins/providers/internal/provopts"
)

const (
	// MinThinkingBudget is the smallest budget_tokens that Anthropic takes.
	MinThinkingBudget = 1024
	// DefaultMaxTokens is the length of a reply when neither the request nor the model
	// says one. Anthropic wants a number.
	DefaultMaxTokens = 4096
	// roomyMaxTokens is the default since Claude 4. Thinking counts too, and newer models
	// think without being asked to.
	roomyMaxTokens = 16_000
)

// Thinking is the block that turns thinking on.
type Thinking struct {
	Type         string `json:"type"`                    // "enabled" | "adaptive"
	BudgetTokens int    `json:"budget_tokens,omitempty"` // enabled: >= 1024 and < max_tokens
	Display      string `json:"display,omitempty"`       // adaptive: "summarized", else the text stays empty
}

// OutputConfig carries how hard a model tries, where it thinks by itself.
type OutputConfig struct {
	Effort string `json:"effort,omitempty"`
}

// Settings are the parts of a request that depend on the model.
type Settings struct {
	MaxTokens int
	Thinking  *Thinking
	Output    *OutputConfig
	Sampling  bool // temperature, top_p and top_k are taken
}

// nameRe finds family and version in the names of all three services, such as
// claude-opus-4-20250514, us.anthropic.claude-opus-4-6-v1 or claude-opus-4-5@20251101.
var nameRe = regexp.MustCompile(`(?i)claude-(?:opus|sonnet|haiku|fable|mythos)-(\d{1,2})(?:[-.](\d{1,2}))?(?:\D|$)`)

// version is 0 for a name that does not tell it, also for models that are not Claude and
// speak the same protocol.
func version(model string) int {
	m := nameRe.FindStringSubmatch(model)
	if m == nil {
		return 0
	}
	major, _ := strconv.Atoi(m[1])
	minor, _ := strconv.Atoi(m[2])
	return major*100 + minor
}

// For answers what to send. budget is the owner's thinking limit (0: none), effort that of
// the request; maxTokens is 0 when nobody set it.
func For(model string, msgs []llm.Message, effort string, budget, maxTokens int) Settings {
	v := version(model)
	set := Settings{MaxTokens: maxTokens, Sampling: v < 407}
	if set.MaxTokens <= 0 {
		set.MaxTokens = DefaultMaxTokens
		if v >= 400 {
			set.MaxTokens = roomyMaxTokens
		}
	}
	if v >= 406 {
		// The model decides how much it thinks. A number of tokens is refused.
		level := provopts.NormalizeEffort(effort)
		if level == "minimal" {
			level = "low"
		}
		if level != "" {
			set.Output = &OutputConfig{Effort: level}
		}
		if level != "" || budget > 0 {
			set.Thinking = &Thinking{Type: "adaptive"}
			if v >= 407 { // 4.6 shows its thoughts anyway
				set.Thinking.Display = "summarized"
			}
		}
		return set
	}
	if b, ok := provopts.ThinkingBudget(effort, maxTokens); ok {
		budget = b
	}
	// In the middle of a turn these models want their own thinking back before the results
	// of tools. AGEZT does not keep it, so they think at the start of a turn only.
	if budget <= 0 || v > 0 && midTurn(msgs) {
		return set
	}
	budget = max(budget, MinThinkingBudget)
	if set.MaxTokens <= budget {
		set.MaxTokens = budget + DefaultMaxTokens // room for the answer
	}
	set.Thinking = &Thinking{Type: "enabled", BudgetTokens: budget}
	return set
}

// midTurn reports whether the model's last message asked for tools.
func midTurn(msgs []llm.Message) bool {
	for i := len(msgs) - 1; i >= 0; i-- {
		if msgs[i].Role == llm.RoleAssistant {
			return len(msgs[i].ToolCalls) > 0
		}
	}
	return false
}
