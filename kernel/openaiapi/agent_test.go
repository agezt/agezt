// SPDX-License-Identifier: MIT

package openaiapi

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/journal"
)

type agentEngine struct {
	*fakeEngine
	ranAs string
}

type agentKey struct{}

func (e *agentEngine) AsAgent(ctx context.Context, agent, _ string) (context.Context, string, error) {
	if agent != "cook" {
		return ctx, "", errors.New("unknown agent: " + agent)
	}
	return context.WithValue(ctx, agentKey{}, agent), "model-of-cook", nil
}
func (e *agentEngine) AgentSlugs() []string { return []string{"cook"} }
func (e *agentEngine) RunModel(ctx context.Context, corr, intent, model string, images []string, jsonMode bool) (string, error) {
	e.ranAs, _ = ctx.Value(agentKey{}).(string)
	return e.fakeEngine.RunModel(ctx, corr, intent, model, images, jsonMode)
}

func TestAnAgentIsAModel(t *testing.T) {
	j, err := journal.Open(t.TempDir(), journal.Options{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = j.Close() })
	b := bus.New(j)
	eng := &agentEngine{fakeEngine: &fakeEngine{b: b, answer: "soup", model: "default"}}
	h := New(eng, b, "tok").Handler()
	ask := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer tok")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		return rec
	}
	for _, c := range [][2]string{
		{"/v1/chat/completions", `{"model":"AGENT","messages":[{"role":"user","content":"hi"}]}`},
		{"/v1/chat/completions", `{"model":"AGENT","stream":true,"messages":[{"role":"user","content":"hi"}]}`},
		{"/v1/responses", `{"model":"AGENT","input":"hi"}`},
		{"/v1/responses", `{"model":"AGENT","stream":true,"input":"hi"}`},
	} {
		eng.ranAs, eng.ranIntent = "", ""
		rec := ask("POST", c[0], strings.ReplaceAll(c[1], "AGENT", "agent:cook"))
		if rec.Code != http.StatusOK || eng.ranAs != "cook" || eng.ranModel != "model-of-cook" || !strings.Contains(rec.Body.String(), `"model":"agent:cook"`) {
			t.Errorf("%s %s: %d, as %q with %q: %s", c[0], c[1], rec.Code, eng.ranAs, eng.ranModel, rec.Body)
		}
		eng.ranIntent = ""
		if rec := ask("POST", c[0], strings.ReplaceAll(c[1], "AGENT", "agent:nobody")); rec.Code != http.StatusBadRequest || eng.ranIntent != "" {
			t.Errorf("%s: an unknown agent: %d, ran %q", c[0], rec.Code, eng.ranIntent)
		}
	}
	if rec := ask("GET", "/v1/models", ""); !strings.Contains(rec.Body.String(), `"id":"agent:cook"`) {
		t.Errorf("models: %s", rec.Body)
	}
	if rec := ask("GET", "/v1/models/agent:cook", ""); rec.Code != http.StatusOK {
		t.Errorf("retrieve: %d", rec.Code)
	}
	if rec := ask("GET", "/v1/nope", ""); rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), `"error"`) {
		t.Errorf("a wrong address: %d %s", rec.Code, rec.Body)
	}
}
