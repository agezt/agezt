// SPDX-License-Identifier: MIT

//go:build windows

package sandbox

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
)

// createNoWindow gives the child a console without a window: a daemon that runs in the
// background would otherwise make one appear.
const createNoWindow = 0x08000000

// OwnTree starts cmd so that KillTree also ends the programs it starts. Call it before Start.
func OwnTree(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= createNoWindow
}

// KillLeftovers does nothing here: the programs that a command started are found by it, and it
// is gone.
func KillLeftovers(*exec.Cmd) {}

// KillTree ends a started command and every program it started.
func KillTree(cmd *exec.Cmd) {
	// taskkill finds the children by their parent, so it goes first.
	kill := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "taskkill.exe"),
		"/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
	kill.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
	_ = kill.Run()
	_ = cmd.Process.Kill()
}
