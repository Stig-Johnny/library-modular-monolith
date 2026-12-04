#!/usr/bin/env bash
# CI has already built and tested the pinned SDK output. Build the two immutable candidate images without credentials.
set -euo pipefail
host=${1:?path to the checked Library.Demo Release output}
out=${2:?new build context directory}
revision=$(git rev-parse HEAD)
[[ $revision =~ ^[0-9a-f]{40}$ && ! -e $out ]]
mkdir -p "$out/source" "$out/host/runtimes/linux-x64/native"
git archive HEAD -- LICENSE LICENSE-original package.json apps/node/src docs/architecture tools/verify demo/live-hold.mjs demo/live-hold.html demo/event-stream.mjs demo/library-actions.mjs demo/cloudflare/backend.mjs demo/cloudflare/duplicate-hold.mjs | tar -x -C "$out/source" --exclude='*.test.ts' --exclude='*/fixtures/*'
printf '%s\n' "$revision" > "$out/REVISION"
cp demo/cloudflare/Dockerfile "$out/Dockerfile"
cp -R demo/cloudflare/notices "$out/host/"
cp "$host"/*.dll "$host/Library.Demo.deps.json" "$host/Library.Demo.runtimeconfig.json" "$out/host/"
cp "$host/runtimes/linux-x64/native/libe_sqlite3.so" "$out/host/runtimes/linux-x64/native/"
printf '%s  %s\n' 4dc77b4c5c49be108470ada98911a5db7af9be23e923fdc2d00e2b93f55d70ac "$out/host/runtimes/linux-x64/native/libe_sqlite3.so" | sha256sum --strict -c -
export SOURCE_DATE_EPOCH
SOURCE_DATE_EPOCH=$(git show -s --format=%ct HEAD)
bundle="$RUNNER_TEMP/library-demo-images"
mkdir "$bundle"
printf '%s\n' "$revision" > "$bundle/revision"
docker version --format '{{.Client.Version}} / {{.Server.Version}}'
skopeo --version
for target in node dotnet; do
  name="library-$target:$revision"
  docker build --platform linux/amd64 --network=none --build-arg "SOURCE_DATE_EPOCH=$SOURCE_DATE_EPOCH" --target "$target" -t "$name" "$out"
  image="$bundle/$target.tar"
  skopeo copy "docker-daemon:$name" "oci-archive:$image"
  digest="sha256:$(skopeo inspect --raw "oci-archive:$image" | sha256sum | cut -d' ' -f1)"
  printf '%s\n' "$digest" > "$bundle/$target.digest"
  config=$(skopeo inspect --raw "oci-archive:$image" | jq -er .config.digest)
  # Load the exact retained archive and validate its config identity before starting the smoke.
  tested="library-$target-tested:$revision"
  skopeo copy "oci-archive:$image" "docker-daemon:$tested"
  test "$(docker image inspect --format '{{.Id}}' "$tested")" = "$config"
  start=$(date +%s%3N)
  # The test has access to a private Docker loopback listener only. No port is published to the host.
  container=$(docker run --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m --memory=256m --cpus=0.0625 --cap-drop=ALL --security-opt=no-new-privileges -d "$tested")
  trap 'docker rm -f "$container" >/dev/null' EXIT
  ready=false
  for _ in {1..30}; do
    if docker exec "$container" node --disallow-code-generation-from-strings --input-type=module -e 'const r=await fetch("http://127.0.0.1:8080/health"); if(r.status!==204||r.headers.get("x-library-release")!==process.argv[1])process.exit(1)' "$revision"; then ready=true; break; fi
    sleep 1
  done
  "$ready"
  ready_ms=$(( $(date +%s%3N) - start ))
  docker exec "$container" node --disallow-code-generation-from-strings --input-type=module -e 'const r=await fetch("http://127.0.0.1:8080/demo/duplicate-hold",{method:"POST",body:"{}"}); const x=await r.json(); if(r.status!==200||x.messages.length!==12||!x.state.heldByFirst||x.state.secondSheet!=="Canceled")process.exit(1)'
  peak=$(docker exec "$container" node -p "require('node:fs').readFileSync('/sys/fs/cgroup/memory.peak','utf8').trim()")
  [[ $peak =~ ^[0-9]+$ && $peak -le 268435456 ]]
  printf '%s ready in %s ms, peak %s bytes at 256 MiB / 1⁄16 vCPU, %s\n' "$target" "$ready_ms" "$peak" "$digest" | tee -a "$GITHUB_STEP_SUMMARY"
  if [[ $target == dotnet ]]; then
    for notice in EFCore-LICENSE.txt SQLitePCLRaw-LICENSE.txt SQLitePCLRaw-NOTICE.txt; do
      docker cp "$container:/opt/library/host/notices/$notice" - | tar -xOf - | cmp - "demo/cloudflare/notices/$notice"
    done
  fi
  docker stats --no-stream --format 'Memory {{.MemUsage}}; CPU {{.CPUPerc}}' "$container"
  docker rm -f "$container" >/dev/null
  trap - EXIT
done

artifact="$RUNNER_TEMP/library-demo-images-$revision.tar"
tar -cf "$artifact" -C "$bundle" revision node.digest dotnet.digest node.tar dotnet.tar
test "$(stat -c %s "$artifact")" -le 805306368
sha256sum "$artifact"
