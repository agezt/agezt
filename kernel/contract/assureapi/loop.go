// SPDX-License-Identifier: MIT

package assureapi

import (
	"context"
	"strings"
)

// The "do-it-for-sure" loop: run a task, verify it was actually
// accomplished, and retry with the verifier's gap fed back — up to a
// bounded number of attempts, stopping the moment a verdict reports the
// task complete (M651).
//
// This is the reliability primitive the owner asked for: "when I write
// something, definitely do it, and repeat as many times as needed until
// it's done." The loop is pure and side-effect-free — it takes a run
// closure and a verify closure — so it is trivially testable; the kernel
// supplies the real closures (a governed run + a provider-backed
// completion judge).
//
// The loop lives here (W3.64) because it was never a module: it holds no
// store, no file, no bus and no clock — only two closures and a budget.
// It was the kernel's LAST edge into a module, and a kernel that reaches
// into a module for a pure function is a kernel that cannot be reused.
// The rows and the parser already lived here (W3.31); now the loop that
// produces them lives here too, so there is ONE place that knows how a
// task is assured.

// RunFn executes one attempt of the task and returns the answer. attempt is
// 1-based; task is the (possibly gap-augmented) instruction for this attempt.
type RunFn func(ctx context.Context, attempt int, task string) (string, error)

// VerifyFn judges whether answer fully accomplishes the ORIGINAL task.
type VerifyFn func(ctx context.Context, task, answer string) (Verdict, error)

// clampAttempts normalizes the requested attempt budget into [1, MaxMaxAttempts],
// defaulting a non-positive request to DefaultMaxAttempts.
func clampAttempts(n int) int {
	if n < 1 {
		return DefaultMaxAttempts
	}
	if n > MaxMaxAttempts {
		return MaxMaxAttempts
	}
	return n
}

// Until runs the task, verifies completion, and retries with the verifier's gap
// fed back, up to maxAttempts — stopping as soon as a verdict reports complete.
// Verification is always against the ORIGINAL task, never the gap-augmented
// instruction, so "complete" means the real goal was met. A run error aborts the
// loop (it is typically persistent — a down provider — and retrying would only
// burn the budget); a verify error likewise returns what was produced so far.
//
// A loop that was cut off goes on with the attempt first (1-based), for which the verifier
// had found gap missing; a new one begins with 1 and "".
func Until(ctx context.Context, task string, maxAttempts, first int, gap string, run RunFn, verify VerifyFn) (Result, error) {
	maxAttempts = clampAttempts(maxAttempts)
	first = min(max(first, 1), maxAttempts)
	res := Result{Gap: gap}
	cur := Instruction(task, first, gap)
	for i := first; i <= maxAttempts; i++ {
		ans, err := run(ctx, i, cur)
		if err != nil {
			return res, err
		}
		res.Answer = ans
		res.Attempts = i

		v, err := verify(ctx, task, ans)
		if err != nil {
			return res, err
		}
		res.History = append(res.History, Attempt{N: i, Answer: ans, Verdict: v})
		if v.Complete {
			res.Complete = true
			res.Gap = ""
			return res, nil
		}
		res.Gap = v.Gap
		cur = Instruction(task, i+1, v.Gap)
	}
	return res, nil
}

// Instruction is what an attempt is told to do: the task, and from the second attempt on
// what the verifier found unfinished.
func Instruction(task string, attempt int, gap string) string {
	if attempt <= 1 {
		return task
	}
	var b strings.Builder
	b.WriteString(task)
	b.WriteString("\n\nYour previous attempt did NOT fully complete this task.")
	if strings.TrimSpace(gap) != "" {
		b.WriteString(" What is still missing: ")
		b.WriteString(strings.TrimSpace(gap))
	}
	b.WriteString("\nFinish the task completely this time.")
	return b.String()
}
