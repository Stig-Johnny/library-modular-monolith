# Build only from the prepared release context. Pins are linux/amd64. See docs/security/cloudflare-release.md.
# 'source' contains /apps/node/src, /demo, /docs/architecture and the TypeScript-free G5 readers/config.
FROM docker.io/library/node@sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1 AS node
WORKDIR /opt/library
COPY source/ ./
COPY REVISION ./REVISION
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["node","--disallow-code-generation-from-strings","demo/cloudflare/backend.mjs","node"]

FROM mcr.microsoft.com/dotnet/aspnet@sha256:081617753619f9111e62790524909f9126e2a0fe3846dd0a25a4abd53be8b35f AS dotnet
WORKDIR /opt/library
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/LICENSE /usr/local/share/doc/node/LICENSE
COPY --from=node /opt/library/ ./
COPY host/ ./host/
ENV DOTNET_EnableDiagnostics=0 DOTNET_CLI_TELEMETRY_OPTOUT=1
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["node","--disallow-code-generation-from-strings","demo/cloudflare/backend.mjs","dotnet"]
