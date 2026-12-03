#!/usr/bin/env bash
# CI has already built and tested the pinned SDK output. Build the two immutable candidate images without credentials.
set -euo pipefail
host=${1:?path to the checked Library.Demo Release output}
out=${2:?new build context directory}
revision=$(git rev-parse HEAD)
[[ $revision =~ ^[0-9a-f]{40}$ && ! -e $out ]]
mkdir -p "$out/source" "$out/host/runtimes/linux-x64/native"
git archive HEAD -- package.json apps/node/src docs/architecture tools/verify demo/live-hold.mjs demo/live-hold.html demo/event-stream.mjs demo/library-actions.mjs demo/cloudflare/backend.mjs demo/cloudflare/duplicate-hold.mjs | tar -x -C "$out/source" --exclude='*.test.ts' --exclude='*/fixtures/*'
printf '%s\n' "$revision" > "$out/REVISION"
cp demo/cloudflare/Dockerfile "$out/Dockerfile"
cp "$host"/*.dll "$host/Library.Demo.deps.json" "$host/Library.Demo.runtimeconfig.json" "$out/host/"
cp "$host/runtimes/linux-x64/native/libe_sqlite3.so" "$out/host/runtimes/linux-x64/native/"
printf '%s  %s\n' 4dc77b4c5c49be108470ada98911a5db7af9be23e923fdc2d00e2b93f55d70ac "$out/host/runtimes/linux-x64/native/libe_sqlite3.so" | sha256sum --strict -c -
export SOURCE_DATE_EPOCH
SOURCE_DATE_EPOCH=$(git show -s --format=%ct HEAD)
for target in node dotnet; do
  name="library-$target:$revision"
  docker build --platform linux/amd64 --network=none --build-arg "SOURCE_DATE_EPOCH=$SOURCE_DATE_EPOCH" --target "$target" -t "$name" "$out"
  # The test has access to a private Docker loopback listener only. No port is published to the host.
  container=$(docker run --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m --memory=256m --cpus=0.0625 --cap-drop=ALL --security-opt=no-new-privileges -d "$name")
  trap 'docker rm -f "$container" >/dev/null' EXIT
  ready=false
  for _ in {1..30}; do
    if docker exec "$container" node --disallow-code-generation-from-strings --input-type=module -e 'const r=await fetch("http://127.0.0.1:8080/health"); if(r.status!==204||r.headers.get("x-library-release")!==process.argv[1])process.exit(1)' "$revision"; then ready=true; break; fi
    sleep 1
  done
  "$ready"
  docker exec "$container" node --disallow-code-generation-from-strings --input-type=module -e 'const r=await fetch("http://127.0.0.1:8080/demo/duplicate-hold",{method:"POST",body:"{}"}); const x=await r.json(); if(r.status!==200||x.messages.length!==12||!x.state.heldByFirst||x.state.secondSheet!=="Canceled")process.exit(1)'
  docker stats --no-stream --format 'Memory {{.MemUsage}}; CPU {{.CPUPerc}}' "$container"
  docker rm -f "$container" >/dev/null
  trap - EXIT
done
