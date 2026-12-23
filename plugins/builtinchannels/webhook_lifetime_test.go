// SPDX-License-Identifier: MIT

package builtinchannels

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// A run must not live in the webhook request that started it: the platform
// hangs up after a few seconds, and the run was cancelled with it.
func TestNoChannelRunsInsideItsWebhookRequest(t *testing.T) {
	// The generic webhook answers in the response, by contract.
	exempt := map[string]bool{"webhook": true}
	tied := regexp.MustCompile(`(dispatch|process|handleInbound|andler)\(r\.Context\(\)`)
	files := 0
	err := filepath.WalkDir("../channels", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		files++
		if m := tied.Find(src); m != nil && !exempt[filepath.Base(filepath.Dir(path))] {
			t.Errorf("%s: %s…) ends when the platform hangs up; use channel.Dispatcher", path, m)
		}
		return nil
	})
	if err != nil || files < 30 {
		t.Fatalf("read %d files, err %v", files, err)
	}
}

// ConversationHistory finds a reply by channel, chat and the question it
// answers. A channel that leaves one of them out forgets what it said.
func TestEveryChannelJournalsItsRepliesForTheConversation(t *testing.T) {
	outboundOnly := map[string]bool{"push": true, "teams": true, "homeassistant": true}
	paths, err := filepath.Glob("../channels/*/*.go")
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, path := range paths {
		src, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if strings.HasSuffix(path, "_test.go") || outboundOnly[filepath.Base(filepath.Dir(path))] {
			continue
		}
		for _, fn := range strings.Split(string(src), "\nfunc ")[1:] {
			if !strings.Contains(fn, "event.KindChannelOutbound") || strings.Contains(fn, `"channel.error.`) {
				continue
			}
			seen++
			for _, field := range []string{`"channel_kind"`, `"channel_id"`, "corr"} {
				if !strings.Contains(fn, field) {
					t.Errorf("%s journals a sent message without %s", path, field)
				}
			}
		}
	}
	if seen < 20 {
		t.Errorf("found only %d channels that journal what they send", seen)
	}
}
