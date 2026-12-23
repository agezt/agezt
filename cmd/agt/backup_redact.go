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
	urlTail     = regexp.MustCompile(`[?#].*$`)
	identifier  = regexp.MustCompile(`^-{0,2}[A-Za-z_][A-Za-z0-9_.-]{0,40}$`)
	// The MCP arguments a backup keeps: a flag without a value, and a plain
	// word, package name or path.
	bareFlag  = regexp.MustCompile(`^(-[A-Za-z]{1,2}|--[A-Za-z][A-Za-z0-9-]*)$`)
	plainWord = regexp.MustCompile(`^([A-Za-z]:)?[A-Za-z0-9@._/\\~+-]+$`)
	keyLike   = regexp.MustCompile(`[A-Za-z0-9_+-]{20,}`)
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

// mcpArgumentIsPlain reports whether an MCP server's argument may be archived. These
// are free-form and often carry the server's key, so this is an allowlist:
// whatever is not plainly harmless is dropped whole and re-entered by hand.
func mcpArgumentIsPlain(prev, val string) bool {
	if bareFlag.MatchString(val) {
		return true
	}
	if !plainWord.MatchString(val) || strings.HasPrefix(val, "-") {
		return false
	}
	if strings.HasPrefix(prev, "-") {
		switch prev { // switches: what follows is not their value
		case "-y", "--yes", "-m", "-i", "--rm", "-q", "--quiet":
		default:
			return false
		}
	}
	for _, run := range keyLike.FindAllString(val, -1) {
		if strings.ContainsAny(run, "0123456789") {
			return false
		}
	}
	return true
}

// argument scrubs one item of a string list; prev is the item before it, whose
// flag can name what this one holds (["--api-key", "value"]).
func (s *backupScrubber) argument(where, prev, val string) string {
	if s.allEnv {
		if urlScheme.MatchString(val) && !strings.HasPrefix(prev, "-") {
			return s.text(where, "argument", val)
		}
		if val == "" || mcpArgumentIsPlain(prev, val) && s.redactor.Redact(val) == val {
			return val
		}
		s.blanked(where + ": argument" + labelName(prev))
		return redact.Placeholder
	}
	if strings.HasPrefix(prev, "-") && secretArg(prev, val) {
		s.blanked(where + ": argument" + labelName(prev))
		return redact.Placeholder
	}
	if out := s.text(where, "argument", val); out != val || urlScheme.MatchString(val) {
		return out
	}
	// NAME=value, Name: value and --env=NAME=value.
	i := strings.IndexAny(val, "=:")
	if i < 0 {
		return val
	}
	name, rest := val[:i], strings.TrimLeft(val[i+1:], " \t")
	if secretArg(name, rest) {
		s.blanked(where + ": argument" + labelName(name))
		return val[:i+1] + redact.Placeholder
	}
	return val[:len(val)-len(rest)] + s.argument(where, "", rest)
}

// labelName renders a flag or variable name for the operator, and nothing when
// the text is not one: a label must not print what it reports as blanked.
func labelName(name string) string {
	if !identifier.MatchString(name) {
		return ""
	}
	return " " + name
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
	if s.allEnv && urlScheme.MatchString(out) {
		out = urlTail.ReplaceAllString(out, "")
	}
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
