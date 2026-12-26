// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestCommandsStandAlone(t *testing.T) {
	for text, want := range map[string]string{"/new": "new", " /NEW ": "new", "!stop": "stop", "/new@my_bot": "new", "/start": "help", "/help": "help",
		"/newer": "", "new": "", "/new idea": "", "": "", "/": "", "!": "", "/etc/passwd is a file": ""} {
		if got := Command(text); got != want {
			t.Errorf("%q: %q, want %q", text, got, want)
		}
	}
	if help := CommandHelp("slack", false); !strings.Contains(help, "!new") || strings.Contains(help, "stop") {
		t.Errorf("%s", help)
	}
	if help := CommandHelp("telegram", true); !strings.Contains(help, "/stop") {
		t.Errorf("%s", help)
	}
}

// /stop is read while the chat is busy with what it stops.
func TestStopDoesNotWaitForItsTurn(t *testing.T) {
	var d Dispatcher
	ctx, cancel := context.WithCancel(t.Context())
	wait := d.Start(ctx)
	defer func() { cancel(); wait() }()
	working, stopped := make(chan struct{}), make(chan struct{})
	d.Do(ctx, Job{Key: "a", Known: true, Text: "work", Run: func(context.Context) { close(working); <-stopped }})
	<-working
	d.Do(ctx, Job{Key: "a", Known: true, Text: "/stop", Run: func(context.Context) { close(stopped) }})
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("/stop waits behind the work")
	}
}

func TestStarMarks(t *testing.T) {
	in := "# Result\n**Two** files, `a**b**c`, ~~old~~ [site](https://x.test/a)\n- one_two\n* three\n2**3 and x ** y\n```\n**raw** # x\n- y\n```\n## **Next**"
	want := "*Result*\n*Two* files, `a**b**c`, ~old~ site (https://x.test/a)\n• one_two\n• three\n2**3 and x ** y\n```\n**raw** # x\n- y\n```\n*Next*"
	if got := StarMarks(in, PlainLink); got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
	if got := StarMarks(strings.Repeat("**a** ", 50), PlainLink); len(got) > 300 {
		t.Errorf("it grew to %d", len(got))
	}
}
