// SPDX-License-Identifier: MIT

package edict

import (
	"path"
	"slices"
	"strings"
	"unicode"
)

// Rules that read a command instead of searching it for a text. "rm -rf /" is one
// spelling of many: `rm -fr /`, `rm -r -f ~` and `Remove-Item -Recurse C:\` do the same
// harm. This is a net for accidents. A command that hides what it does (a variable, a
// script, an encoding) passes, so it does not replace asking first or a sandbox.

// wipesSystem reports a command that deletes, or changes the owner or the rights of, a
// whole disk, a system folder or a home folder.
func wipesSystem(input string) bool {
	return anyCommand(input, func(name string, args []string) bool {
		var flags, targets []string
		for _, a := range args {
			if isFlag(name, a) {
				flags = append(flags, strings.ToLower(a))
			} else {
				targets = append(targets, a)
			}
		}
		short := func(letter string) bool { // -r, -fr, but not --force
			return slices.ContainsFunc(flags, func(f string) bool {
				return strings.HasPrefix(f, "-") && !strings.HasPrefix(f, "--") && strings.Contains(f, letter)
			})
		}
		deep := false
		switch name {
		case "rm", "ri", "remove-item", "chmod", "chown":
			deep = short("r") || slices.Contains(flags, "--recursive")
		case "rd", "rmdir", "del", "erase":
			deep = slices.ContainsFunc(flags, func(f string) bool { return strings.Contains(f, "/s") }) || short("r")
		case "find":
			deep = slices.Contains(flags, "-delete") || slices.Contains(flags, "-exec") && slices.Contains(targets, "rm")
			targets = targets[:min(1, len(targets))] // only the first is where it looks
		}
		return deep && slices.ContainsFunc(targets, wholeFolder)
	})
}

// formatsDisk reports the Windows format command for a drive.
func formatsDisk(input string) bool {
	return anyCommand(input, func(name string, args []string) bool {
		return name == "format" && slices.ContainsFunc(args, isDrive)
	})
}

// turnsOff reports a command that shuts down or restarts the computer.
func turnsOff(input string) bool {
	return anyCommand(input, func(name string, args []string) bool {
		switch name {
		case "stop-computer", "restart-computer", "halt":
			return true
		case "shutdown":
			return len(args) > 0 && !slices.ContainsFunc(args, func(a string) bool {
				return slices.Contains([]string{"/a", "-a", "-c", "/?", "--help"}, strings.ToLower(a))
			})
		case "init", "telinit":
			return len(args) > 0 && (args[0] == "0" || args[0] == "6")
		}
		return false
	})
}

func isFlag(name, arg string) bool {
	if strings.HasPrefix(arg, "-") {
		return true
	}
	// Windows: /s, /q. For the commands below a path does not look like that.
	switch name {
	case "rd", "rmdir", "del", "erase":
		return len(arg) >= 2 && arg[0] == '/' && !strings.Contains(arg[1:], `\`) && strings.Trim(strings.ToLower(arg), "/abcdefpqs:-") == ""
	}
	return false
}

func isDrive(p string) bool {
	return len(p) == 2 && p[1] == ':' && unicode.IsLetter(rune(p[0]))
}

var systemFolders = []string{
	"/applications", "/bin", "/boot", "/dev", "/etc", "/home", "/lib", "/lib32", "/lib64", "/library", "/media", "/mnt",
	"/opt", "/proc", "/root", "/run", "/sbin", "/srv", "/sys", "/system", "/users", "/usr", "/var",
	"/windows", "/program files", "/program files (x86)", "/programdata",
}

var homeNames = []string{
	"~", "$home", "${home}", "$env:userprofile", "$env:home", "%userprofile%", "%homepath%", "%homedrive%%homepath%",
	"$env:systemdrive", "%systemdrive%", "$env:systemroot", "%systemroot%", "$env:windir", "%windir%",
}

// wholeFolder reports whether a path is a whole disk, a system folder or a home folder
// itself. What lies deeper, such as a project, is not.
func wholeFolder(p string) bool {
	p = strings.ToLower(strings.ReplaceAll(p, `\`, "/"))
	for { // "/", "/*", "/." and "/.." mean the folder too
		cut := strings.TrimSuffix(strings.TrimSuffix(strings.TrimSuffix(p, "*.*"), "*"), "/.")
		if cut == p {
			break
		}
		p = cut
	}
	if slices.Contains(homeNames, strings.TrimRight(p, "/")) {
		return true
	}
	if len(p) >= 2 && isDrive(p[:2]) { // C:/x is /x on that disk
		p = "/" + p[2:]
	}
	if !strings.HasPrefix(p, "/") {
		return false
	}
	p = path.Clean(p)
	if len(p) == 2 || strings.HasPrefix(p, "/mnt/") && len(p) == len("/mnt/c") { // Git Bash and WSL: /c, /mnt/c
		return true
	}
	parent := path.Dir(p)
	return p == "/" || slices.Contains(systemFolders, p) || parent == "/home" || parent == "/users"
}

// Commands that only start another one.
var starters = []string{
	"sudo", "doas", "env", "nohup", "time", "command", "exec", "nice", "then", "do", "else", "busybox", "start", "call",
	"sh", "bash", "zsh", "dash", "cmd", "powershell", "pwsh",
}

// anyCommand splits a command line and reports whether is holds for one of its commands.
// The name comes in lower case, without its folder and .exe.
func anyCommand(input string, is func(name string, args []string) bool) bool {
	for _, words := range commands(input, 0) {
		for i, w := range words {
			name := strings.ToLower(w[strings.LastIndexAny(w, `/\`)+1:])
			name = strings.TrimSuffix(strings.TrimSuffix(name, ".exe"), ".com")
			if slices.Contains(starters, name) || strings.HasPrefix(w, "-") || i > 0 && strings.HasPrefix(w, "/") && len(w) == 2 || strings.Contains(w, "=") {
				continue
			}
			if is(name, words[i+1:]) {
				return true
			}
			break
		}
	}
	return false
}

// commands splits at ; & | newlines, brackets and backticks, outside of quotes. A quoted
// text stays one word, and is also read as a command line, for `bash -c "..."`.
func commands(input string, depth int) [][]string {
	var out [][]string
	var words []string
	var word strings.Builder
	inWord, quoted := false, false
	var quote rune
	endWord := func() {
		if inWord {
			w := word.String()
			words = append(words, w)
			if quoted && depth < 2 && len(words) > 1 && startsAShell(words[0:len(words)-1]) {
				out = append(out, commands(w, depth+1)...)
			}
		}
		word.Reset()
		inWord, quoted = false, false
	}
	endCommand := func() {
		endWord()
		if len(words) > 0 {
			out = append(out, words)
		}
		words = nil
	}
	for _, r := range input {
		switch {
		case quote != 0:
			if r == quote {
				quote = 0
			} else {
				word.WriteRune(r)
			}
		case r == '"' || r == '\'':
			quote, inWord, quoted = r, true, true
		case strings.ContainsRune(";&|\n\r()`", r):
			endCommand()
		case unicode.IsSpace(r):
			endWord()
		default:
			inWord = true
			word.WriteRune(r)
		}
	}
	endCommand()
	return out
}

func startsAShell(words []string) bool {
	return slices.ContainsFunc(words, func(w string) bool {
		w = strings.ToLower(w)
		return w == "-c" || w == "/c" || w == "-command" || w == "eval"
	})
}
