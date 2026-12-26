// SPDX-License-Identifier: MIT

package edict

import (
	"path"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// Rules that read a command instead of searching it for a text. "rm -rf /" is one
// spelling of many: `rm -fr /`, `rm -r -f ~` and `Remove-Item -Recurse C:\` do the same
// harm. This is a net for accidents. A command that hides what it does (a variable, a
// script, an encoding) passes, so it does not replace asking first or a sandbox.
//
// Nobody can lift these rules, so a doubt is decided for the command: what is refused
// here by mistake can never run.

// wipesSystem reports a command that deletes a whole disk, a system folder or a home
// folder, or changes the owner or the rights of the system's own files.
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
		case "chmod", "chown":
			// One's own home, /opt or /srv is repaired that way; the system never is.
			return (short("r") || slices.Contains(flags, "--recursive")) && slices.ContainsFunc(targets, func(t string) bool {
				t, ok := asPath(t)
				return ok && slices.Contains([]string{"/", "/bin", "/boot", "/etc", "/lib", "/lib64", "/sbin", "/usr", "/windows"}, t)
			})
		case "rm", "ri", "remove-item":
			deep = short("r") || slices.Contains(flags, "--recursive")
		case "rd", "rmdir", "del", "erase":
			deep = slices.ContainsFunc(flags, func(f string) bool { return strings.Contains(f, "/s") }) || short("r")
		case "find":
			// With a filter it cleans up, as in `find ~ -name "*.pyc" -delete`. It reads
			// from left to right: a filter after -delete comes too late, and one on the
			// other side of an "or" does not count.
			at := slices.Index(args, "-delete")
			var before []string
			for _, a := range args[:max(at, 0)] {
				if a == "-o" || a == "-or" || a == "," {
					before = nil
					continue
				}
				before = append(before, strings.TrimPrefix(a, `\`))
			}
			filtered := slices.ContainsFunc(before, func(a string) bool {
				return slices.Contains([]string{"-name", "-iname", "-path", "-ipath", "-regex", "-iregex", "-mtime", "-mmin",
					"-atime", "-amin", "-ctime", "-cmin", "-newer", "-size", "-empty", "-user", "-group", "-perm"}, a)
			})
			turned := slices.Contains(before, "!") || slices.Contains(before, "-not") || slices.Contains(before, "*")
			deep = at >= 0 && (!filtered || turned)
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
		case "stop-computer", "restart-computer":
			return true
		case "halt":
			return !slices.ContainsFunc(args, func(a string) bool { return !strings.HasPrefix(a, "-") || a == "--help" })
		case "shutdown":
			if len(args) == 0 || args[0] == "" {
				return false
			}
			first := strings.ToLower(args[0])
			return first == "now" || strings.ContainsAny(first[:1], "-/+0123456789") &&
				!slices.Contains([]string{"/a", "-a", "-c", "/?", "--help"}, first)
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
	if slices.Contains(homeNames, homeName(p)) {
		return true
	}
	p, ok := asPath(p)
	if !ok {
		return false
	}
	parent := path.Dir(p)
	return p == "/" || slices.Contains(systemFolders, p) || parent == "/home" || parent == "/users"
}

func homeName(p string) string { return strings.TrimRight(folderOf(p), "/") }

// folderOf turns \ into / and drops an ending that means the folder itself.
func folderOf(p string) string {
	p = strings.ToLower(strings.ReplaceAll(p, `\`, "/"))
	for { // "/", "/*", "/." and "/.." mean the folder too
		cut := strings.TrimSuffix(strings.TrimSuffix(strings.TrimSuffix(p, "*.*"), "*"), "/.")
		if cut == p {
			break
		}
		p = cut
	}
	return p
}

// asPath is a full path without its disk: C:\Windows, /c/windows and /mnt/c/windows are
// all /windows. It reports false for a path that starts elsewhere.
func asPath(p string) (string, bool) {
	p = folderOf(p)
	if len(p) >= 2 && isDrive(p[:2]) { // C:/x is /x on that disk
		p = "/" + p[2:]
	}
	if !strings.HasPrefix(p, "/") {
		return "", false
	}
	p = path.Clean(p)
	if rest := strings.TrimPrefix(p, "/mnt"); rest != "" && (len(rest) == 2 || len(rest) > 2 && rest[2] == '/') {
		p = path.Clean("/" + rest[2:]) // Git Bash and WSL
	}
	return p, true
}

// commandName is a program without its folder and .exe, in lower case.
func commandName(w string) string {
	name := strings.ToLower(w[strings.LastIndexAny(w, `/\`)+1:])
	return strings.TrimSuffix(strings.TrimSuffix(name, ".exe"), ".com")
}

// Programs that run a text they are given as commands.
var shells = []string{"sh", "bash", "zsh", "dash", "ksh", "ash", "fish", "su", "runuser", "script", "cmd", "powershell", "pwsh"}

// Commands that only start another one.
var starters = []string{
	"sudo", "doas", "env", "nohup", "time", "command", "exec", "nice", "then", "do", "else", "busybox", "start", "call",
	"timeout", "xargs", "setsid", "ionice", "stdbuf",
}

// Words after a starter that belong to it: `sudo -u root`, `timeout 5`, `nice -n 5`.
func belongsToStarter(words []string, i int) bool {
	if i == 0 {
		return false
	}
	if strings.Trim(words[i], "0123456789.smhd") == "" {
		return true
	}
	return slices.Contains([]string{"-u", "-g", "-U", "-n", "-s", "-k", "-I"}, words[i-1]) && !slices.Contains(ruinous, commandName(words[i]))
}

var ruinous = []string{
	"rm", "ri", "remove-item", "rd", "rmdir", "del", "erase", "find", "chmod", "chown",
	"format", "shutdown", "halt", "init", "telinit", "stop-computer", "restart-computer",
}

// anyCommand splits a command line and reports whether is holds for one of its commands.
// The name comes in lower case, without its folder and .exe.
func anyCommand(input string, is func(name string, args []string) bool) bool {
	for _, words := range commands(withoutHeredocs(input), 0) {
		for i, w := range words {
			name := commandName(w)
			if slices.Contains(starters, name) || slices.Contains(shells, name) || strings.HasPrefix(w, "-") || i > 0 && strings.HasPrefix(w, "/") && len(w) == 2 || strings.Contains(w, "=") || belongsToStarter(words, i) {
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

// startsAShell reports whether the word after these is a command line of its own.
func startsAShell(words []string) bool {
	last := strings.ToLower(words[len(words)-1])
	if last == "eval" {
		return true
	}
	if last != "-c" && last != "/c" && last != "-command" && !strings.HasPrefix(last, "-") {
		return false
	}
	return slices.ContainsFunc(words[:len(words)-1], func(w string) bool {
		return slices.Contains(shells, commandName(w))
	})
}

var heredoc = regexp.MustCompile("(?:^|[^<])<<-?[ \t]*[\"']?([A-Za-z_][A-Za-z0-9_]*)[\"']?")

// withoutHeredocs drops the text between <<TAG and TAG: it is written somewhere, not run.
// It stays when a shell gets it, or when the end is missing.
func withoutHeredocs(input string) string {
	if !strings.Contains(input, "<<") {
		return input
	}
	var out []string
	lines := strings.Split(input, "\n")
	for i := 0; i < len(lines); i++ {
		out = append(out, lines[i])
		m := heredoc.FindStringSubmatch(lines[i])
		if m == nil || slices.ContainsFunc(strings.FieldsFunc(lines[i], func(r rune) bool { return unicode.IsSpace(r) || strings.ContainsRune(";&|()<", r) }), func(w string) bool {
			return slices.Contains(shells, commandName(w))
		}) {
			continue
		}
		if n := slices.IndexFunc(lines[i+1:], func(l string) bool { return strings.TrimSpace(l) == m[1] }); n >= 0 {
			i += n + 1
		}
	}
	return strings.Join(out, "\n")
}
