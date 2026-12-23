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

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/redact"
	"github.com/agezt/agezt/kernel/settings"
)

var (
	urlUserinfo = regexp.MustCompile(`(://)[^/\s@"]+@`)
	urlParam    = regexp.MustCompile(`([?&#]([^=&#\s"]+)=)([^&#\s"]+)`)
	urlScheme   = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9+.-]*://`)
	// NAME=value up to the first "=", or a "Name: value" header.
	pairArg   = regexp.MustCompile(`(?s)^([^=]+=)(.+)$`)
	headerArg = regexp.MustCompile(`(?s)^([^:\s]+:\s+)(.+)$`)
	camelStep = regexp.MustCompile(`([a-z0-9])([A-Z])`)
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
			t[i] = s.argument(where, previousString(t, i), str)
		}
	}
}

// argument scrubs one command-line argument. An MCP server's arguments are
// free-form and often carry its key, so there every NAME=value, header and JSON
// argument loses its value, whatever the name: the operator re-enters a harmless
// one, but no spelling of a secret gets through. Elsewhere the name decides.
func (s *backupScrubber) argument(where, prev, val string) string {
	flag := ""
	if strings.HasPrefix(prev, "-") && !strings.Contains(prev, "=") {
		flag = prev
	}
	if secretArg(flag, val) {
		s.blanked(where + ": argument " + flag)
		return redact.Placeholder
	}
	if urlScheme.MatchString(val) {
		return s.text(where, "argument", val)
	}
	if s.allEnv && (strings.HasPrefix(val, "{") || strings.HasPrefix(val, "[")) ||
		s.allEnv && strings.Contains(val, ":") && (flag == "-H" || flag == "--header" || strings.HasPrefix(val, "-H")) {
		s.blanked(where + ": argument " + flag)
		return redact.Placeholder
	}
	for _, shape := range []*regexp.Regexp{pairArg, headerArg} {
		p := shape.FindStringSubmatch(val)
		if p == nil {
			continue
		}
		name := strings.TrimRight(p[1], "=: \t")
		if s.allEnv || secretArg(name, p[2]) {
			s.blanked(where + ": argument " + name)
			return p[1] + redact.Placeholder
		}
	}
	return s.text(where, "argument", val)
}

func previousString(list []any, i int) string {
	if i == 0 {
		return ""
	}
	str, _ := list[i-1].(string)
	return str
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
		if secretArg(p[2], p[3]) {
			return p[1] + redact.Placeholder
		}
		return m
	})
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
	name = normalizeName(name)
	if strings.Contains(name, "TOKENS") {
		if _, err := strconv.ParseFloat(val, 64); err == nil {
			return false
		}
	}
	compact := strings.ReplaceAll(name, "_", "")
	for _, frag := range []string{"TOKEN", "SECRET", "PASSWORD", "PASSWD", "PASSPHRASE", "CREDENTIAL", "APIKEY", "PRIVATEKEY", "ACCESSKEY", "AUTHORIZATION", "COOKIE", "SIGNATURE"} {
		if strings.Contains(compact, frag) {
			return true
		}
	}
	for _, suffix := range []string{"_KEY", "_PASS", "_PWD", "WEBHOOK", "WEBHOOKS", "PEERS"} {
		if strings.HasSuffix(name, suffix) {
			return true
		}
	}
	return false
}

// secretArg is secretShaped for flags, URL parameters and NAME=value arguments,
// where a short name is a credential too. As a JSON field, "key" or "code" is
// usually not one.
func secretArg(name, val string) bool {
	switch strings.TrimLeft(normalizeName(name), "_") {
	case "KEY", "SIG", "CODE", "AUTH", "PASS", "PWD":
		return val != "" && val != redact.Placeholder && !strings.Contains(val, "{{")
	}
	return secretShaped(name, val)
}

// normalizeName spells apiKey, api-key and API_KEY alike, and drops the account
// label of a multi-account setting (AGEZT_TEAMS_WEBHOOKS#work).
func normalizeName(name string) string {
	if strings.HasPrefix(name, brand.EnvPrefix) {
		name, _, _ = strings.Cut(name, settings.AccountSep)
	}
	name = camelStep.ReplaceAllString(name, "${1}_${2}")
	return strings.ToUpper(strings.ReplaceAll(name, "-", "_"))
}
