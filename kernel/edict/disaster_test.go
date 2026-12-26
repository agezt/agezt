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
		`find / -delete`, `chmod -R 777 /`, `chown -R me /etc`, `chmod -R 777 C:\Windows`,
		`sudo -u root rm -fr /`, `timeout 5 rm -fr /`, `nice -n 5 rm -fr /`, `xargs rm -fr ~`, `sudo -n /bin/rm -fr /`, `su -c "rm -fr /"`, `ksh -c "rm -fr /"`,
		"bash <<EOF\nrm -fr /\nEOF", "sudo sh -s <<'X'\nrm -fr /\nX", "cat <<EOF\nrm -fr /", "cat <<<EOF\nrm -fr /\nEOF",
		`find / -xdev -delete`, `find / -delete -name x`, `find / -name x -o -delete`, `find / -name x , -delete`, `find ~ -not -name keep -delete`, `find ~ \! -name keep -delete`, `find ~ -type f -delete`, `find / -name "*" -delete`, "cat <<EOF\nhi\nEOF\nrm -fr /",
		`rd /s /q C:\`, `rmdir /S C:\Windows`, `del /s /q C:\*`, `del /f/s/q c:\*.*`, `cmd /c "rd /s /q C:\Users"`,
		`Remove-Item -Recurse -Force C:\`, `Remove-Item -Path "C:\Program Files" -r`, `ri -rec $env:USERPROFILE`,
		`powershell -NoProfile -Command "Remove-Item C:/Users/ana -Recurse"`, `rm -r -fo D:\`,
		`format c:`, `format.com D: /q`, `cmd /c format e:`,
		`shutdown /s /t 0`, `shutdown now`, `shutdown +5`, `sudo halt -p`, `sudo shutdown -h now`, `Restart-Computer -Force`, `Stop-Computer`, `init 0`,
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
		"git commit -F - <<EOF\nshutdown now is refused\nrm -fr /\nEOF", "python - <<'EOF'\nhalt = True\nEOF", "cat > x.go <<EOF\nhalt := make(chan struct{})\nEOF",
		`halt := 1`, `shutdown ""`, `shutdown`, `rm ""`, `find ~ -mtime +30 -delete`, `find ~ -name "*.a" -o -name "*.b" -delete`, `shutdown waits for runs`, `find ~ -name "*.pyc" -delete`, `find ~ -name .DS_Store -delete`, `find / -name x -exec rm {} ;`,
		`chown -R ana /home/ana`, `chmod -R u+rwX ~`, `chown -R ana /opt`, `git -c user.name=x commit -m "rm -fr /"`, `grep -c "rm -fr /" a`,
		`npm run shutdown now`, `sudo -u ana ls`, `timeout 5 ls /`, `rm -fr /mnt/data/old`, `rm -fr /c/work/app`,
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
