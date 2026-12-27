# syntax=docker/dockerfile:1
# Build from the workspace root, with the package token as a BuildKit secret (spec REQ-3.3):
#   docker build -f services/sample-sink/Dockerfile --secret id=npm,env=NPM_TOKEN .
# The token reaches the build only through the secret mount and is never written to a layer.

FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /repo
RUN npm install --global pnpm@12.25.1
COPY . .
RUN --mount=type=secret,id=npm \
    printf '//npm.pkg.github.com/:_authToken=%s\n' "$(cat /run/secrets/npm)" > /tmp/npmrc \
    && NPM_CONFIG_USERCONFIG=/tmp/npmrc pnpm --filter sample-sink deploy --prod /out \
    ; status=$? ; rm -f /tmp/npmrc ; exit $status

# The chassis base image, built and signed by base-image.yml from tag v0.1.8 (run 47133391858), as the template pins it
# (skeleton review M26).
FROM ghcr.io/outer-pale/chassis-base@sha256:c28435683f9605cf596c785ee8b142396a652a0198203772f6b9e1e03c23c1a4
WORKDIR /app
COPY --from=build /out/ /app/
# sample-sink's own command schemas: its subscription checks every command against them (src/subscriptions.ts).
COPY --from=build /repo/contracts/sample-sink/schemas /app/contracts/sample-sink/schemas
USER nonroot
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --start-period=60s --retries=3 \
    CMD ["/nodejs/bin/node", "/app/node_modules/@outer-pale/chassis-core/bin/health.js"]
CMD ["--import", "@outer-pale/chassis-core/register", "/app/src/main.ts"]
