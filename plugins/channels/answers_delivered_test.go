// SPDX-License-Identifier: MIT

package channels_test

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// A channel that asks the agent must send its answer with channel.Deliver: the error of
// a plain send used to be dropped, and with it the answer.
func TestAnswersAreDelivered(t *testing.T) {
	asks := regexp.MustCompile(`c\.(cfg\.)?[hH]andler\(`)
	dirs, err := filepath.Glob("*")
	if err != nil {
		t.Fatal(err)
	}
	checked := 0
	for _, dir := range dirs {
		files, _ := filepath.Glob(filepath.Join(dir, "*.go"))
		var src strings.Builder
		for _, f := range files {
			if strings.HasSuffix(f, "_test.go") {
				continue
			}
			raw, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			src.Write(raw)
		}
		if !asks.MatchString(src.String()) || dir == "webhook" { // it answers in the response
			continue
		}
		checked++
		if !strings.Contains(src.String(), "channel.Deliver(") {
			t.Errorf("%s asks the agent but does not use channel.Deliver for the answer", dir)
		}
		// Deliver knows the account by the context of Start.
		if !strings.Contains(src.String(), "channel.StartWork(ctx, ") && !strings.Contains(src.String(), "c.baseCtx = ctx") && dir != "telegram" {
			t.Errorf("%s does not handle messages with the context of Start", dir)
		}
		// Services limit how fast one may write, and a lost part of an answer is lost.
		if dir != "telegram" && dir != "matrix" && strings.Contains(src.String(), "netout.OperatorClient(") {
			t.Errorf("%s does not wait when its service says that it writes too fast: use netout.ChannelClient", dir)
		}
	}
	if checked < 20 {
		t.Errorf("only %d channels were looked at", checked)
	}
}
