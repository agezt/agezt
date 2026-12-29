// SPDX-License-Identifier: MIT

//go:build !windows

package atomicfile

// isBusy: outside Windows an open file can be replaced and read, so a refusal
// is a real one.
func isBusy(error) bool { return false }

func allowReplace(string) {}
