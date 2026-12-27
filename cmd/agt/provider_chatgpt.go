// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"fmt"
	"io"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/controlplane"
)

// cmdProviderChatGPT handles `agt provider chatgpt <login|import|logout|status>`
// — the "Sign in with ChatGPT" subscription provider from the terminal. The
// daemon runs the OAuth redirect listener (127.0.0.1:1455); this command drives
// it over the control plane.
func cmdProviderChatGPT(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintf(stderr, "%s provider chatgpt: subcommand required (%s)\n", brand.CLI, cliProviderChatGPT.listNames())
		return 2
	}
	if sub, ok := cliProviderChatGPT.lookup(args[0]); ok {
		return sub.run(nil, args, stdout, stderr)
	}
	fmt.Fprintf(stderr, "%s provider chatgpt: unknown subcommand %q (there is: %s)\n", brand.CLI, args[0], cliProviderChatGPT.listNames())
	return 2
}

// chatgptLogin starts the OAuth flow, prints the authorize URL for the operator
// to open, and polls until the daemon's 1455 listener completes the exchange.
func chatgptLogin(stdout, stderr io.Writer) int {
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.ProviderOAuthStart, map[string]any{"provider": "chatgpt"})
	if err != nil {
		fmt.Fprintf(stderr, "%s provider chatgpt login: %v\n", brand.CLI, err)
		return 1
	}
	authorize, _ := res["authorize_url"].(string)
	state, _ := res["state"].(string)
	if authorize == "" || state == "" {
		fmt.Fprintf(stderr, "%s provider chatgpt login: daemon returned no authorize URL\n", brand.CLI)
		return 1
	}
	fmt.Fprintf(stdout, "Open this URL in a browser on the daemon host to sign in:\n\n  %s\n\n", authorize)
	fmt.Fprintf(stdout, "(the daemon is listening on 127.0.0.1:1455 for the redirect)\n")
	fmt.Fprintf(stdout, "Your agents then use the allowance of your ChatGPT plan, also when they work on their own.\n\nWaiting…")

	deadline := 90 // ~3 min at 2s
	for i := 0; i < deadline; i++ {
		time.Sleep(2 * time.Second)
		sctx, scancel := context.WithTimeout(context.Background(), 15*time.Second)
		st, err := c.Call(sctx, opapi.ProviderOAuthStatus, map[string]any{"state": state})
		scancel()
		if err != nil {
			continue // transient; keep polling
		}
		switch st["status"] {
		case "done":
			email, _ := st["email"].(string)
			fmt.Fprintf(stdout, "\n✓ connected%s\n", acctSuffix(email))
			chatgptNext(c, st, stdout)
			return 0
		case "error":
			msg, _ := st["error"].(string)
			fmt.Fprintf(stderr, "\n%s provider chatgpt login: %s\n", brand.CLI, msg)
			return 1
		}
		fmt.Fprint(stdout, ".")
	}
	fmt.Fprintf(stderr, "\n%s provider chatgpt login: timed out waiting for authorization\n", brand.CLI)
	return 1
}

func chatgptImport(args []string, stdout, stderr io.Writer) int {
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	path := ""
	if len(args) > 0 {
		path = args[0]
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.ProviderOAuthImport, map[string]any{"path": path})
	if err != nil {
		fmt.Fprintf(stderr, "%s provider chatgpt import: %v\n", brand.CLI, err)
		return 1
	}
	email, _ := res["email"].(string)
	fmt.Fprintf(stdout, "✓ imported the login%s\n", acctSuffix(email))
	sctx, scancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer scancel()
	if st, err := c.Call(sctx, opapi.ProviderOAuthStatus, map[string]any{"state": ""}); err == nil {
		chatgptNext(c, st, stdout)
	}
	return 0
}

// chatgptNext says how to put the plan to work where no model is chosen yet: a sign-in
// alone chooses none, and the first run would fail.
func chatgptNext(c *controlplane.Client, status map[string]any, stdout io.Writer) {
	settings, ok := configValues(c, io.Discard, "")
	if !ok {
		return
	}
	for _, row := range settings {
		m, _ := row.(map[string]any)
		if value, _ := m["value"].(string); m["env"] == brand.EnvPrefix+"MODEL" && value != "" {
			return
		}
	}
	if model, _ := status["default_model"].(string); model != "" {
		fmt.Fprintf(stdout, "\nTo use your plan for everything:\n  %s config set %sPROVIDER chatgpt\n  %s config set %sMODEL %s\n",
			brand.CLI, brand.EnvPrefix, brand.CLI, brand.EnvPrefix, model)
	}
}

func chatgptLogout(stdout, stderr io.Writer) int {
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if _, err := c.Call(ctx, opapi.ProviderOAuthLogout, nil); err != nil {
		fmt.Fprintf(stderr, "%s provider chatgpt logout: %v\n", brand.CLI, err)
		return 1
	}
	fmt.Fprintf(stdout, "disconnected ChatGPT (applied live)\n")
	return 0
}

func chatgptStatus(stdout, stderr io.Writer) int {
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.ProviderOAuthStatus, map[string]any{"state": ""})
	if err != nil {
		fmt.Fprintf(stderr, "%s provider chatgpt status: %v\n", brand.CLI, err)
		return 1
	}
	if connected, _ := res["connected"].(bool); connected {
		email, _ := res["email"].(string)
		fmt.Fprintf(stdout, "connected%s\n", acctSuffix(email))
		if official, ok := res["official"].(bool); ok && !official {
			fmt.Fprintf(stdout, "this is the login of the Codex CLI, which OpenAI does not support here; `%s provider chatgpt login` replaces it\n", brand.CLI)
		}
		// The served model ids are discovered, not fixed — print them so an
		// operator pinning AGEZT_MODEL sees what the backend currently accepts.
		if models := toStringSlice(res["models"]); len(models) > 0 {
			fmt.Fprintf(stdout, "models   : %s\n", strings.Join(models, ", "))
		}
		if def, _ := res["default_model"].(string); def != "" {
			fmt.Fprintf(stdout, "default  : %s\n", def)
		}
	} else {
		fmt.Fprintf(stdout, "not connected — run `%s provider chatgpt login`\n", brand.CLI)
	}
	return 0
}

func acctSuffix(email string) string {
	if strings.TrimSpace(email) == "" {
		return ""
	}
	return " as " + email
}
