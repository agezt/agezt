// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/modules/skills/skill"
)

// isSkillMarkdown reports whether a path looks like an agentskills.io/ClawHub
// SKILL.md document (vs a Agezt `.skill.json` export bundle), so `agt skill
// import` can route it to the Markdown adapter.
func isSkillMarkdown(path string) bool {
	lower := strings.ToLower(path)
	return strings.HasSuffix(lower, ".md") || strings.HasSuffix(lower, ".markdown")
}

// notOfTheSkill are directories that tools leave in a skill's directory.
var notOfTheSkill = []string{".git", "node_modules", "__pycache__", ".venv"}

// importSkillDir ingests a full agentskills.io skill BUNDLE (M847): a directory
// holding a SKILL.md plus reference files and scripts. SKILL.md becomes the
// skill's name/description/body; every other file is sent as a bundle resource
// (relative path → content) and materialized on the daemon, so the agent can
// later list them (skill files), read a reference (skill cat), and run a bundled
// script. The skill arrives as a fresh DRAFT, content-addressed and journaled.
func importSkillDir(dir string, asJSON bool, stdout, stderr io.Writer) int {
	if real, err := filepath.EvalSymlinks(dir); err == nil {
		dir = real // the walk below does not enter a link
	}
	mdPath := filepath.Join(dir, "SKILL.md")
	mdData, err := os.ReadFile(mdPath)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill import: a skill directory must contain SKILL.md (%v)\n", brand.CLI, err)
		return 1
	}
	md, err := skill.ParseSkillMD(mdData)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill import: %v\n", brand.CLI, err)
		return 1
	}

	resources, binary, skipped, err := skillDirFiles(dir)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill import: %v\n", brand.CLI, err)
		return 1
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	callArgs := map[string]any{
		"name":        md.Name,
		"description": md.Description,
		"body":        md.Body,
	}
	if len(md.Triggers) > 0 {
		callArgs["triggers"] = md.Triggers
	}
	if len(md.ToolsRequired) > 0 {
		callArgs["tools_required"] = md.ToolsRequired
	}
	if len(resources) > 0 {
		callArgs["resources"] = resources
	}
	if len(binary) > 0 {
		callArgs["binary_files"] = binary
	}
	res, err := c.Call(ctx, opapi.SkillImport, callArgs)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill import: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		_ = jsonout.Write(stdout, res)
		return 0
	}
	gotID, _ := res["id"].(string)
	created, _ := res["created"].(bool)
	status, _ := res["status"].(string)
	verb := "already present (refreshed)"
	if created {
		verb = "installed as a new " + status
	}
	fmt.Fprintf(stdout, "skill bundle %q %s\n", md.Name, verb)
	fmt.Fprintf(stdout, "  id: %s  status: %s  resources: %d\n", shortHash(gotID), status, len(resources)+len(binary))
	if len(skipped) > 0 {
		fmt.Fprintf(stdout, "  left out (links and .env files): %s\n", strings.Join(skipped, ", "))
	}
	if created {
		fmt.Fprintf(stdout, "  inspect its files: %s skill files %s\n", brand.CLI, shortHash(gotID))
		fmt.Fprintf(stdout, "  promote it into the retrieval pool: %s skill promote %s\n", brand.CLI, gotID)
	}
	return 0
}

// skillDirFiles reads the files of a skill's directory, those that are not text as base64.
func skillDirFiles(dir string) (resources, binary map[string]any, skipped []string, err error) {
	// Collect every file except SKILL.md as a resource, preserving the relative
	// layout (reference/..., scripts/...). Enforce the same caps the bundle store
	// applies, but fail early here with a clear message.
	resources, binary = map[string]any{}, map[string]any{}
	total := 0
	err = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if name := d.Name(); path != dir && slices.Contains(notOfTheSkill, name) {
				return fs.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() || strings.HasPrefix(d.Name(), ".env") {
			// A link may lead to any file of this computer, and .env holds keys.
			skipped = append(skipped, filepath.Base(path))
			return nil
		}
		rel, rerr := filepath.Rel(dir, path)
		if rerr != nil {
			return rerr
		}
		if filepath.ToSlash(rel) == "SKILL.md" {
			return nil // the body, not a resource
		}
		data, rerr := os.ReadFile(path)
		if rerr != nil {
			return rerr
		}
		if len(data) > skill.MaxBundleFile {
			return fmt.Errorf("resource %q is %d bytes (max %d)", rel, len(data), skill.MaxBundleFile)
		}
		total += len(data)
		if total > skill.MaxBundleTotal {
			return fmt.Errorf("bundle exceeds %d bytes total", skill.MaxBundleTotal)
		}
		if utf8.Valid(data) {
			resources[filepath.ToSlash(rel)] = string(data)
		} else {
			binary[filepath.ToSlash(rel)] = base64.StdEncoding.EncodeToString(data)
		}
		return nil
	})
	return resources, binary, skipped, err
}

// importSkillMarkdownBytes ingests an agentskills.io/ClawHub SKILL.md (SPEC-13
// §1.2): parse the frontmatter + body, then install it via the same opapi.SkillImport
// path the JSON-bundle importer uses — a fresh DRAFT, content-addressed by the
// daemon, journaled, never auto-active. Unlike a Agezt bundle there is no
// content address to verify offline (a SKILL.md is plain Markdown); the daemon
// derives the id from (name, body) on install.
func importSkillMarkdownBytes(data []byte, asJSON bool, stdout, stderr io.Writer) int {
	md, err := skill.ParseSkillMD(data)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill import: %v\n", brand.CLI, err)
		return 1
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Only send non-empty optional list args (a nil slice marshals to JSON null,
	// which the server's strict array decoder rejects).
	callArgs := map[string]any{
		"name":        md.Name,
		"description": md.Description,
		"body":        md.Body,
	}
	if len(md.Triggers) > 0 {
		callArgs["triggers"] = md.Triggers
	}
	if len(md.ToolsRequired) > 0 {
		callArgs["tools_required"] = md.ToolsRequired
	}
	res, err := c.Call(ctx, opapi.SkillImport, callArgs)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill import: %v\n", brand.CLI, err)
		return 1
	}

	if asJSON {
		_ = jsonout.Write(stdout, res)
		return 0
	}
	gotID, _ := res["id"].(string)
	created, _ := res["created"].(bool)
	status, _ := res["status"].(string)
	verb := "already present (refreshed)"
	if created {
		// Status is normally draft, but auto-shadow (SPEC-05 §5.2) may have staged
		// it on creation — report what actually landed.
		verb = "installed as a new " + status
	}
	fmt.Fprintf(stdout, "SKILL.md %q %s\n", md.Name, verb)
	fmt.Fprintf(stdout, "  id: %s  status: %s\n", shortHash(gotID), status)
	if created {
		fmt.Fprintf(stdout, "  promote it into the retrieval pool: %s skill promote %s\n", brand.CLI, gotID)
	}
	return 0
}
