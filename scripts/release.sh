#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Build the downloadable packages: one archive per platform with agezt, agt and
# the license, plus SHA256SUMS. File names carry no version, so that
# releases/latest/download/<name> is a stable address for get.sh and get.ps1.
#
# Usage: VERSION=1.2.0 ./scripts/release.sh <output-dir> [goos/goarch ...]
set -euo pipefail

out="${1:?usage: release.sh <output-dir> [goos/goarch ...]}"
shift
[ $# -gt 0 ] || set -- linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64

mkdir -p "$out"
out="$(cd "$out" && pwd)"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

VERSION="${VERSION:-$(sed -n 's/^var Version = "\(.*\)"$/\1/p' internal/brand/brand.go)}"
COMMIT="${COMMIT:-$(git rev-parse --short HEAD)}"
# The commit's own time, so the same commit gives the same binaries.
BUILD_TIME="${BUILD_TIME:-$(TZ=UTC git log -1 --date=format-local:%Y-%m-%dT%H:%M:%SZ --format=%cd)}"
brand=github.com/agezt/agezt/internal/brand
ldflags="-s -w -X $brand.Version=$VERSION -X $brand.BuildCommit=$COMMIT -X $brand.BuildTime=$BUILD_TIME"

# Windows has a "python3" that only opens the Store.
python=python3
python3 -c "" 2>/dev/null || python=python

export CGO_ENABLED=0
names=()
for platform in "$@"; do
  goos="${platform%/*}" goarch="${platform#*/}"
  name="agezt-$goos-$goarch" ext=""
  [ "$goos" != windows ] || ext=.exe
  echo "building $name ($VERSION, $COMMIT)"
  rm -rf "${out:?}/$name"
  mkdir -p "$out/$name"
  for cmd in agezt agt; do
    GOOS="$goos" GOARCH="$goarch" go build -trimpath -ldflags "$ldflags" -o "$out/$name/$cmd$ext" "./cmd/$cmd"
  done
  cp LICENSE "$out/$name/"
  if [ "$goos" = windows ]; then
    name="$name.zip"
    (cd "$out/${name%.zip}" && rm -f "../$name" && "$python" -m zipfile -c "../$name" agezt.exe agt.exe LICENSE)
  else
    name="$name.tar.gz"
    tar -C "$out/${name%.tar.gz}" -czf "$out/$name" agezt agt LICENSE
  fi
  rm -rf "${out:?}/agezt-$goos-$goarch"
  names+=("$name")
done
(cd "$out" && sha256sum "${names[@]}" | sed 's/ \*/  /' > SHA256SUMS && cat SHA256SUMS)
