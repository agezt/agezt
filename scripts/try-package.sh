#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Install a built package the way a user does (get.sh or get.ps1, from a local
# address), then start the daemon in a throwaway home, talk to it and stop it.
#
# Usage: scripts/try-package.sh <dir with the packages and SHA256SUMS> [port]
set -euo pipefail

packages="$(cd "${1:?usage: try-package.sh <packages-dir> [port]}" && pwd)"
port="${2:-18099}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
python=python3
python3 -c "" 2>/dev/null || python=python
"$python" -m http.server "$port" --bind 127.0.0.1 --directory "$packages" >/dev/null 2>&1 &
server=$!
daemon=""
trap 'kill $server $daemon 2>/dev/null || true; rm -rf "$work" || true' EXIT

native() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
export AGEZT_BIN_DIR="$(native "$work/bin")" AGEZT_HOME="$(native "$work/home")"
export AGEZT_DOWNLOAD_URL="http://127.0.0.1:$port"
for _ in $(seq 20); do curl -fs "$AGEZT_DOWNLOAD_URL/SHA256SUMS" >/dev/null && break; sleep 0.5; done

install_it() {
  case "$(uname -s)" in
    # Both shells: Windows ships 5.1, and 7 is what many people use.
    MINGW* | MSYS* | CYGWIN*) "$1" -NoProfile -ExecutionPolicy Bypass -Command "Get-Content -Raw '$(native "$root/get.ps1")' | Invoke-Expression" ;;
    *) sh "$root/get.sh" ;;
  esac
}

echo "== a damaged package is refused"
mkdir "$work/bad"
cp "$packages"/* "$work/bad/"
for f in "$work"/bad/agezt-*; do echo x >> "$f"; done
"$python" -m http.server "$((port + 1))" --bind 127.0.0.1 --directory "$(native "$work/bad")" >/dev/null 2>&1 &
server="$server $!"
for _ in $(seq 20); do curl -fs "http://127.0.0.1:$((port + 1))/SHA256SUMS" >/dev/null && break; sleep 0.5; done
if out="$(AGEZT_DOWNLOAD_URL="http://127.0.0.1:$((port + 1))" install_it powershell 2>&1)"; then
  echo "$out"; echo "a damaged package was installed"; exit 1
fi
echo "$out" | grep -qi "nothing was installed" || { echo "$out"; exit 1; }
[ ! -e "$work/bin/agt" ] && [ ! -e "$work/bin/agt.exe" ]

echo "== install"
install_it powershell
export AGEZT_WEB_ADDR=127.0.0.1:18787 AGEZT_REST_ADDR=off
echo "== start"
"$work/bin/agezt" > "$work/daemon.log" 2>&1 &
daemon=$!
up=""
for _ in $(seq 60); do "$work/bin/agt" status >/dev/null 2>&1 && { up=1; break; }; sleep 0.5; done
[ -n "$up" ] || { cat "$work/daemon.log"; echo "the daemon did not answer"; exit 1; }
"$work/bin/agt" status
curl -fsS "http://127.0.0.1:18787/" | grep -qi "<html" || { cat "$work/daemon.log"; echo "no console"; exit 1; }

echo "== a time zone, on a computer without Go"
env -u GOROOT -u ZONEINFO "$work/bin/agt" schedule add "try" --at 09:00 --tz Europe/Istanbul

echo "== update while it runs"
install_it pwsh

echo "== agt update: nothing to do, then both programs replaced"
ext=""
[ ! -e "$work/bin/agt.exe" ] || ext=.exe
"$work/bin/agt" update | grep -q "up to date"
# An agezt that does not run is what an update has to replace; agt itself runs.
mv "$work/bin/agezt$ext" "$work/bin/agezt$ext.old-1"
echo broken > "$work/bin/agezt$ext"
"$work/bin/agt" update
"$work/bin/agezt" version
"$work/bin/agt" update --check | grep -q "up to date"

echo "== stop"
"$work/bin/agt" shutdown
wait "$daemon" || { cat "$work/daemon.log"; exit 1; }
daemon=""
echo "OK"
