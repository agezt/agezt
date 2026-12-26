// SPDX-License-Identifier: MIT

package shell

import (
	"context"
	"encoding/json"
	"os/exec"
	"strings"
	"testing"

	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/warden"
)

func run(t *testing.T, tool *Tool, command string) toolapi.Result {
	t.Helper()
	in, _ := json.Marshal(map[string]string{"command": command})
	res, err := tool.Invoke(context.Background(), in)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestCmdKeepsLettersOfOtherLanguages(t *testing.T) {
	tool := NewWithWarden(warden.New(nil))
	tool.WorkDir = t.TempDir()
	const name = "çay şöğüı İ 你.txt"
	res := run(t, tool, `echo hi> "`+name+`" && dir /b`)
	if res.IsError || !strings.Contains(res.Output, name) {
		t.Errorf("%q", res.Output)
	}
	// What the shell would trip over if the line were parsed twice.
	for command, want := range map[string]string{
		`echo "a & b" & echo c`:                       "\"a & b\"",
		`echo 100%% !x! ^& "q"`:                       `!x! & "q"`,
		`for %i in (1 2) do @echo n%i`:                "n2",
		`python -c "print('x & y | z', 1 > 0)"`:       "x & y | z True",
		`if exist nope.txt (echo yes) else (echo no)`: "no",
	} {
		if _, err := exec.LookPath("python"); err != nil && strings.HasPrefix(command, "python") {
			continue
		}
		if res := run(t, tool, command); res.IsError || !strings.Contains(res.Output, want) {
			t.Errorf("%s: %q", command, res.Output)
		}
	}
	if res := run(t, tool, `exit 3`); !strings.Contains(res.Output, "[exit code 3]") {
		t.Errorf("exit code: %q", res.Output)
	}
}

func TestCmdDoesNotDropLines(t *testing.T) {
	tool := NewWithWarden(warden.New(nil))
	if res := run(t, tool, "echo one\necho two"); !res.IsError || !strings.Contains(res.Output, "Nothing was run") {
		t.Errorf("%+v", res)
	}
	if res := run(t, tool, "echo one\n"); res.IsError || !strings.Contains(res.Output, "one") {
		t.Errorf("%+v", res)
	}
}
