// SPDX-License-Identifier: MIT

package restapi

// Run handlers: runRequest type + handleRunsRoot + streamRun +
// handleRunByID. Carved out of restapi_routes.go during the Day
// 197 god-file split so the main file can stay focused on the
// HTTP router + health/probe handlers and the runs file can stay
// focused on the run-create/stream/get handlers.
// Public API unchanged.

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/contract/llm"
	"github.com/agezt/agezt/kernel/contract/restapiapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/httpserver"
	"github.com/agezt/agezt/kernel/meshctx"
)

// runField returns a pointer to a value — how the run row says "absent":
// the row's optional fields are pointers, so an answer that does not carry a
// field simply leaves it nil.
func runField(value string) *string {
	return &value
}

type runRequest struct {
	Intent string `json:"intent"`
	Model  string `json:"model"`
	Agent  string `json:"agent"`
	Stream bool   `json:"stream"`
}

func (s *Server) handleRunsRoot(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	// Mesh delegation loop guard (M209): a run handed here from a peer's remote_run
	// carries a hop count. Refuse one past the limit so a federated mesh can't recurse
	// forever, and thread the hop into the run context so this node's own remote_run
	// (if it fires) forwards hop+1 in turn. A run with no header starts the chain at 0.
	hopIn := 0
	if h := r.Header.Get(meshctx.HopHeader); h != "" {
		if n, err := strconv.Atoi(h); err == nil && n > 0 {
			hopIn = n
		}
	}
	maxHops := meshctx.MaxHopsFromEnv()
	if hopIn > maxHops {
		// Audit the refusal so a stopped federation loop is visible in the journal /
		// `agt pulse` (M210), not just to the rejected caller. Publish to the TARGET
		// tenant's bus when the request names a resolvable tenant, so that tenant sees
		// its own mesh refusals (M212); fall back to the primary bus otherwise. The 508
		// is returned regardless — a bad tenant header does not change the outcome here.
		auditBus := s.bus
		if _, tb, err := s.bind(r); err == nil && tb != nil {
			auditBus = tb
		}
		if auditBus != nil {
			_, _ = auditBus.Publish(event.Spec{
				Subject: "mesh.loop",
				Kind:    event.KindMeshLoopRefused,
				Actor:   "restapi",
				Payload: map[string]any{"hop": hopIn, "max_hops": maxHops},
			})
		}
		writeErr(w, http.StatusLoopDetected, "mesh_hop_limit",
			"mesh delegation hop limit exceeded — refusing to avoid a federation loop")
		return
	}
	r = r.WithContext(meshctx.WithHop(r.Context(), hopIn))

	var req runRequest
	if !decodeRequestBody(w, r, restapiapi.EndpointRun, &req) {
		return
	}
	intent := strings.TrimSpace(req.Intent)
	if intent == "" {
		writeErr(w, http.StatusBadRequest, "invalid_request", "intent is required")
		return
	}
	eng, b, err := s.bind(r)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_tenant", err.Error())
		return
	}
	model := req.Model
	if agent := strings.TrimSpace(req.Agent); agent != "" {
		agents, ok := eng.(AgentRunner)
		if !ok {
			writeErr(w, http.StatusBadRequest, "invalid_agent", "runs cannot name an agent here")
			return
		}
		ctx, own, err := agents.AsAgent(r.Context(), agent, model)
		if err != nil {
			writeErr(w, http.StatusBadRequest, "invalid_agent", err.Error())
			return
		}
		r, model = r.WithContext(ctx), own
	}
	if model == "" {
		model = eng.DefaultModel()
	}

	// Streaming is opt-in via the body flag or the SSE Accept header.
	if req.Stream || strings.Contains(r.Header.Get("Accept"), "text/event-stream") {
		s.streamRun(w, r, eng, b, intent, model)
		return
	}

	corr := eng.NewCorrelation()
	answer, err := eng.RunModel(r.Context(), corr, intent, model, nil, false)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, restapiapi.RunResult{
			CorrelationID: corr,
			Error:         runField(err.Error()),
			Model:         &model,
			Status:        runField("failed"),
		})
		return
	}
	writeJSON(w, http.StatusOK, restapiapi.RunResult{
		Answer:        &answer,
		CorrelationID: corr,
		Model:         &model,
		Status:        runField("completed"),
	})
}

// streamRun runs the intent and relays the kernel's llm.token events as native
// SSE frames (event: token / event: done / event: error). It subscribes BEFORE
// starting the run so no early token is missed.
func (s *Server) streamRun(w http.ResponseWriter, r *http.Request, eng Engine, b *bus.Bus, intent, model string) {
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

	send := func(eventName string, payload any) {
		_ = sse.WriteEvent(eventName, payload)
	}
	send("start", restapiapi.RunResult{CorrelationID: corr, Model: &model})

	type result struct {
		answer string
		err    error
	}
	done := make(chan result, 1)
	go func() {
		ans, err := eng.RunModel(llm.WithFinalStream(r.Context()), corr, intent, model, nil, false)
		done <- result{ans, err}
	}()

	emit := func(ev *event.Event) {
		if txt := tokenText(ev); txt != "" {
			send("token", map[string]any{"text": txt})
		}
	}

	ctx := r.Context()
	// Nothing is said while a tool works. Without a sign of life clients give up.
	quiet := time.NewTicker(mailboxKeepalive)
	defer quiet.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-quiet.C:
			_ = sse.Comment("keepalive")
		case ev, ok := <-sub.C:
			if !ok {
				send("done", restapiapi.RunResult{CorrelationID: corr, Status: runField("completed")})
				return
			}
			emit(ev)
		case res := <-done:
			for drained := false; !drained; {
				select {
				case ev := <-sub.C:
					emit(ev)
				default:
					drained = true
				}
			}
			if res.err != nil {
				send("error", restapiapi.RunResult{CorrelationID: corr, Error: runField(res.err.Error())})
			} else {
				send("done", restapiapi.RunResult{
					Answer:        &res.answer,
					CorrelationID: corr,
					Status:        runField("completed"),
				})
			}
			return
		}
	}
}

// --- GET /api/v1/runs/{corr} ---

func (s *Server) handleRunByID(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	corr := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/v1/runs/"), "/")
	if corr == "" {
		writeErr(w, http.StatusBadRequest, "invalid_request", "correlation id required in path")
		return
	}
	eng, _, err := s.bind(r)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_tenant", err.Error())
		return
	}
	events, err := eng.EventsForCorrelation(corr)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "lookup_error", err.Error())
		return
	}
	if len(events) == 0 {
		writeErr(w, http.StatusNotFound, "not_found", "no run with correlation id "+corr)
		return
	}
	raw, err := json.Marshal(events)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "lookup_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, restapiapi.RunArc{
		CorrelationID: corr,
		Count:         len(events),
		Events:        raw,
	})
}

// --- helpers ---

// promName coerces s to Prometheus's metric-name grammar
// ([a-zA-Z_:][a-zA-Z0-9_:]*): any other byte becomes '_', and a leading digit is
// prefixed with '_'. A metric whose name contained a '.', '-', or space would
// otherwise emit a line Prometheus can't parse — and one malformed line breaks the
// WHOLE scrape, silently dropping every other metric. Today's names are all valid;
// this keeps a future bad metric definition from taking out observability wholesale.
