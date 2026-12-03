# Build only from the prepared release context. Both FROM inputs must be reviewed amd64 image digests.
# 'source' contains /apps/node/src, /demo, /docs/architecture and the TypeScript-free G5 readers/config.
ARG NODE_RUNTIME
ARG ASPNET_RUNTIME
FROM ${NODE_RUNTIME} AS node
WORKDIR /opt/library
COPY source/ ./
COPY REVISION ./REVISION
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["node","--disallow-code-generation-from-strings","demo/cloudflare/backend.mjs","node"]

FROM ${ASPNET_RUNTIME} AS dotnet
WORKDIR /opt/library
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /opt/library/ ./
COPY host/ ./host/
ENV DOTNET_EnableDiagnostics=0 DOTNET_CLI_TELEMETRY_OPTOUT=1
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["node","--disallow-code-generation-from-strings","demo/cloudflare/backend.mjs","dotnet"]
