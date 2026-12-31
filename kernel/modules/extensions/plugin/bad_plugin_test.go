// SPDX-License-Identifier: MIT

package plugin

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// TestBadPlugin is the plugin of the tests below when the test binary runs as a child.
func TestBadPlugin(t *testing.T) {
	how := os.Getenv("BAD_PLUGIN")
	if how == "" {
		t.Skip("only as a child")
	}
	answer := func(id string, result any) {
		raw, _ := json.Marshal(map[string]any{"id": id, "result": result})
		fmt.Println(string(raw))
	}
	in := bufio.NewReader(os.Stdin)
	for {
		line, err := in.ReadString('\n')
		if err != nil {
			os.Exit(0)
		}
		var req struct {
			ID, Method string
			Params     struct{ Name string }
		}
		_ = json.Unmarshal([]byte(line), &req)
		switch {
		case req.Method == "shutdown":
			os.Exit(0)
		case how == "nostart":
			fmt.Fprintln(os.Stderr, "no license: "+os.Getenv("LICENSE_KEY"))
			os.Exit(1)
		case req.Method == "initialize":
			answer(req.ID, map[string]any{"tools": []map[string]any{
				{"name": "big"}, {"name": "crash", "input_schema": map[string]any{"type": "array"}}, {"name": "last"},
				{"name": "deaf", "input_schema": map[string]any{"type": "object", "properties": nil}}, {"name": " "}, {"name": "error"},
			}})
		case req.Params.Name == "big":
			answer(req.ID, map[string]any{"output": strings.Repeat("ü", toolapi.MaxAnswerBytes)})
		case req.Params.Name == "error":
			raw, _ := json.Marshal(map[string]any{"id": req.ID, "error": strings.Repeat("e", 1<<20)})
			fmt.Println(string(raw))
		case req.Params.Name == "last":
			answer(req.ID, map[string]any{"output": strings.Repeat("x", 60_000)})
			os.Exit(0)
		case req.Params.Name == "crash":
			fmt.Fprintln(os.Stderr, "my own reason, "+os.Getenv("LICENSE_KEY")+os.Getenv("SERVICE_URL"))
			os.Exit(3)
		default: // deaf: it answers no more and reads no more
			time.Sleep(time.Minute)
		}
	}
}

func startBad(t *testing.T, how string, invoke time.Duration) (map[string]toolapi.Tool, *Plugin, error) {
	t.Helper()
	p, err := Spawn(context.Background(), Config{
		Path: os.Args[0], Args: []string{"-test.run=^TestBadPlugin$"}, InvokeTimeout: invoke,
		Env: append(os.Environ(), "BAD_PLUGIN="+how, "LICENSE_KEY=lic-12345", "SERVICE_URL=https://me:hidden@host"),
	})
	if err != nil {
		return nil, nil, err
	}
	t.Cleanup(func() { _ = p.Close() })
	return p.Tools("p."), p, nil
}

func TestToolsOfAPluginFitEveryProvider(t *testing.T) {
	tools, _, err := startBad(t, "yes", 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(tools) != 5 {
		t.Errorf("%d tools, want the five with a name", len(tools))
	}
	for name, tool := range tools {
		if got := string(tool.Definition().InputSchema); got != `{"type":"object"}` {
			t.Errorf("%s: schema %s", name, got)
		}
	}
	res, err := tools["p.big"].Invoke(context.Background(), json.RawMessage(`{}`))
	if err != nil || len(res.Output) > toolapi.MaxAnswerBytes+200 || !strings.Contains(res.Output, "cut here") {
		t.Errorf("%d bytes for the model, %v", len(res.Output), err)
	}
	if res.ObservationTrust != toolapi.ObservationUntrusted {
		t.Error("the answer of a plugin is not marked as text from outside")
	}
}

func TestAPluginThatEndsSaysWhy(t *testing.T) {
	tools, _, err := startBad(t, "yes", 0)
	if err != nil {
		t.Fatal(err)
	}
	res, err := tools["p.error"].Invoke(context.Background(), json.RawMessage(`{}`))
	if err != nil || !res.IsError || res.ObservationTrust != toolapi.ObservationUntrusted || len(res.Output) > toolapi.MaxAnswerBytes+200 {
		t.Errorf("an error of %d bytes, %q, %v", len(res.Output), res.ObservationTrust, err)
	}
	res, err = tools["p.crash"].Invoke(context.Background(), json.RawMessage(`{}`))
	if err != nil || !res.IsError || res.ObservationTrust != toolapi.ObservationUntrusted || !strings.Contains(res.Output, "my own reason") ||
		!strings.Contains(res.Output, "before you repeat it") || strings.Contains(res.Output, "lic-12345") || strings.Contains(res.Output, "hidden") {
		t.Errorf("%+v, %v", res, err)
	}
	if _, _, err := startBad(t, "nostart", 0); err == nil || !strings.Contains(err.Error(), "no license") || strings.Contains(err.Error(), "lic-12345") {
		t.Errorf("%v", err)
	}
}

func TestTheLastAnswerOfAPluginThatEndsArrives(t *testing.T) {
	tools, p, err := startBad(t, "yes", 0)
	if err != nil {
		t.Fatal(err)
	}
	for i := range 5 {
		p.reviveMu.Lock()
		p.revived = time.Time{} // it ends after every call, and that is fine here
		p.reviveMu.Unlock()
		res, err := tools["p.last"].Invoke(context.Background(), json.RawMessage(`{}`))
		if err != nil || len(res.Output) != 60_000 {
			t.Fatalf("call %d: %d bytes, %v", i, len(res.Output), err)
		}
		for p.IsAlive() {
			time.Sleep(5 * time.Millisecond)
		}
	}
}

// A plugin that reads no more kept a long input, and with it the run and the stop of the
// daemon, for ever.
func TestAPluginThatDoesNotReadHoldsNothingUp(t *testing.T) {
	tools, p, err := startBad(t, "yes", 700*time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	call := func(ctx context.Context, name, input string) (time.Duration, error) {
		start := time.Now()
		res, err := tools[name].Invoke(ctx, json.RawMessage(input))
		if res.IsError {
			err = errors.New(res.Output)
		}
		return time.Since(start), err
	}
	if _, err := call(context.Background(), "p.deaf", `{}`); err == nil {
		t.Fatal("it answered")
	}
	long := `{"x":"` + strings.Repeat("y", 1<<20) + `"}`
	if took, err := call(context.Background(), "p.big", long); err == nil || took > 10*time.Second || !strings.Contains(err.Error(), "did not read") {
		t.Fatalf("after %s: %v", took, err)
	}
	for p.IsAlive() {
		time.Sleep(5 * time.Millisecond)
	}
	if _, err := call(context.Background(), "p.big", long); err != nil {
		t.Fatalf("it was not started again: %v", err)
	}
	if _, err := call(context.Background(), "p.deaf", `{}`); err == nil {
		t.Fatal("it answered")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	go func() { _, _ = p.call(context.Background(), MethodInvoke, json.RawMessage(long)) }()
	_, _ = call(ctx, "p.deaf", `{}`)
	start := time.Now()
	_ = p.Close()
	if took := time.Since(start); took > DefaultShutdownGrace+10*time.Second {
		t.Errorf("closing took %s", took)
	}
}

// The time of one run being over ended the plugin, and with it the calls of other runs.
func TestACallThatIsOverDoesNotEndTheCallsOfOthers(t *testing.T) {
	tools, p, err := startBad(t, "yes", 0)
	if err != nil {
		t.Fatal(err)
	}
	over, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	long := json.RawMessage(`{"x":"` + strings.Repeat("y", 1<<20) + `"}`)
	if _, err := tools["p.big"].Invoke(over, long); err == nil {
		t.Fatal("a call without time went through")
	}
	time.Sleep(300 * time.Millisecond) // the end of the process takes a moment to be seen
	if !p.IsAlive() {
		t.Fatal("a call without time ended the plugin")
	}
	busy := make(chan error, 1)
	slow, stop := context.WithCancel(context.Background())
	defer stop()
	go func() {
		_, err := p.Invoke(slow, "deaf", json.RawMessage(`{}`))
		busy <- err
	}()
	end := time.Now().Add(20 * time.Second)
	for taken := 0; taken == 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the other call never started")
		}
		p.mu.Lock()
		taken = len(p.taken)
		p.mu.Unlock()
	}
	short, cancelShort := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancelShort()
	if _, err := tools["p.big"].Invoke(short, long); err == nil {
		t.Fatal("it was read")
	}
	select {
	case err := <-busy:
		t.Fatalf("the other call was ended: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	if !p.IsAlive() {
		t.Fatal("the plugin was ended")
	}
}

func TestLineLogger(t *testing.T) {
	var got []string
	l := &lineLogger{log: func(line string) { got = append(got, line) }}
	for _, part := range []string{"a\r\nb", "c\n\nla", "st"} {
		_, _ = l.Write([]byte(part))
	}
	l.flush()
	if strings.Join(got, "|") != "a|bc||last" {
		t.Errorf("%q", got)
	}
}

// The error of a run whose time is over is not marked as text from outside.
func TestTheLastWordsStayOutOfAnUnmarkedError(t *testing.T) {
	tools, p, err := startBad(t, "yes", 0)
	if err != nil {
		t.Fatal(err)
	}
	p.mu.Lock()
	ended := p.waitDone
	p.waitDone = make(chan struct{}) // its output does not end, as when it left a program behind
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.waitDone = ended
		p.mu.Unlock()
	}()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() {
		<-ended
		cancel()
	}()
	res, err := tools["p.crash"].Invoke(ctx, json.RawMessage(`{}`))
	if !errors.Is(err, context.Canceled) || strings.Contains(err.Error(), "my own reason") {
		t.Errorf("%+v, %v", res, err)
	}
}

func TestADroppedCallIsNeverAnEmptyAnswer(t *testing.T) {
	ch := make(chan *Response, 1)
	p := &Plugin{pending: map[string]chan *Response{"q": ch}}
	p.dropPending(nil)
	if resp := <-ch; resp == nil || resp.gone == nil {
		t.Errorf("%+v", resp)
	}
}

func TestACallbackIsAnsweredToTheChildThatAsked(t *testing.T) {
	var asked, next bytes.Buffer
	p := &Plugin{stdin: closer{&next}, cbSem: make(chan struct{}, 1)}
	p.cbSem <- struct{}{}
	p.handleCallback(inboundFrame{ID: "c1", Method: MethodHostInvoke, from: &asked})
	if asked.Len() == 0 || next.Len() != 0 {
		t.Errorf("the one that asked got %q, the one started after it %q", &asked, &next)
	}
}

func TestCallsThatOnlyWaitDoNotKeepADeafPlugin(t *testing.T) {
	tools, p, err := startBad(t, "yes", 0)
	if err != nil {
		t.Fatal(err)
	}
	gone, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	_, _ = tools["p.deaf"].Invoke(gone, json.RawMessage(`{}`))
	long := json.RawMessage(`{"x":"` + strings.Repeat("y", 1<<20) + `"}`)
	waits, stop := context.WithCancel(context.Background())
	defer stop()
	go func() { _, _ = p.Invoke(waits, "big", long) }()
	time.Sleep(100 * time.Millisecond)
	short, cancelShort := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancelShort()
	_, _ = tools["p.big"].Invoke(short, long)
	for end := time.Now().Add(15 * time.Second); p.IsAlive(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("it is kept for a call that it never read")
		}
	}
}

type closer struct{ io.Writer }

func (closer) Close() error { return nil }
