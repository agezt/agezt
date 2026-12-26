// SPDX-License-Identifier: MIT

package skill

import (
	"testing"

	"github.com/agezt/agezt/kernel/contract/skillapi"
	"github.com/agezt/agezt/kernel/modules/skills/builtins"
)

// A hit puts the whole text of a skill into the prompt. Everyday sentences must not do it,
// and a clear request must, in the languages that people write in.
func TestBundledSkillsComeWhenAskedFor(t *testing.T) {
	var pool []Skill
	for _, dir := range builtins.Names() {
		raw, _, err := builtins.Bundle(dir)
		if err != nil {
			t.Fatal(err)
		}
		md, err := ParseSkillMD(raw)
		if err != nil {
			t.Fatal(err)
		}
		pool = append(pool, Skill{ID: md.Name, Name: md.Name, Description: md.Description, Triggers: md.Triggers, Status: StatusActive})
	}
	// Learned by an agent, in Turkish and without triggers.
	pool = append(pool, Skill{ID: "weekly-report", Name: "haftalik-rapor", Status: StatusActive,
		Description: "Satış ekibi için bir haftalık raporu hazırla ve gönder"})
	for _, tc := range []struct{ intent, want string }{
		{"what do I drink?", ""},
		{"write a poem", ""},
		{"who am I?", ""},
		{"tell me the news", ""},
		{"compare two hotels in Izmir", ""},
		{"delete the last line", ""},
		{"what is the weather like today?", ""},
		{"remind me what we talked about", ""},
		{"bana bir \u015fiir yaz", ""},
		{"hava nas\u0131l", ""},
		{"what services does the city offer", ""},
		{"the client wants a logo", ""},
		{"do an analysis of my week", ""},
		{"read the docs", ""},
		{"extract the main points from this article", ""},
		{"merge these two lists", ""},
		{"annem için bir hediye bul", ""},
		{"raporu öğleden sonra hazırla", "weekly-report"},
		{"zip these files", "archive-tools"},
		{"unzip arc.zip", "archive-tools"},
		{"take a screenshot of the login form in the browser", "browser-use"},
		{"put the meeting in my calendar", "calendar-tools"},
		{"uninstall the desktop app", "computer-use"},
		{"what is the sha256 of this file", "crypto-tools"},
		{"make a chart from sales.csv", "data-analysis"},
		{"start postgres in docker", "docker-services"},
		{"open a pull request on github", "git-ops"},
		{"call this REST API endpoint", "http-api-client"},
		{"resize the photo", "image-tools"},
		{"make a Word document", "office-docs"},
		{"read the invoice pdf", "pdf-tools"},
		{"bu pdf'i \u00f6zetle", "pdf-tools"},
		{"excel tablosu haz\u0131rla", "office-docs"},
		{"show the tables of the sqlite database", "sql-db"},
		{"copy it to the server over ssh", "ssh-remote"},
		{"send an email to Ayse", "email-tools"},
		{"research solid state batteries and cite sources", "web-research"},
	} {
		hits := skillapi.Retrieve(pool, tc.intent, 3, 0)
		names := map[string]bool{}
		for _, h := range hits {
			names[h.Skill.ID] = true
		}
		if tc.want == "" && len(hits) > 0 || tc.want != "" && !names[tc.want] {
			t.Errorf("%q: got %v, want %q", tc.intent, names, tc.want)
		}
	}
}
