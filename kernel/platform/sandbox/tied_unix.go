// SPDX-License-Identifier: MIT

//go:build unix

package sandbox

import (
	"os/exec"
	"runtime"
)

// StartTied starts cmd so that neither it nor a program it starts outlives this one. If this
// one is killed, that holds on Linux for cmd itself, and elsewhere not at all. end, to be
// called after Wait, ends what cmd left running.
func StartTied(cmd *exec.Cmd) (end func(), err error) {
	OwnTree(cmd)
	endWithParent(cmd)
	started, done := make(chan error), make(chan struct{})
	go func() {
		// Linux takes the end of the thread that started it for the end of the parent.
		// The thread is not given back, so it ends with this function.
		runtime.LockOSThread()
		started <- cmd.Start()
		<-done
	}()
	if err := <-started; err != nil {
		close(done)
		return nil, err
	}
	return func() {
		KillLeftovers(cmd)
		close(done)
	}, nil
}
