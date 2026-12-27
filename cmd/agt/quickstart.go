// SPDX-License-Identifier: MIT

package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/paths"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/controlplane"
	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
	"github.com/agezt/agezt/kernel/settings"
)

// cmdQuickstart implements `agt quickstart` — a one-command, client-side
// onboarding wizard that chains the pieces a new operator needs: sync the
// catalog (offline), pick a provider and model, add the key, connect Telegram,
// and save it all, so the daemon starts with no arguments. No daemon required.
//
// It is deliberately thin glue over the existing surfaces (catalog sync
// --local, provider setup, the creds vault) — the wizard's value is sequencing
// and guidance, not new behaviour.
func cmdQuickstart(args []string, stdout, stderr io.Writer) int {
	if len(args) == 1 && (args[0] == "-h" || args[0] == "--help") {
		fmt.Fprintf(stdout, "usage: %s quickstart\n", brand.CLI)
		fmt.Fprintf(stdout, "interactive first run: pick a provider and model, add its key, connect Telegram\n")
		return 0
	}
	if len(args) > 0 {
		fmt.Fprintf(stderr, "%s quickstart: takes no arguments (got %q)\n", brand.CLI, args[0])
		return 2
	}

	fmt.Fprintf(stdout, "%s quickstart — let's get you running.\n\n", brand.CLI)

	// [1/5] Catalog.
	cat, _ := loadCatalogIfAny(stderr)
	if cat == nil || len(cat.Providers) == 0 {
		fmt.Fprintf(stdout, "[1/5] Reading the list of providers and models from models.dev…\n")
		if code := cmdCatalogSync([]string{"--local"}, io.Discard, stderr); code != 0 {
			return code
		}
		cat, _ = loadCatalogIfAny(stderr)
		if cat == nil || len(cat.Providers) == 0 {
			fmt.Fprintf(stderr, "%s quickstart: catalog still empty after sync\n", brand.CLI)
			return 1
		}
	} else {
		fmt.Fprintf(stdout, "[1/5] Catalog ready (%d providers).\n", len(cat.Providers))
	}

	// [2/5] Existing credentials.
	store, err := openCredsStore(stderr)
	if err != nil {
		return 1
	}
	lookup := catalogCredentialLookup(cat, store.Lookup)
	ready := keyedConfigured(cat, lookup)
	if len(ready) > 0 {
		fmt.Fprintf(stdout, "[2/5] Already configured: %s\n", strings.Join(ready, ", "))
	} else {
		fmt.Fprintf(stdout, "[2/5] No provider keys yet.\n")
	}

	// [3/5] Choose a provider and (if needed) add its key.
	fmt.Fprintf(stdout, "[3/5] Which provider do you want to use?\n")
	fmt.Fprintf(stdout, "      For example anthropic, openai, google or deepseek, with a key from them;\n")
	fmt.Fprintf(stdout, "      or %s for the models Ollama runs on this computer, without a key;\n", catalog.OllamaProviderID)
	fmt.Fprintf(stdout, "      or chatgpt to use the plan you pay for there.\n")
	pid, p, ok := chooseProvider(cat, ready, stdout)
	if !ok {
		fmt.Fprintf(stderr, "%s quickstart: no provider chosen\n", brand.CLI)
		return 2
	}

	if len(p.Env) > 0 && !p.HasCredentials(lookup) {
		shared := cat.DuplicateCredentialEnvs()
		for _, env := range p.Env {
			if _, _, ok := providerCredentialStored(store, shared, pid, env); ok {
				continue
			}
			if code := promptProviderCredential(store, pid, env, stdout, stderr); code != 0 {
				return code
			}
		}
	} else if len(p.Env) == 0 {
		fmt.Fprintf(stdout, "      %s is keyless (local) — nothing to add.\n", pid)
	} else {
		fmt.Fprintf(stdout, "      %s already has its key.\n", pid)
	}

	model, ok := chooseModel(p, stdout)
	if !ok {
		fmt.Fprintf(stderr, "%s quickstart: no model chosen\n", brand.CLI)
		return 2
	}

	// Settings go to the daemon when one runs, else straight to its store, where
	// it finds them at its first start. No environment variables either way.
	set, err := openSetupTarget(stderr)
	if err != nil {
		fmt.Fprintf(stderr, "%s quickstart: %v\n", brand.CLI, err)
		return 1
	}
	choices := [][2]string{{"PROVIDER", pid}, {"MODEL", model}}
	if set.newHome && set.get("POLICY_PROFILE") == "" {
		choices = append(choices, [2]string{"POLICY_PROFILE", "guarded"})
	}

	fmt.Fprintf(stdout, "[4/5] Telegram\n")
	if set.get("TELEGRAM_TOKEN") != "" {
		fmt.Fprintf(stdout, "      Already set up.\n")
	} else if token, chat, ok := connectTelegram(set.get("TELEGRAM_API_BASE"), prompt(stdout), stdout); ok {
		choices = append(choices, [2]string{"TELEGRAM_TOKEN", token}, [2]string{"TELEGRAM_CHAT_ID", chat})
	}
	for _, c := range choices {
		if err := set.save(brand.EnvPrefix+c[0], c[1]); err != nil {
			fmt.Fprintf(stderr, "%s quickstart: saving %s%s: %v\n", brand.CLI, brand.EnvPrefix, c[0], err)
			return 1
		}
	}
	telegram := choices[len(choices)-1][0] == "TELEGRAM_CHAT_ID"

	fmt.Fprintf(stdout, "\n[5/5] Saved: provider %s, model %s.\n", pid, model)
	if set.get("POLICY_PROFILE") == "guarded" {
		fmt.Fprintf(stdout, "      Your assistant will ask before it runs commands, changes things on the web\n")
		fmt.Fprintf(stdout, "      or installs tools.\n")
	}
	switch {
	case set.client == nil:
		fmt.Fprintf(stdout, "\nStart it:\n  %s\n", brand.Binary)
	case telegram:
		fmt.Fprintf(stdout, "\nThe model is live. Restart the daemon to bring the bot up.\n")
	default:
		fmt.Fprintf(stdout, "\nThe running daemon already uses it.\n")
	}
	if telegram {
		fmt.Fprintf(stdout, "\nThen send your bot a first message, for example:\n")
		fmt.Fprintf(stdout, "  Tell me three things you can take over for me.\n")
	} else {
		fmt.Fprintf(stdout, "\nThen give it a first job:\n  %s run \"what can you do for me?\"\n", brand.CLI)
	}
	fmt.Fprintf(stdout, "\nIf something is off: %s doctor, %s provider check.\n", brand.CLI, brand.CLI)
	return 0
}

// chooseProvider asks until the answer is a provider that can be used, or empty.
func chooseProvider(cat *catalog.Catalog, ready []string, stdout io.Writer) (string, *catalog.Provider, bool) {
	def, question := "", "      provider: "
	if len(ready) > 0 {
		def = ready[0]
		question = fmt.Sprintf("      provider [%s]: ", def)
	}
	for {
		pid := strings.ToLower(prompt(stdout)(question))
		if pid == "" {
			pid = def
		}
		if pid == "" {
			return "", nil, false
		}
		if pid == catalog.OllamaProviderID || pid == "ollama" {
			p, err := findLocalModels()
			if err == nil && len(p.Models) > 0 {
				return p.ID, p, true
			}
			if err != nil {
				fmt.Fprintf(stdout, "      Ollama does not answer on this computer. Install it from https://ollama.com,\n")
				fmt.Fprintf(stdout, "      start it, and get a model. Or name another provider.\n")
			} else {
				fmt.Fprintf(stdout, "      Ollama has no model yet. Get one with `ollama pull <model>`, or name another\n      provider.\n")
			}
			continue
		}
		if pid == "chatgpt" && !slices.Contains(ready, pid) {
			// The daemon takes the answer of the sign-in, so it has to run.
			fmt.Fprintf(stdout, "      Sign in first: start %s, then run `%s provider chatgpt login`.\n", brand.Binary, brand.CLI)
			fmt.Fprintf(stdout, "      After that, start this again. Or name another provider.\n")
			continue
		}
		if p, ok := cat.Providers[pid]; ok {
			return pid, p, true
		}
		fmt.Fprintf(stdout, "      There is no provider %q.", pid)
		if near := suggestProviders(cat, pid); len(near) > 0 {
			fmt.Fprintf(stdout, " Did you mean %s?", strings.Join(near, ", "))
		}
		fmt.Fprintf(stdout, "\n")
	}
}

// findLocalModels asks Ollama for its models and keeps them in the catalog, through the
// daemon when one runs: it has to learn about them too.
func findLocalModels() (*catalog.Provider, error) {
	base, err := paths.BaseDir()
	if err != nil {
		return nil, err
	}
	endpoint := os.Getenv(brand.EnvPrefix + "OLLAMA_ENDPOINT")
	if endpoint == "" {
		endpoint = catalog.DefaultOllamaEndpoint
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if c := dialpkg.NewAtBase(base, io.Discard); c != nil {
		if _, err := c.Call(ctx, opapi.CatalogDiscover, map[string]any{"endpoint": endpoint}); err != nil {
			return nil, err
		}
	}
	found, err := catalog.DiscoverOllama(ctx, endpoint)
	if err != nil {
		return nil, err
	}
	if err := catalog.NewStore(filepath.Join(base, "catalog")).SaveLocal(found, "ollama@"+endpoint); err != nil {
		return nil, err
	}
	return found.Providers[catalog.OllamaProviderID], nil
}

// prompt asks one question and returns the trimmed answer.
func prompt(stdout io.Writer) func(string) string {
	return func(q string) string {
		fmt.Fprint(stdout, q)
		return strings.TrimSpace(readLine(stdin()))
	}
}

// chooseModel asks which model to use. There is no default on purpose: models
// differ widely in price, and the owner picks.
func chooseModel(p *catalog.Provider, stdout io.Writer) (string, bool) {
	models := make([]*catalog.Model, 0, len(p.Models))
	for _, m := range p.Models {
		if m.ToolCall {
			models = append(models, m)
		}
	}
	sort.Slice(models, func(i, j int) bool {
		if models[i].Release != models[j].Release {
			return models[i].Release > models[j].Release
		}
		if models[i].Release == "" { // no dates, as for a ChatGPT plan: gpt-6 before gpt-5
			return models[i].ID > models[j].ID
		}
		return models[i].ID < models[j].ID
	})
	const shown = 10
	total := len(models)
	if total > shown {
		models = models[:shown]
	}
	if total > 0 {
		fmt.Fprintf(stdout, "      Which model? The newest that can use tools:\n")
		for i, m := range models {
			price := ""
			if m.Cost != nil && (m.Cost.Input > 0 || m.Cost.Output > 0) {
				price = fmt.Sprintf("  $%g in, $%g out per million tokens", m.Cost.Input, m.Cost.Output)
			}
			fmt.Fprintf(stdout, "        %2d  %s%s\n", i+1, m.ID, price)
		}
		if total > shown {
			fmt.Fprintf(stdout, "      %d more in: %s catalog list\n", total-shown, brand.CLI)
		}
	}
	ask := prompt(stdout)
	for range 3 {
		answer := ask("      number or model id: ")
		if n, err := strconv.Atoi(answer); err == nil && n >= 1 && n <= len(models) {
			return models[n-1].ID, true
		}
		// A provider that lists nothing, such as a local runtime, takes any name.
		if _, ok := p.Models[answer]; ok || (answer != "" && len(p.Models) == 0) {
			return answer, true
		}
		if answer == "" {
			fmt.Fprintf(stdout, "\n")
			continue
		}
		fmt.Fprintf(stdout, "      %s has no model %q.\n", p.ID, answer)
	}
	return "", false
}

// setupTarget is where quickstart writes settings.
type setupTarget struct {
	client  *controlplane.Client // nil when no daemon runs
	store   *settings.Store
	vault   *creds.Store
	newHome bool // no daemon has ever run here
}

func openSetupTarget(stderr io.Writer) (*setupTarget, error) {
	base, err := paths.BaseDir()
	if err != nil {
		return nil, err
	}
	t := &setupTarget{store: settings.NewStore(base), vault: creds.NewStore(base)}
	if err := errors.Join(t.store.Load(), t.vault.Load()); err != nil {
		return nil, err
	}
	_, statErr := os.Stat(filepath.Join(base, "journal"))
	t.newHome = errors.Is(statErr, fs.ErrNotExist)
	// The probe is silent: "no daemon yet" is the normal case here.
	t.client = dialpkg.NewAtBase(base, io.Discard)
	return t, nil
}

// get reads a setting as the daemon would find it at its next start.
func (t *setupTarget) get(name string) string {
	name = brand.EnvPrefix + name
	if v := os.Getenv(name); v != "" {
		return v
	}
	if v, ok := t.store.Get(name); ok && v != "" {
		return v
	}
	return t.vault.Get(name)
}

func (t *setupTarget) save(name, value string) error {
	if t.client != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_, err := t.client.Call(ctx, opapi.ConfigSet, map[string]any{"name": name, "value": value})
		return err
	}
	if name == brand.EnvPrefix+"TELEGRAM_TOKEN" {
		if err := t.vault.Set(name, value); err != nil {
			return err
		}
		return t.vault.Save()
	}
	t.store.Set(name, value)
	return t.store.Save()
}

// keyedConfigured returns the ids of catalog providers that require a key and
// have one set (via the given lookup). Keyless providers are excluded — the
// point is "what can you already authenticate as?".
func keyedConfigured(cat *catalog.Catalog, lookup func(string) string) []string {
	var out []string
	for _, p := range cat.ProviderList() {
		if len(p.Env) > 0 && p.HasCredentials(lookup) {
			out = append(out, p.ID)
		}
	}
	sort.Strings(out)
	return out
}

// stdin is indirected so tests can stub it. It hands out one buffered reader for
// the life of the input: a fresh one per question would swallow the answers that
// were already piped in.
var stdin = func() io.Reader {
	if stdinReader == nil || stdinFile != os.Stdin {
		stdinFile, stdinReader = os.Stdin, bufio.NewReader(os.Stdin)
	}
	return stdinReader
}

var (
	stdinFile   *os.File
	stdinReader *bufio.Reader
)

func readLine(r io.Reader) string {
	br, ok := r.(*bufio.Reader)
	if !ok {
		br = bufio.NewReader(r)
	}
	line, _ := br.ReadString('\n')
	return strings.TrimRight(line, "\r\n")
}
