// SPDX-License-Identifier: MIT

//go:build windows

package sandbox

import (
	"os/exec"
	"unsafe"

	"golang.org/x/sys/windows"
)

// StartTied starts cmd so that neither it nor a program it starts outlives this one, also
// when this one is killed. end, to be called after Wait, ends what cmd left running.
func StartTied(cmd *exec.Cmd) (end func(), err error) {
	OwnTree(cmd)
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	// Windows closes the job when its only handle goes, and this process holds it.
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return func() {}, nil
	}
	limits := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	_, _ = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits)))
	if p, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid)); err == nil {
		_ = windows.AssignProcessToJobObject(job, p)
		_ = windows.CloseHandle(p)
	}
	return func() { _ = windows.CloseHandle(job) }, nil
}
