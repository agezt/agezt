// SPDX-License-Identifier: MIT

package channel

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"

	"github.com/agezt/agezt/internal/atomicfile"
)

// A service forgets a message once it was taken. Each message is therefore kept as a
// file from then until its run starts, which has a ticket of its own, or until the work
// on it ended without one. What is left when an account starts was not worked on.

// maxTries is how often a message that was being prepared when AGEZT went down is tried
// again: it may be why.
const maxTries = 3

// Gate returns when the next message of a conversation of account may be started, or with
// an error when ctx ended first. key is its Job.Key; left says that the message waited
// when AGEZT stopped.
type Gate func(ctx context.Context, account, key string, left bool) error

type waitingCtxKey struct{}

type waitingRoom struct {
	dir  string
	gate Gate
}

// WithWaiting makes the accounts started with ctx keep their waiting messages below dir,
// and ask gate, which may be nil, before they start one.
func WithWaiting(ctx context.Context, dir string, gate Gate) context.Context {
	return context.WithValue(ctx, waitingCtxKey{}, waitingRoom{dir, gate})
}

// Waiting keeps the messages of one account that wait for their turn. A nil one keeps
// nothing.
type Waiting struct {
	dir, account string
	gate         Gate
}

// WaitingOf is where the account that is started with ctx keeps its messages, or nil.
func WaitingOf(ctx context.Context) *Waiting {
	room, _ := ctx.Value(waitingCtxKey{}).(waitingRoom)
	account, _ := ctx.Value(attemptsCtxKey{}).(string)
	if room.dir == "" || account == "" {
		return nil
	}
	return &Waiting{dir: filepath.Join(room.dir, url.QueryEscape(account)), account: account, gate: room.gate}
}

// Kept is one message that waits. A nil one is a message that is not kept.
type Kept struct {
	// Message is the message as the channel wrote it down.
	Message json.RawMessage
	// At is when it arrived.
	At time.Time

	path  string
	tries int
	begun bool
	left  bool // over from an earlier start
	gone  atomic.Bool
	of    *Waiting
}

type keptFile struct {
	At      time.Time       `json:"at"`
	Tries   int             `json:"tries,omitempty"`
	Begun   bool            `json:"begun,omitempty"`
	Message json.RawMessage `json:"message"`
}

// doneMark ends the name of an empty file beside a message that is done, but that somebody
// else had open when it was to be removed.
const doneMark = ".done"

var keptSeq atomic.Uint32

// Keep writes message down. When that fails the message is worked on all the same, and
// only a restart can lose it.
func (w *Waiting) Keep(message any) *Kept {
	if w == nil {
		return nil
	}
	raw, err := json.Marshal(message)
	if err == nil {
		err = os.MkdirAll(w.dir, 0o700)
	}
	now := time.Now()
	k := &Kept{Message: raw, At: now, of: w,
		path: filepath.Join(w.dir, fmt.Sprintf("%020d-%010d.json", now.UnixNano(), keptSeq.Add(1)))}
	if err == nil {
		err = k.write()
	}
	if err != nil {
		tellOf(w.account)("a message could not be kept for the case of a restart: "+plainReason(err), "")
		return nil
	}
	return k
}

func (k *Kept) write() error {
	raw, err := json.Marshal(keptFile{At: k.At, Tries: k.tries, Begun: k.begun, Message: k.Message})
	if err != nil {
		return err
	}
	return atomicfile.WriteFile(k.path, raw, 0o600)
}

// Left lists what an earlier start left over, the oldest first. A file that cannot be
// read is set aside, and said so.
func (w *Waiting) Left() []*Kept {
	if w == nil {
		return nil
	}
	entries, err := os.ReadDir(w.dir) // by name, and so by time
	if err != nil && !os.IsNotExist(err) {
		tellOf(w.account)("messages that waited at the last stop cannot be read: "+plainReason(err), "")
	}
	var left []*Kept
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		k := &Kept{path: filepath.Join(w.dir, e.Name()), left: true, of: w}
		if _, err := os.Stat(k.path + doneMark); err == nil {
			if os.Remove(k.path) == nil {
				_ = os.Remove(k.path + doneMark)
			}
			continue
		}
		var f keptFile
		raw, err := atomicfile.ReadFile(k.path)
		if err == nil {
			err = json.Unmarshal(raw, &f)
		}
		if err == nil && len(f.Message) == 0 {
			err = fmt.Errorf("there is no message in it")
		}
		k.Message, k.At, k.tries, k.begun = f.Message, f.At, f.Tries, f.Begun
		if err != nil {
			k.SetAside(err)
			continue
		}
		left = append(left, k)
	}
	return left
}

// SetAside keeps a message that cannot be read, or not be worked on, out of the way.
func (k *Kept) SetAside(why error) {
	if k == nil || k.gone.Swap(true) {
		return
	}
	aside := k.path + ".damaged"
	if err := os.Rename(k.path, aside); err != nil {
		aside = k.path
	}
	tellOf(k.of.account)("a message that waited at the last stop was not answered ("+plainReason(why)+"); it is in "+aside, "")
}

// Drop forgets the message: it was refused, or the work on it is done.
func (k *Kept) Drop() {
	if k == nil || k.gone.Swap(true) {
		return
	}
	err := atomicfile.Remove(k.path)
	if err != nil && !os.IsNotExist(err) && atomicfile.WriteFile(k.path+doneMark, nil, 0o600) != nil {
		tellOf(k.of.account)("a message that is done would be worked on again after a restart, because "+k.path+" cannot be removed: "+plainReason(err), "")
	}
}

type keptCtxKey struct{}

// Work does the work on the message, which belongs to the conversation key, once it may
// start. It stays kept if ctx ends before that was done or handed over.
func (k *Kept) Work(ctx context.Context, key string, work func(context.Context)) {
	if k == nil {
		work(ctx)
		return
	}
	if k.of.gate != nil && k.of.gate(ctx, k.of.account, key, k.left) != nil || ctx.Err() != nil {
		return
	}
	if k.left {
		if k.tries >= maxTries {
			k.SetAside(fmt.Errorf("AGEZT went down %d times while it was prepared", k.tries))
			return
		}
		k.tries++
		k.rewrite()
	}
	defer func() {
		switch {
		case ctx.Err() == nil: // also when it panicked
			k.Drop()
		case k.left && !k.gone.Load(): // an ordinary stop: the message is not to blame
			k.tries--
			k.rewrite()
		}
	}()
	work(context.WithValue(ctx, keptCtxKey{}, k))
}

// Pause says that the work on the message of ctx stands still, although nothing is wrong
// with it: if AGEZT ends now, that does not count as a try. goOn takes that back.
func Pause(ctx context.Context) (goOn func()) {
	k := keptOf(ctx)
	if k == nil || !k.left || k.gone.Load() {
		return func() {}
	}
	k.tries--
	k.rewrite()
	return func() {
		k.tries++
		k.rewrite()
	}
}

func (k *Kept) rewrite() {
	if err := k.write(); err != nil {
		tellOf(k.of.account)("a waiting message cannot be marked: "+plainReason(err), "")
	}
}

func keptOf(ctx context.Context) *Kept {
	k, _ := ctx.Value(keptCtxKey{}).(*Kept)
	return k
}

// HandedOver says that something else now makes sure that the message of ctx is worked
// on, also after a restart.
func HandedOver(ctx context.Context) { keptOf(ctx).Drop() }

// StillKept says whether the message of ctx would be worked on after a restart.
func StillKept(ctx context.Context) bool {
	k := keptOf(ctx)
	return k != nil && !k.gone.Load()
}

// Begun says whether the work on the message of ctx was begun before AGEZT stopped, as
// Begin noted it. The channel then finds its own traces of it, and must not take them for
// those of another copy.
func Begun(ctx context.Context) bool {
	k := keptOf(ctx)
	return k != nil && k.begun
}

// Begin notes that from now on there are traces of the message of ctx.
func Begin(ctx context.Context) {
	if k := keptOf(ctx); k != nil && !k.begun && !k.gone.Load() {
		k.begun = true
		k.rewrite()
	}
}

// LeftSince is when the message of ctx arrived, if it did so before AGEZT was started.
func LeftSince(ctx context.Context) (at time.Time, left bool) {
	if k := keptOf(ctx); k != nil && k.left {
		return k.At, true
	}
	return time.Time{}, false
}

// StartWork starts d for a channel whose messages are of type M, and first takes up those
// that waited when AGEZT stopped. job must set Job.Message to the message.
func StartWork[M any](ctx context.Context, d *Dispatcher, job func(M) Job) (wait func()) {
	room := WaitingOf(ctx)
	var left []Job
	for _, k := range room.Left() {
		var m M
		if err := json.Unmarshal(k.Message, &m); err != nil {
			k.SetAside(err)
			continue
		}
		j := job(m)
		j.kept = k
		left = append(left, j)
	}
	return d.start(ctx, room, left)
}

// SweepWaiting removes what has waited below dir for longer than age: the account it was
// for is gone.
func SweepWaiting(dir string, age time.Duration) {
	files, _ := filepath.Glob(filepath.Join(dir, "*", "*.json*"))
	for _, f := range files {
		if info, err := os.Stat(f); err == nil && time.Since(info.ModTime()) > age {
			_ = os.Remove(f)
			_ = os.Remove(filepath.Dir(f)) // if it was the last one
		}
	}
}

// Queued reports a message that may have to wait. An answer to an approval and /stop
// never do, and are about what goes on now: after a restart they would be about something
// else.
func Queued(text string) bool { return !urgent(text) }
