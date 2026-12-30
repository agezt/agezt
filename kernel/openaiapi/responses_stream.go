package openaiapi

// Provenance: SPDX-License-Identifier: MIT /v1/responses SSE streaming handler.
//             Split from responses.go during Day 211 god-file refactor (#31). Public
//             API unchanged.

import (
	"net/http"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/httpserver"
	"github.com/agezt/agezt/kernel/ulid"
)

// streamResponses relays the run's llm.token events as the Responses SSE event
// sequence. It subscribes BEFORE starting the run so no early token is missed
// (the same no-race pattern as streamChat).
func (s *Server) streamResponses(w http.ResponseWriter, r *http.Request, eng Engine, b *bus.Bus, intent, model string, images []string, jsonMode bool) {
	corr := eng.NewCorrelation()
	sub, err := b.Subscribe(eng.SubjectForRun(corr), 1024)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "subscribe_error", err.Error())
		return
	}
	defer sub.Cancel()

	// StartSSE applies the process-wide per-client stream cap (V-009/LD-8).
	sse, ok := httpserver.StartSSE(w, r)
	if !ok {
		return
	}
	defer sse.Close()

	respID := "resp_" + ulid.New()
	items := responseItems{messageID: "msg_" + ulid.New(), reasoningID: "rs_" + ulid.New()}
	seq := 0
	send := func(eventType string, payload map[string]any) {
		payload["type"] = eventType
		payload["sequence_number"] = seq
		seq++
		_ = sse.WriteEvent(eventType, payload)
	}

	// response.created — a skeleton response, status in_progress.
	send("response.created", map[string]any{
		"response": map[string]any{
			"id": respID, "object": "response", "model": model, "status": "in_progress",
		},
	})

	type result struct {
		answer string
		err    error
	}
	done := make(chan result, 1)
	go func() {
		ans, err := eng.RunModel(llm.WithFinalStream(r.Context()), corr, intent, model, images, jsonMode)
		done <- result{ans, err}
	}()

	var full strings.Builder
	emitDelta := func(txt string) {
		if txt == "" {
			return
		}
		full.WriteString(txt)
		send("response.output_text.delta", map[string]any{
			"item_id": items.messageID, "output_index": items.messageIndex, "content_index": 0, "delta": txt,
		})
	}
	// Reasoning (M324): a reasoning model's chain of thought streams as
	// response.reasoning_summary_text.delta events (the Responses-API convention),
	// distinct from the answer's output_text deltas, and lands in the final
	// response as a `reasoning` output item via responseObject.
	var reasoningBuf strings.Builder
	emitReasoning := func(txt string) {
		if txt == "" {
			return
		}
		if reasoningBuf.Len() == 0 {
			if full.Len() == 0 {
				items.messageIndex = 1
			} else {
				items.reasoningIndex = 1
			}
		}
		reasoningBuf.WriteString(txt)
		send("response.reasoning_summary_text.delta", map[string]any{
			"item_id": items.reasoningID, "output_index": items.reasoningIndex, "summary_index": 0, "delta": txt,
		})
	}

	ctx := r.Context()
	events := sub.C
	emit := func(ev *event.Event) {
		emitDelta(tokenText(ev))
		emitReasoning(reasoningText(ev))
	}
	finish := func(res result) {
		drainRunEvents(events, emit)
		if reasoningBuf.Len() > 0 {
			send("response.reasoning_summary_text.done", map[string]any{
				"item_id": items.reasoningID, "output_index": items.reasoningIndex, "summary_index": 0, "text": reasoningBuf.String(),
			})
		}
		// If nothing streamed (non-streaming provider), emit the answer once.
		if full.Len() == 0 && res.answer != "" {
			emitDelta(res.answer)
		}
		send("response.output_text.done", map[string]any{
			"item_id": items.messageID, "output_index": items.messageIndex, "content_index": 0, "text": full.String(),
		})
		status := "completed"
		if res.err != nil {
			status = "failed"
		}
		final := items.object(eng, respID, model, full.String(), reasoningBuf.String(), intent, corr, status)
		if res.err != nil {
			final["error"] = map[string]any{"message": redactErr(res.err.Error()), "type": "upstream_error"}
			send("response.failed", map[string]any{"response": final})
		} else {
			send("response.completed", map[string]any{"response": final})
		}
		_ = sse.WriteData("[DONE]")
	}

	quiet := time.NewTicker(streamKeepalive)
	defer quiet.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-quiet.C:
			_ = sse.Comment("keepalive")
		case ev, ok := <-events:
			if !ok {
				events = nil
				continue
			}
			emit(ev)
		case res := <-done:
			finish(res)
			return
		}
	}
}
