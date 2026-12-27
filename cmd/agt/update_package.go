// SPDX-License-Identifier: MIT

package main

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/agezt/agezt/internal/atomicfile"
	"github.com/agezt/agezt/internal/brand"
)

const (
	// updateMaxFile bounds the package and each program in it, unpacked.
	updateMaxFile = 1 << 30
	updateMaxSums = 1 << 20
)

// fetch downloads this machine's package from the address, checks it against the
// SHA256SUMS next to it and unpacks the programs into dir.
func (u *updater) fetch(ctx context.Context, from, dir string, programs []string) error {
	name := fmt.Sprintf("%s-%s-%s.tar.gz", brand.Binary, u.goos, u.goarch)
	if u.goos == "windows" {
		name = strings.TrimSuffix(name, ".tar.gz") + ".zip"
	}
	from = strings.TrimRight(from, "/")
	var sums strings.Builder
	if err := u.download(ctx, from+"/SHA256SUMS", &sums, updateMaxSums); err != nil {
		return err
	}
	want := ""
	for line := range strings.Lines(sums.String()) {
		if f := strings.Fields(line); len(f) == 2 && strings.TrimPrefix(f[1], "*") == name {
			want = f[0]
		}
	}
	if want == "" {
		return fmt.Errorf("%s has no package for this machine (%s)", from, name)
	}

	fmt.Fprintf(u.out, "Downloading %s/%s\n", from, name)
	file := filepath.Join(dir, "package")
	hash := sha256.New()
	err := atomicfile.WriteStream(file, 0o600, func(f io.Writer) error {
		return u.download(ctx, from+"/"+name, io.MultiWriter(f, hash), updateMaxFile)
	})
	if err != nil {
		return err
	}
	if !strings.EqualFold(want, hex.EncodeToString(hash.Sum(nil))) {
		return fmt.Errorf("the checksum of %s does not match", name)
	}
	if u.goos == "windows" {
		return unzipPrograms(file, dir, programs)
	}
	return untarPrograms(file, dir, programs)
}

func (u *updater) download(ctx context.Context, address string, to io.Writer, limit int64) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	resp, err := u.client.Do(req)
	if err != nil {
		return fmt.Errorf("could not download: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("could not download %s: %s", address, resp.Status)
	}
	if err := copyLimited(to, resp.Body, limit); err != nil {
		return fmt.Errorf("could not download %s: %w", address, err)
	}
	return nil
}

func copyLimited(to io.Writer, from io.Reader, limit int64) error {
	n, err := io.Copy(to, io.LimitReader(from, limit+1))
	if err == nil && n > limit {
		err = errors.New("it is too large")
	}
	return err
}

func untarPrograms(file, dir string, programs []string) error {
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	found := 0
	for r := tar.NewReader(gz); ; {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			return allFound(found, programs)
		}
		if err != nil {
			return err
		}
		if h.Typeflag != tar.TypeReg || !slices.Contains(programs, h.Name) {
			continue
		}
		if err := writeProgram(filepath.Join(dir, h.Name), r); err != nil {
			return err
		}
		found++
	}
}

func unzipPrograms(file, dir string, programs []string) error {
	z, err := zip.OpenReader(file)
	if err != nil {
		return err
	}
	defer z.Close()
	found := 0
	for _, entry := range z.File {
		if !entry.Mode().IsRegular() || !slices.Contains(programs, entry.Name) {
			continue
		}
		r, err := entry.Open()
		if err != nil {
			return err
		}
		err = writeProgram(filepath.Join(dir, entry.Name), r)
		if err = errors.Join(err, r.Close()); err != nil {
			return err
		}
		found++
	}
	return allFound(found, programs)
}

func allFound(found int, programs []string) error {
	if found != len(programs) {
		return fmt.Errorf("the package does not hold %s", strings.Join(programs, " and "))
	}
	return nil
}

// writeProgram refuses a name that is there already, so a package cannot hold one
// program twice.
func writeProgram(file string, from io.Reader) error {
	if _, err := os.Lstat(file); err == nil {
		return fmt.Errorf("the package holds %s twice", filepath.Base(file))
	}
	return atomicfile.WriteStream(file, 0o755, func(w io.Writer) error {
		return copyLimited(w, from, updateMaxFile)
	})
}
