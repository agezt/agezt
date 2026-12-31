// SPDX-License-Identifier: MIT

//go:build unix

package sandbox

import (
	"os/exec"
	"syscall"
)

// OwnTree starts cmd so that KillTree also ends the programs it starts. Call it before Start.
func OwnTree(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
}

// KillLeftovers ends what a command left running that was started with OwnTree and has just
// ended. Later its number may belong to another program.
func KillLeftovers(cmd *exec.Cmd) { _ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }

// KillTree ends a started command and every program it started.
func KillTree(cmd *exec.Cmd) {
	// A negative number names the process group.
	if err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); err != nil {
		_ = cmd.Process.Kill()
	}
}
