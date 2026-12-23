// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func writeHomeFile(t *testing.T, home, name, body string) {
	t.Helper()
	p := filepath.Join(home, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

// backupAndRestore round-trips home through the two commands and returns the
// restored home, the archive path and the combined command output.
func backupAndRestore(t *testing.T, home string) (dest, archive, output string) {
	t.Helper()
	archive = filepath.Join(t.TempDir(), "b.tar.gz")
	dest = t.TempDir()
	var out, errb bytes.Buffer
	if code := cmdBackup([]string{"--home", home, "--out", archive}, &out, &errb); code != 0 {
		t.Fatalf("backup exit=%d: %s", code, errb.String())
	}
	if code := cmdRestore([]string{archive, "--home", dest}, &out, &errb); code != 0 {
		t.Fatalf("restore exit=%d: %s", code, errb.String())
	}
	return dest, archive, out.String()
}

func TestBackupRoundTripsEveryIncludedEntry(t *testing.T) {
	home := makeHomeWithJournal(t)
	want := map[string]string{}
	for _, inc := range backupIncludes {
		name := inc
		if strings.HasSuffix(inc, "/") {
			name += "nested/kept..data.json" // ".." inside a name is not traversal
		}
		want[name] = `{"n":12345678901234567890}`
		writeHomeFile(t, home, name, want[name])
	}
	dest, _, _ := backupAndRestore(t, home)
	for name, body := range want {
		got, err := os.ReadFile(filepath.Join(dest, filepath.FromSlash(name)))
		if err != nil || string(got) != body {
			t.Errorf("%s = %q (%v), want %q", name, got, err, body)
		}
	}
}

func TestBackupBlanksKnownSecretsAndSaysSo(t *testing.T) {
	home := makeHomeWithJournal(t)
	writeHomeFile(t, home, "mcp/servers.json", `[{"name":"gh","env":{"TOKEN":"LEAK-env"},"headers":{"X-Custom":"LEAK-header"},
		"args":["-y","@scope/KEEP-pkg@1.2.3","KEEP-word","C:\\KEEP-dir","--verbose",
		"--api-key","LEAK-arg","--token=LEAK-flag","-e","PLAIN=LEAK-docker","-H","X-Any: LEAK-dash-h","--header=X-Any: LEAK-long-h",
		"DB_PASS=LEAK-pair","-ePLAIN=LEAK-glued","-pLEAK-short","--//registry.npmjs.org/:_authToken=LEAK-npm","CERT=a\nLEAK-line2",
		"{\"token\":\"LEAK-json\"}","LEAK-user:pw","-p","LEAK-after-flag","X-Api-Key:LEAK-nospace","LEAK-c2VjcmV0c2VjcmV0c2VjcmV0MTIz","LEAK-pad==",
		"https://KEEP-url/x?u=LEAK-query"],"url":"https://me:LEAK-pw@host/mcp?access_token=LEAK-param&sig=LEAK-sig&page=KEEP-page#access_token=LEAK-fragment"}]`)
	writeHomeFile(t, home, "workflows/workflows.json", `[{"name":"hook","nodes":[
		{"id":"t","config":{"kind":"webhook","secret":"LEAK-webhook"}},
		{"id":"h","config":{"url":"https://KEEP-host/x","headers":{"Authorization":"LEAK-bearer","Accept":"KEEP-accept","X-Token":"{{KEEP.template}}"},"apiKey":"LEAK-camel","apiKeys":"LEAK-plural","privateKeyPem":"LEAK-pem","token#2":"LEAK-hash","code":"KEEP-code","argv":["--env=API_KEY=LEAK-nested","--header=X-Api-Key:LEAK-nested-h","X-Api-Key:LEAK-list","--mode=KEEP-mode","/a:/KEEP-mount"],"key":"KEEP-key"}}]}]`)
	writeHomeFile(t, home, "config.json", `{"primary":{"AGEZT_TEAMS_WEBHOOKS":"LEAK-teams","AGEZT_NEXTCLOUDTALK_TOKENS":"LEAK-talk","AGEZT_TEAMS_WEBHOOKS#work":"LEAK-labelled",
		"AGEZT_MAX_TOKENS":"4096","AGEZT_MODEL":"KEEP-model"}}`)
	writeHomeFile(t, home, "configcenter/entry_3.json", `{"key":"ssn","value":"LEAK-restricted","rating":"restricted"}`)
	writeHomeFile(t, home, "configcenter/entry_1.json", `{"key":"api","value":"LEAK-config","value_hash":"LEAK-hash","rating":"secret"}`)
	writeHomeFile(t, home, "configcenter/entry_2.json", `{"key":"city","value":"Tallinn","rating":"public"}`)
	for name := range backupExcludes {
		writeHomeFile(t, home, name, "LEAK-"+name)
	}
	writeHomeFile(t, home, "future-store/data.json", "{}")

	dest, _, output := backupAndRestore(t, home)
	for name, keep := range map[string][]string{
		"mcp/servers.json":         {"@scope/KEEP-pkg@1.2.3", "KEEP-word", "KEEP-dir", "https://KEEP-url/x", "https://host/mcp"},
		"workflows/workflows.json": {"KEEP-host", "KEEP-accept", "KEEP.template", "--mode=KEEP-mode", "/a:/KEEP-mount", "KEEP-code", "KEEP-key"},
		"config.json":              {"KEEP-model", "4096"},
	} {
		got, _ := os.ReadFile(filepath.Join(dest, filepath.FromSlash(name)))
		for _, k := range keep {
			if !bytes.Contains(got, []byte(k)) {
				t.Errorf("%s lost %q: %s", name, k, got)
			}
		}
	}
	err := filepath.WalkDir(dest, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := os.ReadFile(p)
		if bytes.Contains(data, []byte("LEAK-")) {
			t.Errorf("%s carries a secret: %s", p, data)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if city, _ := os.ReadFile(filepath.Join(dest, "configcenter", "entry_2.json")); !strings.Contains(string(city), "Tallinn") {
		t.Errorf("a public config value was lost: %s", city)
	}
	if strings.Contains(output, "LEAK-") {
		t.Errorf("the output prints a secret:\n%s", output)
	}
	for _, line := range []string{
		"secret left blank: gh: env TOKEN",
		"set this secret again: gh: headers X-Custom",
		"set this secret again: hook: secret",
		"set this secret again: config entry api",
		"not included: future-store (not recognised",
		"not included: workspace (your working files",
	} {
		if !strings.Contains(output, line) {
			t.Errorf("output does not say %q:\n%s", line, output)
		}
	}
}

func TestRestoreRefusesAHomeThatHasState(t *testing.T) {
	_, archive, _ := backupAndRestore(t, makeHomeWithJournal(t))
	dest := t.TempDir()
	writeHomeFile(t, dest, "memory/memory.json", "mine")
	var out, errb bytes.Buffer
	if code := cmdRestore([]string{archive, "--home", dest}, &out, &errb); code == 0 {
		t.Fatal("restore wrote into a home that already has memory")
	}
	if !strings.Contains(errb.String(), "memory") {
		t.Errorf("the refusal does not name what is there: %s", errb.String())
	}
	if _, err := os.Stat(filepath.Join(dest, "journal")); !os.IsNotExist(err) {
		t.Error("the refused restore left files behind")
	}
}

// TestEveryHomeEntryInTheSourceIsClassified is the drift alarm: a new store
// under the home must be put in backupIncludes or backupExcludes, or the next
// backup would not carry it.
func TestEveryHomeEntryInTheSourceIsClassified(t *testing.T) {
	joined := regexp.MustCompile(`filepath\.Join\((?:cfg\.BaseDir|d\.BaseDir|s\.baseDir|baseDir), "([^"]+)"`)
	found := map[string]string{}
	for _, root := range []string{"../agezt", "../../kernel", "../../plugins"} {
		err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
				return err
			}
			src, err := os.ReadFile(p)
			for _, m := range joined.FindAllSubmatch(src, -1) {
				found[string(m[1])] = filepath.ToSlash(p)
			}
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(found) < 20 {
		t.Fatalf("found only %d home entries; the pattern no longer matches the source", len(found))
	}
	// The artifact store joins its own base, not the home.
	delete(found, "index")
	for name, file := range found {
		_, excluded := backupExcludes[name]
		if !excluded && !slices.Contains(backupIncludes, name) && !slices.Contains(backupIncludes, name+"/") {
			t.Errorf("%s puts %q in the home, but backup_layout.go does not say whether a backup takes it", file, name)
		}
	}
}
