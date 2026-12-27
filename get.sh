#!/bin/sh
# SPDX-License-Identifier: MIT
# Install or update AGEZT for the current user on Linux or macOS. Needs no root
# and no Go. Downloads the package for this machine, checks its SHA-256 and puts
# agezt and agt in ~/.local/bin.
#
#   curl -fsSL https://raw.githubusercontent.com/agezt/agezt/main/get.sh | sh
#
# AGEZT_VERSION=v1.2.0  install that release instead of the newest
# AGEZT_BIN_DIR=<dir>   install there
# AGEZT_DOWNLOAD_URL    take the package and SHA256SUMS from this address (mirrors)
set -eu

fail() { echo "agezt: $*" >&2; exit 1; }

# In a function, so that a download cut off half way runs nothing.
main() {
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) fail "no package for $(uname -s). On Windows use get.ps1; elsewhere build from source." ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "no package for $(uname -m); build from source." ;;
  esac
  bin_dir="${AGEZT_BIN_DIR:-$HOME/.local/bin}"
  name="agezt-$os-$arch.tar.gz"
  releases=https://github.com/agezt/agezt/releases
  if [ -n "${AGEZT_DOWNLOAD_URL:-}" ]; then
    url="$AGEZT_DOWNLOAD_URL"
  elif [ -n "${AGEZT_VERSION:-}" ]; then
    url="$releases/download/$AGEZT_VERSION"
  else
    url="$releases/latest/download"
  fi

  command -v curl >/dev/null 2>&1 || fail "curl is needed"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading $name"
  curl -fsSL "$url/$name" -o "$tmp/$name" || fail "could not download $url/$name"
  curl -fsSL "$url/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "could not download $url/SHA256SUMS"

  want="$(awk -v n="$name" '$2 == n || $2 == "*" n { print $1 }' "$tmp/SHA256SUMS")"
  if command -v sha256sum >/dev/null 2>&1; then
    have="$(sha256sum "$tmp/$name" | cut -d' ' -f1)"
  else
    have="$(shasum -a 256 "$tmp/$name" | cut -d' ' -f1)"
  fi
  [ -n "$want" ] && [ "$want" = "$have" ] || fail "the checksum of $name does not match; nothing was installed"

  tar -C "$tmp" -xzf "$tmp/$name" agezt agt
  mkdir -p "$bin_dir"
  # Copy next to the target, then rename: a running daemon keeps its old file.
  for cmd in agezt agt; do
    cp "$tmp/$cmd" "$bin_dir/.$cmd.new"
    chmod 755 "$bin_dir/.$cmd.new"
    mv -f "$bin_dir/.$cmd.new" "$bin_dir/$cmd"
  done
  echo "Installed $("$bin_dir/agt" version) in $bin_dir"

  case ":$PATH:" in
    *":$bin_dir:"*) ;;
    *) echo "Add it to your PATH:  export PATH=\"$bin_dir:\$PATH\"" ;;
  esac
  echo "New here? Run:  agt quickstart"
  echo "Updating? Restart agezt to use the new version. Next time: agt update"
}

main "$@"
