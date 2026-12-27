// SPDX-License-Identifier: MIT

// Package sendmedia is the agent's proactive media-messaging tool — the
// attachment-carrying sibling of `notify`. It lets a running agent push an
// image, a voice clip or a file (an artifact it produced this run — a chart, a
// rendered image, a spoken summary) out a configured chat channel, alongside an
// optional caption.
//
// Security (mirrors notify, SPEC-04 §1.7): outbound from an agent is an
// injection-adjacent surface, so destinations are PINNED to the operator's own
// pre-configured allowlist — the agent supplies only what to send, an
// optional caption and optionally which channel kind, NEVER a recipient id. What it
// sends is an artifact ref or a file of the workspace (never raw bytes, never a path
// outside it), so a prompt-injected agent can only ever send what it could read anyway,
// and only to the operator's own chats. Gated by the same Edict capability as notify.
//
// Lifecycle: like notify, the tool is registered unbound BEFORE the kernel (and
// its channels) start — so the tool map is never written while the agent loop
// reads it — then Bind wires the media sender, the operator allowlist and the
// artifact resolver once channels exist. Bind/Invoke synchronize on a mutex.
package sendmedia

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	mimetypes "mime"
	"net/http"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/edict"
)

// MediaSender delivers an attachment (plus optional caption) out a named channel
// kind to a specific channel/chat id. The daemon wires it to the live channels'
// Send methods.
type MediaSender func(ctx context.Context, kind, channelID, text string, atts []channel.Attachment) error

// ArtifactResolver resolves a content-addressed artifact ref to its bytes.
type ArtifactResolver func(ref string) ([]byte, error)

// FileReader returns the bytes of a workspace file, or an error for a path outside it.
type FileReader func(ctx context.Context, path string) ([]byte, error)

// Tool implements toolapi.Tool. Constructed unbound via New; the daemon calls Bind
// once the live channels exist. Until bound, Invoke returns a clean error.
type Tool struct {
	mu      sync.RWMutex
	send    MediaSender
	resolve ArtifactResolver
	files   FileReader
	targets map[string][]string // channel kind → operator's allowlisted ids
}

// New returns an unbound sendmedia Tool. Call Bind before runs begin. files reads the
// workspace; nil leaves only artifacts to send.
func New(files FileReader) *Tool { return &Tool{files: files} }

// Bind wires the tool to the media sender, the operator's per-kind allowlist ids
// and the artifact resolver. Kinds with no ids are dropped. A nil sender,
// resolver or empty targets leaves the tool effectively disabled.
func (t *Tool) Bind(send MediaSender, targets map[string][]string, resolve ArtifactResolver) {
	pruned := map[string][]string{}
	for kind, ids := range targets {
		if len(ids) > 0 {
			pruned[kind] = append([]string(nil), ids...)
		}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.send = send
	t.resolve = resolve
	t.targets = pruned
}

func (t *Tool) snapshot() (MediaSender, ArtifactResolver, map[string][]string) {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.send, t.resolve, t.targets
}

func kinds(targets map[string][]string) []string {
	ks := make([]string, 0, len(targets))
	for k := range targets {
		ks = append(ks, k)
	}
	sort.Strings(ks)
	return ks
}

func (t *Tool) Definition() toolapi.ToolDef {
	_, _, targets := t.snapshot()
	avail := strings.Join(kinds(targets), ", ")
	if avail == "" {
		avail = "(none configured yet)"
	}
	return toolapi.ToolDef{
		Name:       "send_media",
		Capability: toolapi.ToolCapability{Name: string(edict.CapNotify)},
		Description: "Send an image, voice clip or file to the operator over a configured chat channel " +
			"(" + avail + "). Name a file of the workspace by its path, or content you produced this run by its " +
			"artifact ref, and optionally add a caption. The media goes ONLY to the operator's " +
			"pre-configured chats; you cannot choose arbitrary recipients. Text-only channels receive just the caption.",
		Effect: toolapi.ToolEffect{
			Class: toolapi.EffectCompensable,
			PredictedEffects: []string{
				"send an outbound media attachment to the operator's configured channel allowlist",
				"may interrupt or notify the operator outside the current run UI",
			},
			AffectedResources: []string{"operator notification channels: " + avail},
			RollbackNotes:     "Sent media cannot be unsent by the daemon; compensate with a follow-up message if needed.",
			Confidence:        0.8,
		},
		InputSchema: json.RawMessage(`{
  "type": "object",
  "properties": {
    "artifact": {
      "type": "string",
      "description": "Artifact ref of the content to send. Give this or path."
    },
    "path": {
      "type": "string",
      "description": "Path of a workspace file to send, such as report.pdf. Give this or artifact."
    },
    "caption": {
      "type": "string",
      "description": "Optional caption / message text to accompany the media."
    },
    "kind": {
      "type": "string",
      "enum": ["image", "audio", "file"],
      "description": "Optional: how to send the artifact. Omit to auto-detect from the content type."
    },
    "channel": {
      "type": "string",
      "description": "Optional: restrict delivery to one channel kind. Omit to send to all configured channels."
    }
  }
}`),
	}
}

func (t *Tool) Invoke(ctx context.Context, input json.RawMessage) (toolapi.Result, error) {
	send, resolve, targets := t.snapshot()
	if send == nil || resolve == nil || len(targets) == 0 {
		return toolapi.Result{Output: "send_media is not configured (no channel with an allowlist)", IsError: true}, nil
	}

	var in struct {
		Artifact string `json:"artifact"`
		Path     string `json:"path"`
		Caption  string `json:"caption"`
		Kind     string `json:"kind"`
		Channel  string `json:"channel"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return toolapi.Result{Output: "invalid input: " + err.Error(), IsError: true}, nil
	}
	ref, path := strings.TrimSpace(in.Artifact), strings.TrimSpace(in.Path)
	if (ref == "") == (path == "") {
		return toolapi.Result{Output: "give either artifact or path: the content to send", IsError: true}, nil
	}

	var data []byte
	var err error
	what := "artifact " + ref
	switch {
	case path == "":
		data, err = resolve(ref)
	case t.files == nil:
		err = errors.New("there is no workspace to read from")
	default:
		data, err = t.files(ctx, path)
	}
	if path != "" {
		what = path
	}
	if err != nil {
		return toolapi.Result{Output: "could not read " + what + ": " + err.Error(), IsError: true}, nil
	}
	if len(data) == 0 {
		return toolapi.Result{Output: what + " is empty", IsError: true}, nil
	}

	att := buildAttachment(data, strings.ToLower(strings.TrimSpace(in.Kind)), path)
	caption := strings.TrimSpace(in.Caption)

	// Resolve which channel kinds to deliver to.
	var deliver []string
	if k := strings.ToLower(strings.TrimSpace(in.Channel)); k != "" {
		if _, ok := targets[k]; !ok {
			return toolapi.Result{Output: fmt.Sprintf("channel %q is not configured; available: %s", k, strings.Join(kinds(targets), ", ")), IsError: true}, nil
		}
		deliver = []string{k}
	} else {
		deliver = kinds(targets)
	}

	sent := 0
	var errs []string
	for _, kind := range deliver {
		for _, id := range targets[kind] {
			if err := send(ctx, kind, id, caption, []channel.Attachment{att}); err != nil {
				errs = append(errs, fmt.Sprintf("%s/%s: %v", kind, id, err))
				continue
			}
			sent++
		}
	}

	if sent == 0 {
		return toolapi.Result{Output: "send_media failed: " + strings.Join(errs, "; "), IsError: true}, nil
	}
	out := fmt.Sprintf("sent %s media to the operator (%d recipient(s) across %s)", att.Kind, sent, strings.Join(deliver, ", "))
	if len(errs) > 0 {
		return toolapi.Result{Output: out + "; but some deliveries FAILED: " + strings.Join(errs, "; "), IsError: true}, nil
	}
	return toolapi.Result{Output: out}, nil
}

// buildAttachment classifies the bytes into an image/audio/file attachment. An
// explicit kind hint wins; otherwise the MIME is sniffed from the content. A workspace
// file keeps its name, and its extension says what the bytes alone do not (a .csv is
// text, a .docx a zip).
func buildAttachment(data []byte, hint, path string) channel.Attachment {
	mime := http.DetectContentType(data)
	if path != "" && !strings.HasPrefix(mime, "image/") {
		if byName := mimetypes.TypeByExtension(strings.ToLower(filepath.Ext(path))); byName != "" {
			mime = byName
		}
	}
	kind := hint
	if kind == "" {
		switch {
		case strings.HasPrefix(mime, "image/"):
			kind = "image"
		case strings.HasPrefix(mime, "audio/"), strings.HasPrefix(mime, "video/"):
			kind = "audio"
		default:
			kind = "file"
		}
	} else if mime == "application/octet-stream" {
		// Sniffing failed (common for audio formats DetectContentType can't read);
		// fall back to a sensible MIME for the hinted kind so the channel tags it.
		switch kind {
		case "image":
			mime = "image/png"
		case "audio":
			mime = "audio/ogg"
		}
	}
	name := "media" + extForMIME(mime, kind)
	if path != "" {
		name = filepath.Base(filepath.FromSlash(path))
	}
	return channel.Attachment{Kind: kind, Data: data, MIME: mime, Filename: name}
}

// extForMIME maps a MIME (or the kind, as a fallback) to a file extension.
func extForMIME(mime, kind string) string {
	switch {
	case strings.Contains(mime, "png"):
		return ".png"
	case strings.Contains(mime, "jpeg"), strings.Contains(mime, "jpg"):
		return ".jpg"
	case strings.Contains(mime, "gif"):
		return ".gif"
	case strings.Contains(mime, "webp"):
		return ".webp"
	case strings.Contains(mime, "ogg"), strings.Contains(mime, "opus"):
		return ".ogg"
	case strings.Contains(mime, "mpeg"), strings.Contains(mime, "mp3"):
		return ".mp3"
	case strings.Contains(mime, "wav"):
		return ".wav"
	case strings.Contains(mime, "pdf"):
		return ".pdf"
	}
	switch kind {
	case "image":
		return ".png"
	case "audio":
		return ".ogg"
	}
	return ".bin"
}
