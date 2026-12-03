#!/usr/bin/env bash
# The isolated CI job supplies the runtime, the built application and Node.
set -euo pipefail
runtime=$1
assembly=$2
node_bin=$3
coproc CSHARP { exec "$runtime" exec "$assembly"; }
pid=$CSHARP_PID
trap 'kill "$pid" 2>/dev/null || true' EXIT
read -r -t 30 startup <&"${CSHARP[0]}"
if [[ ! "$startup" =~ ^Open\ (http://127\.0\.0\.1:[1-9][0-9]*)$ ]]; then
  echo 'The C# host did not report its loopback listener.' >&2
  exit 1
fi
export LIBRARY_TEST_DOTNET_ORIGIN="${BASH_REMATCH[1]}"
"$node_bin" --disallow-code-generation-from-strings --test demo/live-hold.test.mjs demo/library-page.test.mjs
