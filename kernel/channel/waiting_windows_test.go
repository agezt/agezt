// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"os"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// A scanner that reads the new file keeps it from being removed. The message must not be
// worked on again because of that.
func TestWaiting_AMessageThatIsReadElsewhereIsStillForgotten(t *testing.T) {
	for name, held := range map[string]time.Duration{"for a moment": 200 * time.Millisecond, "for long": 3 * time.Second} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := &desk{t: t, dir: t.TempDir()}
			released := make(chan struct{})
			done := make(chan struct{}, 2)
			a.work = func(ctx context.Context, _ string) {
				name, err := windows.UTF16PtrFromString(a.files(".json")[0])
				if err != nil {
					t.Error(err)
					return
				}
				h, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
				if err != nil {
					t.Error(err)
					return
				}
				time.AfterFunc(held, func() { _ = windows.CloseHandle(h); close(released) })
				HandedOver(ctx)
				done <- struct{}{}
			}
			a.start()
			a.d.Do(t.Context(), a.job(note{"ann", "open the door"}))
			<-done
			a.stop()
			<-released
			a.start()
			time.Sleep(50 * time.Millisecond)
			a.stop()
			if len(a.did) != 0 || len(a.files("")) != 0 || len(a.told) != 0 {
				entries, _ := os.ReadDir(a.dir)
				t.Errorf("did %q again, %v, told %q", a.did, entries, a.told)
			}
		})
	}
}
