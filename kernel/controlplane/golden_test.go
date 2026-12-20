// SPDX-License-Identifier: MIT

package controlplane

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/app/binding"
	"github.com/agezt/agezt/kernel/approval"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/modules/board/board"
	"github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/plugins/providers/mock"
)

type goldenNDJSONFixture struct {
	ID      string         `json:"id"`
	Cmd     string         `json:"cmd"`
	Request map[string]any `json:"request"`
	File    string         `json:"file"`
	Note    string         `json:"note"`
}

type goldenNDJSONManifest struct {
	Note     string                `json:"note"`
	Fixtures []goldenNDJSONFixture `json:"fixtures"`
}

const goldenNDJSONDir = "../../sdk/fixtures/controlplane"

const goldenNDJSONManifestNote = "Recorded from the daemon's control-plane handlers by kernel/controlplane's golden test. " +
	"Volatile values are normalized by the recorder: ULID ids, the run correlation suffix, event ids and hashes, wall-clock timestamps and the run duration. " +
	"Regenerate with AGEZT_UPDATE_GOLDEN=1 go test ./kernel/controlplane/ -run TestUpdateTheGoldenNDJSONFixtures."

type goldenNDJSONCase struct {
	id   string
	cmd  string
	args map[string]any
	kind string
}

func goldenNDJSONCases() []goldenNDJSONCase {
	return []goldenNDJSONCase{
		{"board_read", opapi.BoardRead, map[string]any{"topic": "dm", "limit": 5}, ""},
		{"board_inbox", opapi.BoardInbox, map[string]any{"to": "agent-b", "all": true, "limit": 5}, ""},
		{"board_send", opapi.BoardSend, map[string]any{"from": "agent-a", "to": "agent-b", "topic": "dm", "reply_to": "", "text": "golden message", "help": false}, "board_send"},
		{"board_ack", opapi.BoardAck, map[string]any{"id": "m-1", "by": "agent-b"}, ""},
		{"board_replies", opapi.BoardReplies, map[string]any{"id": "m-1", "limit": 5}, ""},
		{"board_get", opapi.BoardGet, map[string]any{"id": "m-1"}, ""},
		{"run", opapi.Run, map[string]any{"intent": "golden intent", "model": "model-a"}, "run"},
		{"runs_list", opapi.RunsList, map[string]any{"limit": 5}, "runs_list"},
		{"approvals", opapi.Approvals, nil, "approvals"},
		{"decide", opapi.Decide, map[string]any{"id": "ap-golden", "decision": "deny", "reason": "golden no"}, ""},
		{"decide_error", opapi.Decide, map[string]any{"id": "golden-unknown", "decision": "grant", "reason": ""}, "error"},
	}
}

func goldenNDJSONStreams() []goldenNDJSONFixture {
	return []goldenNDJSONFixture{{
		ID:   "pulse_subscribe",
		Cmd:  opapi.PulseSubscribe,
		Note: "an open-ended stream: the Go SDK's own suite covers board.posted delivery (TestWatchMail_*)",
	}}
}

func goldenNDJSONCall(t *testing.T, s *Server, req Request) []string {
	t.Helper()
	client, server := net.Pipe()
	defer client.Close()
	done := make(chan struct{})
	go func() { defer close(done); s.handleConn(context.Background(), server) }()
	_ = client.SetDeadline(time.Now().Add(10 * time.Second))
	raw, err := json.Marshal(req)
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	if _, err := client.Write(append(raw, '\n')); err != nil {
		t.Fatalf("write request: %v", err)
	}
	var lines []string
	reader := bufio.NewReader(client)
	for {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			lines = append(lines, strings.TrimRight(string(line), "\n"))
		}
		if err != nil {
			break
		}
		var resp Response
		if err := json.Unmarshal(line, &resp); err != nil {
			t.Fatalf("parse response: %v", err)
		}
		if resp.Type != RespEvent {
			break
		}
	}
	_ = client.Close()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("handleConn did not return")
	}
	if len(lines) == 0 {
		t.Fatalf("no response lines for %s", req.Cmd)
	}
	return lines
}

var (
	goldenSeqRe     = regexp.MustCompile(`"seq":(\d+)`)
	goldenTSRe      = regexp.MustCompile(`"ts_unix_ms":\d+`)
	goldenHashRe    = regexp.MustCompile(`"(prev_hash|hash)":"([0-9a-f]{64})"`)
	goldenEventIDRe = regexp.MustCompile(`"event":\{"id":"[^"]+"`)
)

func goldenNormalizeLine(line string, hashes map[string]string) string {
	if m := goldenSeqRe.FindStringSubmatch(line); m != nil {
		seq, _ := strconv.ParseInt(m[1], 10, 64)
		ts := `"ts_unix_ms":` + strconv.FormatInt(1700000000000+seq, 10)
		line = goldenTSRe.ReplaceAllString(line, ts)
		line = goldenEventIDRe.ReplaceAllString(line, `"event":{"id":"evt-golden-`+m[1]+`"`)
	}
	line = goldenHashRe.ReplaceAllStringFunc(line, func(match string) string {
		parts := goldenHashRe.FindStringSubmatch(match)
		name, ok := hashes[parts[2]]
		if !ok {
			name = fmt.Sprintf("golden-hash-%d", len(hashes))
			hashes[parts[2]] = name
		}
		return `"` + parts[1] + `":"` + name + `"`
	})
	return line
}

func goldenNormalize(lines []string, replacements map[string]string, kind string) []byte {
	hashes := map[string]string{}
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		for from, to := range replacements {
			line = strings.ReplaceAll(line, from, to)
		}
		switch kind {
		case "run":
			line = goldenNormalizeLine(line, hashes)
		case "board_send":
			line = goldenTSRe.ReplaceAllString(line, `"ts_unix_ms":1700000000002`)
		case "runs_list":
			line = regexp.MustCompile(`"started_unix_ms":\d+`).ReplaceAllString(line, `"started_unix_ms":1700000000000`)
			line = regexp.MustCompile(`"completed_unix_ms":\d+`).ReplaceAllString(line, `"completed_unix_ms":1700000000003`)
			line = regexp.MustCompile(`"duration_ms":\d+`).ReplaceAllString(line, `"duration_ms":3`)
		case "approvals":
			line = regexp.MustCompile(`"created_unix":\d+`).ReplaceAllString(line, `"created_unix":1700000000`)
			line = regexp.MustCompile(`"timeout_unix":\d+`).ReplaceAllString(line, `"timeout_unix":1700000300`)
		}
		out = append(out, line)
	}
	return []byte(strings.Join(out, "\n") + "\n")
}

func goldenNDJSONRecord(t *testing.T) (map[string][]byte, []goldenNDJSONFixture) {
	t.Helper()
	dir := t.TempDir()
	k, err := runtime.Open(runtime.Config{BaseDir: dir, Provider: mock.New(mock.FinalText("golden answer"))})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { k.Close() })
	store, err := board.Open(filepath.Join(dir, "board"))
	if err != nil {
		t.Fatal(err)
	}
	m1, err := store.Send(board.Message{Topic: "dm", From: "agent-a", To: "agent-b", Text: "first message"}, 1700000000000)
	if err != nil {
		t.Fatal(err)
	}
	m2, err := store.Send(board.Message{Topic: "status", From: "agent-a", To: "*", Text: "announcement"}, 1700000000001)
	if err != nil {
		t.Fatal(err)
	}
	s := NewServerWithDeps(binding.ScopeFromKernel(k, dir), Deps{Board: store, BoardNotify: func(board.Message, string) {}})
	s.token = "golden-token"

	outcome := make(chan approval.Outcome, 1)
	go func() {
		outcome <- k.Approvals().Submit(context.Background(), approval.SubmitSpec{
			Capability: "shell.exec", ToolName: "shell", CorrelationID: "corr-golden",
			Reason: "needs the operator", Actor: "agent-a", Input: "ls",
		})
	}()
	for k.Approvals().PendingCount() != 1 {
		time.Sleep(time.Millisecond)
	}
	apID := k.Approvals().Pending()[0].ID
	t.Cleanup(func() { <-outcome })

	bodies := map[string][]byte{}
	var fixtures []goldenNDJSONFixture
	rawByID := map[string][]string{}
	for _, c := range goldenNDJSONCases() {
		args := c.args
		if c.id == "board_ack" || c.id == "board_replies" || c.id == "board_get" {
			args = map[string]any{"id": m1.ID, "by": "agent-b", "limit": 5}
			if c.id == "board_get" {
				args = map[string]any{"id": m1.ID}
			}
			if c.id == "board_ack" {
				args = map[string]any{"id": m1.ID, "by": "agent-b"}
			}
		}
		if c.id == "decide" {
			args = map[string]any{"id": apID, "decision": "deny", "reason": "golden no"}
		}
		lines := goldenNDJSONCall(t, s, Request{ID: "golden-" + c.id, Cmd: c.cmd, Token: "golden-token", Args: args})
		rawByID[c.id] = lines
		fixtures = append(fixtures, goldenNDJSONFixture{
			ID:      c.id,
			Cmd:     c.cmd,
			Request: c.args,
			File:    c.id + ".ndjson",
		})
	}

	replacements := map[string]string{m1.ID: "m-1", m2.ID: "m-2", apID: "ap-golden"}
	var sentID, runCorr string
	for _, line := range rawByID["board_send"] {
		var resp Response
		if json.Unmarshal([]byte(line), &resp) == nil {
			if sent, ok := resp.Result["sent"].(map[string]any); ok {
				sentID, _ = sent["id"].(string)
			}
		}
	}
	if sentID != "" {
		replacements[sentID] = "m-3"
	}
	for _, line := range rawByID["run"] {
		var resp Response
		if json.Unmarshal([]byte(line), &resp) == nil && resp.Result != nil {
			runCorr, _ = resp.Result["correlation_id"].(string)
		}
	}
	if suffix := strings.TrimPrefix(runCorr, "run-"); suffix != "" && suffix != runCorr {
		replacements[suffix] = "golden"
	}
	for _, c := range goldenNDJSONCases() {
		bodies[c.id] = goldenNormalize(rawByID[c.id], replacements, c.kind)
	}
	sort.Slice(fixtures, func(i, j int) bool { return fixtures[i].ID < fixtures[j].ID })
	return bodies, fixtures
}

func goldenNDJSONManifestBytes(fixtures []goldenNDJSONFixture) []byte {
	all := append([]goldenNDJSONFixture(nil), fixtures...)
	all = append(all, goldenNDJSONStreams()...)
	sort.Slice(all, func(i, j int) bool { return all[i].ID < all[j].ID })
	out, err := json.MarshalIndent(goldenNDJSONManifest{Note: goldenNDJSONManifestNote, Fixtures: all}, "", "  ")
	if err != nil {
		panic(err)
	}
	return append(out, '\n')
}

func TestTheGoldenNDJSONFixturesAreInSync(t *testing.T) {
	bodies, fixtures := goldenNDJSONRecord(t)
	have, err := os.ReadFile(filepath.Join(goldenNDJSONDir, "manifest.json"))
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	if string(have) != string(goldenNDJSONManifestBytes(fixtures)) {
		t.Errorf("sdk/fixtures/controlplane/manifest.json is stale — regenerate the golden NDJSON fixtures")
	}
	for id, body := range bodies {
		name := id + ".ndjson"
		have, err := os.ReadFile(filepath.Join(goldenNDJSONDir, name))
		if err != nil {
			t.Errorf("read %s: %v", name, err)
			continue
		}
		if string(have) != string(body) {
			t.Errorf("sdk/fixtures/controlplane/%s is stale — regenerate the golden NDJSON fixtures", name)
		}
	}
}

func TestUpdateTheGoldenNDJSONFixtures(t *testing.T) {
	if os.Getenv("AGEZT_UPDATE_GOLDEN") != "1" {
		t.Skip("set AGEZT_UPDATE_GOLDEN=1 to rewrite the golden NDJSON fixtures")
	}
	bodies, fixtures := goldenNDJSONRecord(t)
	if err := os.MkdirAll(goldenNDJSONDir, 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", goldenNDJSONDir, err)
	}
	if err := os.WriteFile(filepath.Join(goldenNDJSONDir, "manifest.json"), goldenNDJSONManifestBytes(fixtures), 0o644); err != nil {
		t.Fatalf("write manifest: %v", err)
	}
	for id, body := range bodies {
		name := id + ".ndjson"
		if err := os.WriteFile(filepath.Join(goldenNDJSONDir, name), body, 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
		t.Log("wrote sdk/fixtures/controlplane/" + name)
	}
	t.Log("wrote sdk/fixtures/controlplane/manifest.json")
}
