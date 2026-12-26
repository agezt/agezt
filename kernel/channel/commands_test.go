// SPDX-License-Identifier: MIT

package channel

import (
	"strings"
	"testing"
)

func TestCommandsStandAlone(t *testing.T) {
	for text, want := range map[string]bool{"/new": true, " /NEW ": true, "/new@my_bot": true, "/newer": false, "new": false, "/new idea": false, "": false} {
		if got := IsCommand(text, "new"); got != want {
			t.Errorf("%q: %v", text, got)
		}
	}
	for _, text := range []string{"/start", "/help", "/new", "/stop"} {
		if reply, ok := AnswerCommand(text); !ok || reply == "" {
			t.Errorf("%s has no answer", text)
		}
	}
	if _, ok := AnswerCommand("/etc/passwd is a file"); ok {
		t.Error("an ordinary message is taken for a command")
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
