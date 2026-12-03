# The donor images supply only the pinned executables, notices and two patched OpenSSL libraries.
FROM docker.io/library/node@sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1 AS node-donor
FROM mcr.microsoft.com/dotnet/aspnet@sha256:081617753619f9111e62790524909f9126e2a0fe3846dd0a25a4abd53be8b35f AS dotnet-donor

FROM mcr.microsoft.com/dotnet/runtime-deps@sha256:821008a94985d702b252fde84b4d0af726ea8e73136417f4b05cac38aa04ea18 AS node
WORKDIR /opt/library
COPY --from=dotnet-donor /usr/lib/x86_64-linux-gnu/libcrypto.so.3 /usr/lib/x86_64-linux-gnu/libssl.so.3 /usr/lib/x86_64-linux-gnu/
COPY --from=node-donor /usr/local/bin/node /usr/local/bin/node
COPY --from=node-donor /usr/local/LICENSE /usr/local/share/doc/node/LICENSE
COPY source/ ./
COPY REVISION ./REVISION
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/node","--disallow-code-generation-from-strings","demo/cloudflare/backend.mjs","node"]

FROM node AS dotnet
COPY --from=dotnet-donor /usr/share/dotnet /usr/share/dotnet
COPY host/ ./host/
ENV DOTNET_ROOT=/usr/share/dotnet PATH="/usr/share/dotnet:/usr/local/bin:/usr/bin:/bin" DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 DOTNET_EnableDiagnostics=0 DOTNET_CLI_TELEMETRY_OPTOUT=1
ENTRYPOINT ["/usr/local/bin/node","--disallow-code-generation-from-strings","demo/cloudflare/backend.mjs","dotnet"]
