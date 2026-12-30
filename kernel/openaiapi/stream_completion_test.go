// SPDX-License-Identifier: MIT

package openaiapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
)

func TestResponseItemReferences(t *testing.T) {
	for _, reasoning := range [][]string{nil, {"thinking"}} {
		eng := &fakeEngine{model: "m", answer: "answer", tokens: []string{"answer"}, reasoning: reasoning}
		s := newAPIServer(t, eng, "secret")
		req := httptest.NewRequest("POST", "/v1/responses", strings.NewReader(`{"stream":true,"input":"hi"}`))
		req.Header.Set("Authorization", "Bearer secret")
		rec := httptest.NewRecorder()
		s.Handler().ServeHTTP(rec, req)
		type frame struct {
			Item     string `json:"item_id"`
			Index    int    `json:"output_index"`
			Type     string
			Response struct{ Output []struct{ ID string } }
		}
		var items []frame
		var final frame
		for _, line := range strings.Split(rec.Body.String(), "\n") {
			if !strings.HasPrefix(line, "data: {") {
				continue
			}
			var row frame
			if err := json.Unmarshal([]byte(line[6:]), &row); err != nil {
				t.Fatal(err)
			}
			if row.Item != "" {
				items = append(items, row)
			}
			if row.Type == "response.completed" {
				final = row
			}
		}
		if len(items) != 2*(1+len(reasoning)) {
			t.Fatalf("missing frames: %s", rec.Body)
		}
		for _, item := range items {
			if item.Index < 0 || item.Index >= len(final.Response.Output) || final.Response.Output[item.Index].ID != item.Item {
				t.Errorf("%s index %d id %s inconsistent with %+v", item.Type, item.Index, item.Item, final.Response.Output)
			}
		}
	}
}

type closingEngine struct {
	*fakeEngine
	release chan struct{}
}

func (e *closingEngine) RunModel(context.Context, string, string, string, []string, bool) (string, error) {
	e.b.Close()
	<-e.release
	return "", errors.New("upstream stopped")
}

func TestChatBusClosure(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		eng := &closingEngine{&fakeEngine{model: "m"}, make(chan struct{})}
		s := newAPIServer(t, eng.fakeEngine, "secret")
		req := httptest.NewRequest("POST", "/", nil)
		rec := httptest.NewRecorder()
		finished := make(chan struct{})
		go func() { defer close(finished); s.streamChat(rec, req, eng, eng.b, "hi", "m", nil, false, false) }()
		synctest.Wait()
		close(eng.release)
		<-finished
		if !strings.Contains(rec.Body.String(), `"finish_reason":"error"`) {
			t.Fatalf("lost engine error: %s", rec.Body)
		}
	})
}
