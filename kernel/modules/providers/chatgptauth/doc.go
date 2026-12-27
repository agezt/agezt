// SPDX-License-Identifier: MIT

// Package chatgptauth manages the OAuth tokens of the "Sign in with ChatGPT" provider,
// which uses a person's ChatGPT plan instead of an API key. It owns the sign-in and the
// refresh at auth.openai.com, and the token store: one JSON secret in the kernel vault.
//
// There are two kinds of login. A sign-in to AGEZT itself is the one that OpenAI offers to
// open-source apps running on the person's own computer: this install registers and gets a
// client id of its own (official.go). A login of the Codex CLI can be imported; it is
// refreshed with the CLI's public client and works only at the backend of the CLI, which
// OpenAI does not document, so it can stop working at any time.
package chatgptauth
