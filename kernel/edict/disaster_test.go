// SPDX-License-Identifier: MIT

package edict

import (
	"encoding/json"
	"testing"
)

func TestDisastersAreRefusedInEverySpelling(t *testing.T) {
	e := New(Options{HardDeny: DefaultHardDeny()})
	refused := []string{
		`rm -fr /`, `rm -r -f /`, `rm -Rf /*`, `rm --recursive --force /`, `rm -rf -- /`, `/bin/rm -fr /etc/`, `rm -r "/usr"`,
		`rm -rf ~`, `rm -rf ~/`, `rm -rf ~/*`, `rm -rf $HOME`, `rm -fr "${HOME}"/`, `rm -fr /home/ana`, `rm -fr /Users/ana/`,
		`cd /tmp && rm -fr /`, "echo hi\nrm -fr /", `true || sudo -n rm -fr /`, `FOO=1 rm -fr /`, `x=$(rm -fr /)`,
		`bash -c "rm -fr /"`, `sudo sh -c 'cd /; rm -fr /'`, `rm -fr /c/`, `rm -fr /mnt/c`, `rm -fr /tmp/../`,
		`find / -delete`, `find / -name x -exec rm {} ;`, `chmod -R 777 /`, `chown -R me /etc`,
		`rd /s /q C:\`, `rmdir /S C:\Windows`, `del /s /q C:\*`, `del /f/s/q c:\*.*`, `cmd /c "rd /s /q C:\Users"`,
		`Remove-Item -Recurse -Force C:\`, `Remove-Item -Path "C:\Program Files" -r`, `ri -rec $env:USERPROFILE`,
		`powershell -NoProfile -Command "Remove-Item C:/Users/ana -Recurse"`, `rm -r -fo D:\`,
		`format c:`, `format.com D: /q`, `cmd /c format e:`,
		`shutdown /s /t 0`, `shutdown now`, `sudo shutdown -h now`, `Restart-Computer -Force`, `Stop-Computer`, `init 0`,
	}
	for _, c := range refused {
		in, _ := json.Marshal(map[string]string{"command": c})
		if o := e.Decide(CapShell, string(in)); !o.HardDenied {
			t.Errorf("runs: %s", c)
		}
		if o := e.Decide(CapShell, c); !o.HardDenied {
			t.Errorf("runs when given as plain text: %s", c)
		}
	}
	free := []string{
		`rm -fr build`, `rm -fr ./dist node_modules`, `rm -fr ~/projects/x/build`, `rm -fr /tmp/build`, `rm -fr /home/ana/project`,
		`rm /etc/hosts.bak`, `rm -f ~/note.txt`, `echo rm -fr /`, `git commit -m "never rm -fr / again"`, `grep -r "rm -fr /" docs`,
		`rd /s /q C:\work\app\bin`, `Remove-Item -Recurse -Force .\out`, `Remove-Item -Recurse "C:\Users\ana\app\bin"`, `del C:\work\a.txt`,
		`npm run format`, `prettier --write .`, `gofmt -l .`, `go fmt ./...`, `clang-format -i a.c`, `git log --format=%H`,
		`agt shutdown`, `shutdown /a`, `docker rm -f web`, `git rm -r --cached /`, `find . -name x -delete`, `find /tmp/x -delete`,
		`chmod -R u+w ./x`, `ls -R /`, `cp -r /etc ./backup`, `git init`, `npm init -y`, ``, `"`, `rm`,
	}
	for _, c := range free {
		in, _ := json.Marshal(map[string]string{"command": c})
		if o := e.Decide(CapShell, string(in)); o.HardDenied {
			t.Errorf("refused by %s: %s", o.HardDenyRule, c)
		}
	}
	if o := e.Decide(CapHTTPPost, `{"body":"rm -fr /"}`); o.HardDenied {
		t.Error("a text that is no command is refused")
	}
}
