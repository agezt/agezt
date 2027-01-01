// SPDX-License-Identifier: MIT

package atomicfile

import (
	"math/rand/v2"
	"os"
	"time"
)

// busyFor is how long a write or a read waits for a file that another program
// has open. A reader, an antivirus scanner or an indexer lets go within
// milliseconds; two seconds is what Go's own command waits.
const busyFor = 2 * time.Second

// whileBusy calls f until it no longer fails because somebody has the file
// open, at most for busyFor. Such a refusal exists on Windows only; elsewhere
// f is called once.
func whileBusy(f func() error) error {
	var deadline time.Time
	pause := time.Millisecond
	for {
		err := f()
		if err == nil || !isBusy(err) {
			return err
		}
		if deadline.IsZero() {
			deadline = time.Now().Add(busyFor)
		} else if time.Now().Add(pause).After(deadline) {
			return err
		}
		time.Sleep(pause)
		// Grow by a random part, so that two programs do not keep meeting.
		pause = min(pause+rand.N(pause), 10*time.Millisecond)
	}
}

// ReadFile is os.ReadFile for a file that WriteFile replaces: on Windows it
// waits for the moment in which the replacement keeps readers out, instead of
// reporting it as an error. A file that is not there is reported at once.
func ReadFile(path string) ([]byte, error) {
	var data []byte
	err := whileBusy(func() (err error) {
		data, err = os.ReadFile(path)
		return err
	})
	return data, err
}

// Remove is os.Remove for a file that another program may have open at the moment, such as
// a scanner that looks at every new file. On Windows it waits until that lets go.
func Remove(path string) error {
	return whileBusy(func() error { return os.Remove(path) })
}
