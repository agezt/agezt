// SPDX-License-Identifier: MIT

package chrome

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

// Find returns the program of an installed browser, or "".
func Find() string {
	return find(runtime.GOOS, os.Getenv, func(p string) bool {
		st, err := os.Stat(p)
		return err == nil && !st.IsDir()
	}, func(name string) string {
		p, _ := exec.LookPath(name)
		return p
	})
}

func find(goos string, env func(string) string, exists func(string) bool, look func(string) string) string {
	var files, names []string
	switch goos {
	case "windows":
		for _, rel := range []string{`Google\Chrome\Application\chrome.exe`, `Microsoft\Edge\Application\msedge.exe`, `Chromium\Application\chrome.exe`, `BraveSoftware\Brave-Browser\Application\brave.exe`} {
			for _, base := range []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"} {
				if dir := env(base); dir != "" {
					files = append(files, dir+`\`+rel)
				}
			}
		}
	case "darwin":
		for _, app := range []string{"Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"} {
			rel := "Applications/" + app + ".app/Contents/MacOS/" + app
			files = append(files, "/"+rel)
			if home := env("HOME"); home != "" {
				files = append(files, filepath.ToSlash(filepath.Join(home, rel)))
			}
		}
	default:
		names = []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser"}
	}
	for _, f := range files {
		if exists(f) {
			return f
		}
	}
	for _, n := range names {
		if p := look(n); p != "" {
			return p
		}
	}
	return ""
}
