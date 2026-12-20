// SPDX-License-Identifier: MIT

package journal

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/event"
)

type benchDataset struct {
	dir         string
	whyID       string
	causesID    string
	childCorr   string
	parentCorr  string
	toolsCorr   string
	lastCorr    string
	totalEvents int
}

func benchWriteDataset(b testing.TB, n int) benchDataset {
	b.Helper()
	dir := b.TempDir()
	path := filepath.Join(dir, fmt.Sprintf("%0*d%s", segmentDigits, 1, segmentExt))
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, journalSegmentPerm)
	if err != nil {
		b.Fatalf("create segment: %v", err)
	}
	const perRun = 20
	runs := n / perRun
	half := runs / 2
	ds := benchDataset{dir: dir, childCorr: fmt.Sprintf("corr-%d", half), parentCorr: fmt.Sprintf("corr-%d", half-1), totalEvents: runs * perRun}
	ds.lastCorr = fmt.Sprintf("corr-%d", runs-1)
	ds.toolsCorr = ds.lastCorr
	prev := event.GenesisHash
	ts := time.UnixMilli(1_700_000_000_000)
	enc := json.NewEncoder(f)
	for seq := 0; seq < runs*perRun; seq++ {
		run := seq / perRun
		pos := seq % perRun
		id := fmt.Sprintf("evt-bench-%08d", seq)
		corr := fmt.Sprintf("corr-%d", run)
		kind := event.KindLLMToken
		payload := map[string]any{"text": "benchmark token text representative of a streamed chunk"}
		switch pos {
		case 0:
			kind = event.KindTaskReceived
			payload = map[string]any{"intent": "representative benchmark intent for the run"}
		case 18:
			kind = event.KindToolResult
			payload = map[string]any{"tool": "shell", "output": "benchmark tool output"}
		case 19:
			kind = event.KindTaskCompleted
			payload = map[string]any{"answer": "benchmark answer", "chars": 17}
		}
		if run == half-1 && pos == 0 {
			kind = event.KindSubAgentSpawned
			payload = map[string]any{"child_correlation": ds.childCorr, "parent": ds.parentCorr, "task": "benchmark child"}
		}
		causation := ""
		if pos <= 2 && seq > 0 {
			causation = fmt.Sprintf("evt-bench-%08d", seq-1)
		}
		spec := event.Spec{
			Subject:       "agent.bench.task",
			Kind:          kind,
			Actor:         "bench",
			CorrelationID: corr,
			CausationID:   causation,
			Payload:       payload,
		}
		ev, err := event.New(spec, id, int64(seq), ts.Add(time.Duration(seq)*time.Millisecond), prev)
		if err != nil {
			b.Fatalf("event.New %d: %v", seq, err)
		}
		if err := enc.Encode(ev); err != nil {
			b.Fatalf("encode %d: %v", seq, err)
		}
		prev = ev.Hash
		if seq == runs*perRun-3 {
			ds.whyID = id
		}
		if run == runs-1 && pos == 2 {
			ds.causesID = id
		}
	}
	if err := f.Sync(); err != nil {
		b.Fatalf("sync dataset: %v", err)
	}
	if err := f.Close(); err != nil {
		b.Fatalf("close dataset: %v", err)
	}
	return ds
}

func benchOpenJournal(b testing.TB, dir string) *Journal {
	b.Helper()
	j, err := Open(dir, Options{SegmentBytes: 1 << 62})
	if err != nil {
		b.Fatalf("Open: %v", err)
	}
	b.Cleanup(func() { j.Close() })
	return j
}

func benchSizes() []int {
	return []int{10_000, 100_000, 1_000_000}
}

func BenchmarkOpen(b *testing.B) {
	for _, n := range benchSizes() {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			ds := benchWriteDataset(b, n)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				j, err := Open(ds.dir, Options{SegmentBytes: 1 << 62})
				if err != nil {
					b.Fatalf("Open: %v", err)
				}
				j.Close()
			}
		})
	}
}

func BenchmarkAppend(b *testing.B) {
	j, err := Open(b.TempDir(), Options{IDGen: sequentialIDs(), Now: func() time.Time { return time.UnixMilli(1_700_000_000_000) }})
	if err != nil {
		b.Fatalf("Open: %v", err)
	}
	defer j.Close()
	spec := event.Spec{
		Subject: "agent.bench.task", Kind: event.KindLLMToken, Actor: "bench",
		CorrelationID: "corr-bench",
		Payload:       map[string]any{"text": "benchmark token text representative of a streamed chunk"},
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := j.Append(spec); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkConcurrentAppendRead(b *testing.B) {
	ds := benchWriteDataset(b, 10_000)
	j := benchOpenJournal(b, ds.dir)
	spec := event.Spec{
		Subject: "agent.bench.task", Kind: event.KindLLMToken, Actor: "bench",
		CorrelationID: "corr-bench",
		Payload:       map[string]any{"text": "benchmark token text representative of a streamed chunk"},
	}
	b.ResetTimer()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			if _, err := j.Append(spec); err != nil {
				b.Error(err)
				return
			}
			if _, err := j.Why(ds.whyID); err != nil {
				b.Error(err)
				return
			}
			if _, err := j.Tail(10); err != nil {
				b.Error(err)
				return
			}
		}
	})
}

func BenchmarkRange(b *testing.B) {
	for _, n := range benchSizes() {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			ds := benchWriteDataset(b, n)
			j := benchOpenJournal(b, ds.dir)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				count := 0
				if err := j.Range(func(*event.Event) error { count++; return nil }); err != nil {
					b.Fatal(err)
				}
				if count != ds.totalEvents {
					b.Fatalf("Range counted %d want %d", count, ds.totalEvents)
				}
			}
		})
	}
}

func BenchmarkTail(b *testing.B) {
	for _, tc := range []struct {
		name string
		n    int
	}{{"Tail1", 1}, {"Tail100", 100}} {
		for _, size := range benchSizes() {
			b.Run(fmt.Sprintf("%s/%d", tc.name, size), func(b *testing.B) {
				ds := benchWriteDataset(b, size)
				j := benchOpenJournal(b, ds.dir)
				b.ResetTimer()
				for i := 0; i < b.N; i++ {
					evs, err := j.Tail(tc.n)
					if err != nil {
						b.Fatal(err)
					}
					if len(evs) != tc.n {
						b.Fatalf("Tail(%d) = %d events", tc.n, len(evs))
					}
				}
			})
		}
	}
}

func BenchmarkWhy(b *testing.B) {
	for _, n := range benchSizes() {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			ds := benchWriteDataset(b, n)
			j := benchOpenJournal(b, ds.dir)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				evs, err := j.Why(ds.whyID)
				if err != nil {
					b.Fatal(err)
				}
				if len(evs) != 20 {
					b.Fatalf("Why = %d events", len(evs))
				}
			}
		})
	}
}

func BenchmarkCauses(b *testing.B) {
	for _, n := range benchSizes() {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			ds := benchWriteDataset(b, n)
			j := benchOpenJournal(b, ds.dir)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				chain, err := j.Causes(ds.causesID)
				if err != nil {
					b.Fatal(err)
				}
				if len(chain) != 4 {
					b.Fatalf("Causes = %d events", len(chain))
				}
			}
		})
	}
}

func BenchmarkParentOf(b *testing.B) {
	for _, n := range benchSizes() {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			ds := benchWriteDataset(b, n)
			j := benchOpenJournal(b, ds.dir)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if got := j.ParentOf(ds.childCorr); got != ds.parentCorr {
					b.Fatalf("ParentOf = %q want %q", got, ds.parentCorr)
				}
			}
		})
	}
}

func BenchmarkFoldTools(b *testing.B) {
	for _, n := range benchSizes() {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			ds := benchWriteDataset(b, n)
			j := benchOpenJournal(b, ds.dir)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				count, names := j.FoldTools(ds.toolsCorr)
				if count != 1 || len(names) != 1 || names[0] != "shell" {
					b.Fatalf("FoldTools = %d %v", count, names)
				}
			}
		})
	}
}
