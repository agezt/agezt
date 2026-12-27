// SPDX-License-Identifier: MIT

package providers

type OAuthStartOutput struct {
	AuthorizeURL string `json:"authorize_url"`
	State        string `json:"state"`
}
type OAuthStatusOutput struct {
	Status    string `json:"status"`
	Error     string `json:"error"`
	Connected bool   `json:"connected"`
	// Official is false for a login of the Codex CLI, which OpenAI does not support here.
	Official     bool     `json:"official"`
	Email        string   `json:"email"`
	Account      string   `json:"account"`
	Models       []string `json:"models"`
	DefaultModel string   `json:"default_model"`
}
type OAuthImportOutput struct {
	OK           bool     `json:"ok"`
	Connected    bool     `json:"connected"`
	Email        string   `json:"email"`
	Account      string   `json:"account"`
	Models       []string `json:"models"`
	DefaultModel string   `json:"default_model"`
}
type OAuthLogoutOutput struct {
	OK        bool `json:"ok"`
	Connected bool `json:"connected"`
}
