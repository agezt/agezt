// SPDX-License-Identifier: MIT

// Package openairesponses is the provider adapter for "Sign in with ChatGPT": it speaks the
// OpenAI Responses API with the token of a person's ChatGPT plan. It translates AGEZT's
// chat-shaped CompletionRequest to/from Responses items, streams the SSE reply, and
// assembles a single non-streaming CompletionResponse.
//
// A sign-in to AGEZT itself is answered at api.openai.com, as OpenAI documents it for
// open-source apps. A login taken over from the Codex CLI is answered only by the backend
// of the CLI, which is undocumented and may change at any time; it wants the CLI's own
// system prompt (instructions.md, vendored from the Apache-2.0 openai/codex repo).
package openairesponses
