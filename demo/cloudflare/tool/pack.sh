#!/usr/bin/env bash
# Build the reviewed Linux deployment CLI without executing package scripts.
set -euo pipefail
tool_dir=$(cd "$(dirname "$0")" && pwd)
out=${1:?expected destination archive}
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
cp "$tool_dir/package.json" "$tool_dir/package-lock.json" "$stage/"
cd "$stage"
echo 'b3443790cf6755f525532f10764dac2bad770a2e9a082eb8c2c7007b7cecfc2c  package-lock.json' | sha256sum --strict -c -
npm ci --ignore-scripts --no-audit --no-fund --omit=dev --registry=https://registry.npmjs.org
npm audit signatures
npm audit --omit=dev --audit-level=low
tar --sort=name --format=gnu --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - node_modules package-lock.json package.json | gzip -n > "$out"
echo "73e7bec367604c8657b02a5eadff2d59e4b3dd0b0e36195d52e62bfcdd8bc673  $out" | sha256sum --strict -c -
