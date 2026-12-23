// SPDX-License-Identifier: MIT

package main

// What a backup blanks. Four stores keep operator-typed configuration in
// plaintext, and people put credentials in it. The fields are judged by name
// first, then every other string by shape. Free text elsewhere (memory, prompts,
// the journal) is archived as it is, and the docs say so.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/redact"
)

var (
	urlUserinfo = regexp.MustCompile(`(://)[^/\s@"]+@`)
	urlParam    = regexp.MustCompile(`([?&]([^=&\s"]+)=)([^&#\s"]+)`)
	flagValue   = regexp.MustCompile(`^(-[^=\s]+=)(.+)$`)
)

// redactForBackup returns the bytes to archive for a file and a label per
// blanked value; data is returned untouched when it holds none. A file that
// should be checked but does not parse is an error: archiving it could leak
// what it holds.
func redactForBackup(name string, data []byte) ([]byte, []string, error) {
	if name != "config.json" && name != "mcp/servers.json" &&
		!(strings.HasSuffix(name, ".json") && (strings.HasPrefix(name, "workflows/") || strings.HasPrefix(name, "configcenter/"))) {
		return data, nil, nil
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var doc any
	if err := dec.Decode(&doc); err != nil {
		return nil, nil, fmt.Errorf("%s is not valid JSON, so it cannot be checked for secrets; repair or move it: %w", name, err)
	}
	s := &backupScrubber{redactor: redact.New(), allEnv: name == "mcp/servers.json"}
	if strings.HasPrefix(name, "configcenter/") {
		s.configEntry(doc)
	}
	s.walk(name, doc)
	if len(s.labels) == 0 {
		return data, nil, nil
	}
	sort.Strings(s.labels)
	out, err := json.MarshalIndent(doc, "", "  ")
	return out, s.labels, err
}

type backupScrubber struct {
	redactor *redact.Redactor
	allEnv   bool // every env and header value is a secret (MCP servers)
	labels   []string
}

func (s *backupScrubber) blanked(where string) { s.labels = append(s.labels, where) }

// configEntry blanks a config-center value unless its rating says it is safe,
// so a rating this build does not know is treated as sensitive.
func (s *backupScrubber) configEntry(doc any) {
	entry, _ := doc.(map[string]any)
	if r := entry["rating"]; r == "public" || r == "internal" {
		return
	}
	if v, _ := entry["value"].(string); v != "" {
		entry["value"] = ""
		delete(entry, "value_hash")
		s.blanked(fmt.Sprintf("config entry %v", entry["key"]))
	}
}

// walk scrubs v in place. where names the closest named object for the label.
func (s *backupScrubber) walk(where string, v any) {
	switch t := v.(type) {
	case map[string]any:
		if n, _ := t["name"].(string); n != "" {
			where = n
		}
		for k, c := range t {
			if str, ok := c.(string); ok {
				t[k] = s.text(where, k, str)
				continue
			}
			if m, ok := c.(map[string]any); ok && s.allEnv && (k == "env" || k == "headers") {
				for name, val := range m {
					if val != "" {
						m[name] = ""
						s.blanked(where + ": " + k + " " + name)
					}
				}
				continue
			}
			s.walk(where, c)
		}
	case []any:
		for i, c := range t {
			str, ok := c.(string)
			if !ok {
				s.walk(where, c)
				continue
			}
			// ["--api-key", "value"]: the flag names what follows it.
			name := ""
			if prev, ok := previousString(t, i); ok && strings.HasPrefix(prev, "-") && !strings.Contains(prev, "=") {
				name = prev
			}
			if name != "" && secretShaped(name, str) {
				t[i] = redact.Placeholder
				s.blanked(where + ": argument " + name)
				continue
			}
			t[i] = s.text(where, "argument", str)
		}
	}
}

func previousString(list []any, i int) (string, bool) {
	if i == 0 {
		return "", false
	}
	str, ok := list[i-1].(string)
	return str, ok
}

func (s *backupScrubber) text(where, key, val string) string {
	if secretShaped(key, val) {
		s.blanked(where + ": " + key)
		return ""
	}
	out := s.redactor.Redact(val)
	out = urlUserinfo.ReplaceAllString(out, "${1}")
	out = urlParam.ReplaceAllStringFunc(out, func(m string) string {
		p := urlParam.FindStringSubmatch(m)
		if secretShaped(p[2], p[3]) {
			return p[1] + redact.Placeholder
		}
		return m
	})
	if p := flagValue.FindStringSubmatch(out); p != nil && secretShaped(strings.TrimSuffix(p[1], "="), p[2]) {
		out = p[1] + redact.Placeholder
	}
	if out != val {
		s.blanked(where + ": part of " + key)
	}
	return out
}

// secretShaped reports whether a field called name and holding val is a
// credential. A template reference ({{…}}) names a value without holding it,
// and "tokens" is also a count (AGEZT_…_MAX_TOKENS=4096).
func secretShaped(name, val string) bool {
	if val == "" || val == redact.Placeholder || strings.Contains(val, "{{") {
		return false
	}
	name = strings.ToUpper(strings.ReplaceAll(name, "-", "_"))
	if strings.Contains(name, "TOKENS") {
		if _, err := strconv.ParseFloat(val, 64); err == nil {
			return false
		}
	}
	for _, frag := range []string{"TOKEN", "SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "APIKEY", "AUTHORIZATION", "COOKIE", "SIGNATURE"} {
		if strings.Contains(name, frag) {
			return true
		}
	}
	for _, suffix := range []string{"_KEY", "WEBHOOK", "WEBHOOKS", "PEERS"} {
		if strings.HasSuffix(name, suffix) {
			return true
		}
	}
	return false
}
