# syntax=docker/dockerfile:1
# Build from the workspace root, with the package token as a BuildKit secret (spec REQ-3.3):
#   docker build -f services/sample/Dockerfile --secret id=npm,env=NPM_TOKEN .
# The token reaches the build only through the secret mount and is never written to a layer.

FROM node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build
WORKDIR /repo
RUN npm install --global pnpm@12.25.1
COPY . .
RUN --mount=type=secret,id=npm \
    printf '//npm.pkg.github.com/:_authToken=%s\n' "$(cat /run/secrets/npm)" > /tmp/npmrc \
    && NPM_CONFIG_USERCONFIG=/tmp/npmrc pnpm --filter sample deploy --prod /out \
    ; status=$? ; rm -f /tmp/npmrc ; rm -rf /out/test ; exit $status

# TODO(02-15): replace this line with ghcr.io/outer-pale/chassis-base@sha256:<digest> once tag v0.1.0 has
# built the chassis base image (plan 02-03, "Needs Harry: tags"). The upstream distroless digest it is built from stands in until then.
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:a84242e747fbb5aaaa0180c273b6f7130ca34b3300082192ef58eea96089eb3c AS base
WORKDIR /app
COPY --from=build /out/ /app/
# sample's own event schemas: its subscription checks every record against them (src/subscriptions.ts).
COPY --from=build /repo/contracts/sample/schemas /app/contracts/sample/schemas
COPY --from=build /repo/contracts/sample-sink/schemas /app/contracts/sample-sink/schemas
USER nonroot
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --start-period=60s --retries=3 \
    CMD ["/nodejs/bin/node", "/app/node_modules/@outer-pale/chassis-core/bin/health.js"]

# Test-only target (REQ-3.13): the real routes plus the fixture routes, on their own entry point.
#   docker build --target test -f services/sample/Dockerfile ...
FROM base AS test
COPY services/sample/test/fixtures /app/test/fixtures
CMD ["--import", "@outer-pale/chassis-core/register", "/app/test/fixtures/main.ts"]

# The default target: the last stage, which never copies test/fixtures.
FROM base
CMD ["--import", "@outer-pale/chassis-core/register", "/app/src/main.ts"]
