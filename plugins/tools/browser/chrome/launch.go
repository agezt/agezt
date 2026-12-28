// SPDX-License-Identifier: MIT

package chrome

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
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
	said *tail
	line *pipes // to its DevTools
}

// sharedArgs are for every browser that opens a folder. What one of them writes there, the
// next must be able to read.
func sharedArgs(profileDir, proxyAddr string) []string {
	args := []string{
		"--user-data-dir=" + profileDir,
		"--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
		"--disable-background-networking", "--disable-background-mode", "--disable-component-update", "--disable-default-apps",
		"--disable-features=Translate,MediaRouter,OptimizationHints,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,msImplicitSignin,msEdgeImplicitSignin", "--metrics-recording-only",
		"--password-store=basic", "--use-mock-keychain",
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
	return args
}

func launch(ctx context.Context, program, profileDir, proxyAddr string, width, height int) (*process, error) {
	if err := os.MkdirAll(profileDir, 0o700); err != nil {
		return nil, err
	}
	args := append(sharedArgs(profileDir, proxyAddr), "--headless=new", "--remote-debugging-pipe",
		fmt.Sprintf("--window-size=%d,%d", width, height), "--mute-audio", "--hide-scrollbars")
	theirIn, ourOut, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	ourIn, theirOut, err := os.Pipe()
	if err != nil {
		_, _ = theirIn.Close(), ourOut.Close()
		return nil, err
	}
	cmd := sandbox.Command(program)
	args = append(args, inherit(cmd, theirIn, theirOut)...)
	cmd.Args = append(append(cmd.Args, args...), "about:blank")
	p := &process{cmd: cmd, done: make(chan struct{}), said: &tail{}}
	cmd.Stderr = p.said
	p.line = &pipes{in: bufio.NewReaderSize(ourIn, 1<<16), out: ourOut, end: sync.OnceFunc(func() {
		_, _ = ourOut.Close(), ourIn.Close()
	})}
	err = cmd.Start()
	_, _ = theirIn.Close(), theirOut.Close()
	if err != nil {
		p.line.close()
		return nil, fmt.Errorf("the browser %s does not start: %w", program, err)
	}
	go func() { _ = cmd.Wait(); close(p.done) }()
	return p, ctx.Err()
}

// ready waits until the browser answers.
func (p *process) ready(ctx context.Context, c *conn) error {
	err := c.call(ctx, "", "Browser.getVersion", nil, nil)
	if err == nil {
		return nil
	}
	if errors.Is(err, errGone) {
		select {
		case <-p.done:
		case <-time.After(time.Second):
		}
		return fmt.Errorf("the browser %s ended at once: %s", p.cmd.Path, p.said)
	}
	return fmt.Errorf("the browser %s did not get ready: %w", p.cmd.Path, err)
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

// place is an address without what could be a secret in it. Errors go to the model.
func place(address string) string {
	u, err := url.Parse(address)
	if err != nil || u.Host == "" {
		return "the address in the settings"
	}
	return u.Scheme + "://" + u.Host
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
		return "", fmt.Errorf("no browser answers at %s", place(address))
	}
	defer res.Body.Close()
	var v struct {
		URL string `json:"webSocketDebuggerUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&v); err != nil || v.URL == "" {
		return "", errors.New("what answers at " + place(address) + " is not a browser")
	}
	return v.URL, nil
}
