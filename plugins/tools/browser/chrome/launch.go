// SPDX-License-Identifier: MIT

package chrome

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/agezt/agezt/kernel/netguard"
	"github.com/agezt/agezt/kernel/platform/sandbox"
)

// process is a browser that this package started.
type process struct {
	cmd  *exec.Cmd
	done chan struct{}
	url  string // of the DevTools connection
}

// portFile is where the browser writes the port on which it listens.
const portFile = "DevToolsActivePort"

func launch(ctx context.Context, program, profileDir, proxyAddr string, width, height int) (*process, error) {
	if err := os.MkdirAll(profileDir, 0o700); err != nil {
		return nil, err
	}
	_ = os.Remove(filepath.Join(profileDir, portFile))
	args := []string{
		"--headless=new",
		"--remote-debugging-port=0",
		"--user-data-dir=" + profileDir,
		fmt.Sprintf("--window-size=%d,%d", width, height),
		"--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
		"--disable-background-networking", "--disable-component-update", "--disable-default-apps",
		"--disable-features=Translate,MediaRouter,OptimizationHints,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable", "--metrics-recording-only",
		"--mute-audio", "--hide-scrollbars", "--password-store=basic", "--use-mock-keychain",
		// All traffic through the proxy, that to this computer too, and none beside it.
		"--proxy-server=http://" + proxyAddr, "--proxy-bypass-list=<-loopback>",
		"--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
	}
	if runtime.GOOS == "linux" {
		args = append(args, "--disable-dev-shm-usage")
		if os.Geteuid() == 0 {
			// As root the browser does not start with its sandbox. A container is run so.
			args = append(args, "--no-sandbox")
		}
	}
	args = append(args, "about:blank")
	cmd := sandbox.Command(program, args...)
	said := &tail{}
	cmd.Stderr = said
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("the browser %s does not start: %w", program, err)
	}
	p := &process{cmd: cmd, done: make(chan struct{})}
	go func() { _ = cmd.Wait(); close(p.done) }()
	for {
		if b, err := os.ReadFile(filepath.Join(profileDir, portFile)); err == nil {
			if lines := strings.Fields(string(b)); len(lines) >= 2 {
				p.url = "ws://127.0.0.1:" + lines[0] + lines[1]
				return p, nil
			}
		}
		select {
		case <-p.done:
			return nil, fmt.Errorf("the browser %s ended at once: %s", program, said.String())
		case <-ctx.Done():
			p.kill()
			return nil, fmt.Errorf("the browser %s did not get ready: %w", program, ctx.Err())
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func (p *process) kill() {
	_ = p.cmd.Process.Kill()
	<-p.done
}

// stop ends the browser, and by force if it does not go by itself.
func (p *process) stop(c *conn) {
	if c != nil {
		defer c.close()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = c.call(ctx, "", "Browser.close", nil, nil)
		cancel()
		select {
		case <-p.done:
			return
		case <-time.After(3 * time.Second):
		}
	}
	p.kill()
}

// tail keeps the end of what the browser says when it cannot start.
type tail struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (t *tail) Write(b []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.b.Write(b)
	if n := t.b.Len(); n > 2000 {
		t.b.Next(n - 2000)
	}
	return len(b), nil
}

func (t *tail) String() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return strings.TrimSpace(t.b.String())
}

// removeDir removes the folder of a browser that has just ended. Windows holds its files a
// little longer.
func removeDir(dir string) {
	for range 20 {
		if os.RemoveAll(dir) == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// remoteURL finds the DevTools connection of a browser that already runs, from its
// address: ws://… as it is, http://host:port by asking.
func remoteURL(ctx context.Context, guard *netguard.Guard, address string) (string, error) {
	if strings.HasPrefix(address, "ws://") || strings.HasPrefix(address, "wss://") {
		return address, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(address, "/")+"/json/version", nil)
	if err != nil {
		return "", err
	}
	res, err := guard.HTTPClient(10 * time.Second).Do(req)
	if err != nil {
		return "", fmt.Errorf("no browser answers at %s: %w", address, err)
	}
	defer res.Body.Close()
	var v struct {
		URL string `json:"webSocketDebuggerUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&v); err != nil || v.URL == "" {
		return "", errors.New("what answers at " + address + " is not a browser")
	}
	return v.URL, nil
}
