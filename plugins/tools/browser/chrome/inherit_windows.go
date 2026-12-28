// SPDX-License-Identifier: MIT

package chrome

import (
	"fmt"
	"os"
	"os/exec"
	"syscall"
)

// inherit hands the ends of the pipes to the browser and returns how to tell it.
func inherit(cmd *exec.Cmd, in, out *os.File) []string {
	handles := []syscall.Handle{syscall.Handle(in.Fd()), syscall.Handle(out.Fd())}
	for _, h := range handles {
		_ = syscall.SetHandleInformation(h, syscall.HANDLE_FLAG_INHERIT, syscall.HANDLE_FLAG_INHERIT)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{AdditionalInheritedHandles: handles}
	return []string{fmt.Sprintf("--remote-debugging-io-pipes=%d,%d", handles[0], handles[1])}
}
