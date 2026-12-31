// SPDX-License-Identifier: MIT

package workflow

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func engineWith(t *testing.T, w Workflow) *Engine {
	t.Helper()
	store, err := OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.Save(w); err != nil {
		t.Fatal(err)
	}
	return NewEngine(store, Ports{})
}

// A graph may have 300 connections, and each one counts as a step of the walk. The walk gave
// up after 256 and called it a fault of the engine.
func TestAGraphWithManyConnectionsRunsToItsEnd(t *testing.T) {
	w := Workflow{Name: "dense", Nodes: []Node{{ID: "t", Type: NodeTrigger, Config: []byte(`{"kind":"manual"}`)}}}
	const layer = 16
	for i := range layer {
		first, second := fmt.Sprintf("a%d", i), fmt.Sprintf("b%d", i)
		w.Nodes = append(w.Nodes, Node{ID: first, Type: NodeTransform, Config: []byte(`{"template":"x"}`)},
			Node{ID: second, Type: NodeTransform, Config: []byte(`{"template":"y"}`)})
		w.Edges = append(w.Edges, Edge{From: "t", To: first})
		for k := range layer {
			w.Edges = append(w.Edges, Edge{From: first, To: fmt.Sprintf("b%d", k)})
		}
	}
	res, err := engineWith(t, w).Run(context.Background(), "c", "dense", nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Executed) != 2*layer+1 {
		t.Errorf("%d of %d nodes ran", len(res.Executed), 2*layer+1)
	}
}

func TestAWorkflowThatIsStoppedCountsAndSaysSo(t *testing.T) {
	e := engineWith(t, Workflow{Name: "slow", Nodes: []Node{
		{ID: "t", Type: NodeTrigger, Config: []byte(`{"kind":"manual"}`)},
		{ID: "w", Type: NodeDelay, Config: []byte(`{"seconds":60}`)},
	}, Edges: []Edge{{From: "t", To: "w"}}})
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	ended := make(chan error, 1)
	go func() { _, err := e.Run(ctx, "c", "slow", nil); ended <- err }()
	for start := time.Now(); e.Active() != 1; time.Sleep(time.Millisecond) {
		if time.Since(start) > 5*time.Second {
			t.Fatal("it does not count as running")
		}
	}
	stop()
	if err := <-ended; err == nil || !strings.Contains(err.Error(), "stopped before it ended") {
		t.Errorf("err = %v", err)
	}
	if e.Active() != 0 {
		t.Errorf("%d still counted", e.Active())
	}
}
