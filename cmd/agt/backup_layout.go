// SPDX-License-Identifier: MIT

package main

// The home layout, as a backup sees it. A backup used to name two subtrees
// (journal + catalog) on the belief that every store is a projection the daemon
// rebuilds from the journal. It is not: memory, the roster, schedules and the
// rest own their files, and restoring such a bundle lost all of them. So every
// top-level home entry is classified here, and an entry nobody classified is
// reported instead of dropped in silence.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
)

// backupIncludes are the home entries a backup captures; a trailing slash marks
// a directory.
var backupIncludes = []string{
	"journal/",
	"catalog/",
	"artifacts/",
	"board/",
	"cadence/",
	"chat_prompts.json",
	"config.json",
	"configcenter/",
	"datalake/",
	"market/",
	"mcp/",
	"memory/",
	"okr/",
	"roster/",
	"seats/",
	"skills/",
	"standing/",
	"state/",
	"taste/",
	"toolforge/",
	"workboard/",
	"workflows/",
	"worldmodel/",
}

// backupExcludes are the home entries a backup leaves out on purpose, each with
// the reason the operator is shown when the entry exists.
var backupExcludes = map[string]string{
	"agentgw.secret":   "secret; minted again on boot",
	"browser-sessions": "holds login cookies; sign in again",
	"creds.json":       "secret; re-enter provider and channel keys",
	"openai.token":     "secret; minted again on boot",
	"plugins":          "installed executables; reinstall them",
	"rest.token":       "secret; minted again on boot",
	"resume":           "in-flight runs; restoring them would run them twice",
	"rollback":         "undo points for files on this machine",
	"runtime":          "live daemon address and token",
	"sandbox":          "code_exec projects; copy the directory yourself if you need it",
	"tenants":          "each tenant is a home of its own; back it up with --home",
	"update.sentinel":  "self-update marker",
	"vault.json":       "secret; re-enter the keys",
	"web-password":     "secret; minted again on boot",
	"workspace":        "your working files; copy the directory yourself",
}

// backupSkip is one home entry a backup did not capture, and why.
type backupSkip struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

// planBackup lists the include entries present in home and the entries that
// stay behind. Lock files are noise and are not reported.
func planBackup(home string) (included []string, skipped []backupSkip, err error) {
	entries, err := os.ReadDir(home)
	if err != nil {
		return nil, nil, err
	}
	present := make(map[string]os.DirEntry, len(entries))
	for _, e := range entries {
		present[e.Name()] = e
	}
	for _, inc := range backupIncludes {
		name, wantDir := strings.CutSuffix(inc, "/")
		e, ok := present[name]
		if !ok {
			continue
		}
		delete(present, name)
		if e.IsDir() != wantDir || (!wantDir && !e.Type().IsRegular()) {
			skipped = append(skipped, backupSkip{Name: name, Reason: "not the kind of file expected here"})
			continue
		}
		included = append(included, name)
	}
	for name := range present {
		if isBackupNoise(name) {
			continue
		}
		reason, known := backupExcludes[name]
		if !known {
			reason = "not recognised; copy it yourself if it matters"
		}
		skipped = append(skipped, backupSkip{Name: name, Reason: reason})
	}
	sort.Slice(skipped, func(i, k int) bool { return skipped[i].Name < skipped[k].Name })
	return included, skipped, nil
}

func isBackupNoise(name string) bool { return strings.HasSuffix(name, ".lock") }

// isAllowedBackupPath reports whether a tar entry name is one a backup writes:
// a local, clean, slash-separated path under an included entry.
func isAllowedBackupPath(name string) bool {
	if strings.Contains(name, `\`) || path.Clean(name) != name || !filepath.IsLocal(filepath.FromSlash(name)) {
		return false
	}
	for _, inc := range backupIncludes {
		if strings.HasSuffix(inc, "/") && strings.HasPrefix(name, inc) || name == inc {
			return true
		}
	}
	return false
}

// redactForBackup blanks the credential fields some stores keep in plaintext.
// It returns the bytes to archive and a label per blanked value; data is
// returned untouched when the file has none. A file that should be checked but
// does not parse is an error: archiving it could leak what it holds.
func redactForBackup(name string, data []byte) ([]byte, []string, error) {
	var redact func(any) []string
	switch {
	case name == "mcp/servers.json":
		redact = redactMCPServers
	case strings.HasPrefix(name, "workflows/") && strings.HasSuffix(name, ".json"):
		redact = redactWebhookSecrets
	case strings.HasPrefix(name, "configcenter/") && strings.HasSuffix(name, ".json"):
		redact = redactConfigEntry
	default:
		return data, nil, nil
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var doc any
	if err := dec.Decode(&doc); err != nil {
		return nil, nil, fmt.Errorf("%s is not valid JSON, so it cannot be checked for secrets; repair or move it: %w", name, err)
	}
	labels := redact(doc)
	if len(labels) == 0 {
		return data, nil, nil
	}
	sort.Strings(labels)
	out, err := json.MarshalIndent(doc, "", "  ")
	return out, labels, err
}

// eachObject visits every JSON object in v, depth first.
func eachObject(v any, visit func(map[string]any)) {
	switch t := v.(type) {
	case map[string]any:
		visit(t)
		for _, c := range t {
			eachObject(c, visit)
		}
	case []any:
		for _, c := range t {
			eachObject(c, visit)
		}
	}
}

func redactMCPServers(doc any) (labels []string) {
	eachObject(doc, func(server map[string]any) {
		for _, field := range []string{"env", "headers"} {
			values, _ := server[field].(map[string]any)
			for k, v := range values {
				if v != "" {
					values[k] = ""
					labels = append(labels, fmt.Sprintf("MCP server %v: %s %s", server["name"], field, k))
				}
			}
		}
	})
	return labels
}

func redactWebhookSecrets(doc any) (labels []string) {
	eachObject(doc, func(workflow map[string]any) {
		nodes, ok := workflow["nodes"].([]any)
		if !ok {
			return
		}
		eachObject(nodes, func(config map[string]any) {
			if s, _ := config["secret"].(string); s != "" {
				config["secret"] = ""
				labels = append(labels, fmt.Sprintf("workflow %v: webhook secret", workflow["name"]))
			}
		})
	})
	return labels
}

func redactConfigEntry(doc any) (labels []string) {
	entry, _ := doc.(map[string]any)
	if entry["rating"] != "secret" {
		return nil
	}
	if s, _ := entry["value"].(string); s == "" {
		return nil
	}
	entry["value"] = ""
	delete(entry, "value_hash")
	return []string{fmt.Sprintf("config entry %v", entry["key"])}
}
