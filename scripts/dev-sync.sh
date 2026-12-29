#!/usr/bin/env bash
# Install unpublished packages into other projects, laid out exactly as a
# registry install would be (the package's `files`, via `bun pm pack`), so a
# project builds and tests against sibling working trees before a release.
# Build each package first. A later `bun install` in a target replaces the
# copies; run this again after one.
#
#   scripts/dev-sync.sh <package-dir>[,<package-dir>...] <project-dir> [...]
#   scripts/dev-sync.sh ../mail_box_components,. ../mcp_pages
set -euo pipefail

[ $# -ge 2 ] || { echo "usage: $0 <package-dir>[,...] <project-dir> [...]" >&2; exit 1; }
IFS=',' read -r -a packages <<< "$1"
shift
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

for pkg in "${packages[@]}"; do
  pkg="$(cd "$pkg" && pwd)"
  name="$(node -p "require('$pkg/package.json').name")"
  (cd "$pkg" && bun pm pack --quiet --destination "$work" >/dev/null)
  tarball="$(ls -t "$work"/*.tgz | head -1)"
  for target in "$@"; do
    target="$(cd "$target" && pwd)"
    [ -d "$target/node_modules" ] || { echo "no node_modules in $target" >&2; exit 1; }
    dest="$target/node_modules/$name"
    rm -rf "$dest"
    mkdir -p "$dest"
    tar -xzf "$tarball" -C "$dest" --strip-components 1
    echo "synced $name -> $target"
  done
  rm -f "$tarball"
done
