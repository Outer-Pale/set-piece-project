# Test client

An unstyled browser client over `sample`, for testing the skeleton's platform rules from a browser: If-Match on every change, an Idempotency-Key that a retry reuses, Problems shown by code, and the failure states of scenario S5. It is a test harness, not a product application, so it lives here beside `platform/e2e` (ADR 0002 gives each product application its own repository). Requirements FE-01 to FE-39 in the front end requirements doc.

Sign-in is mocked: how the browser holds its session is still open (ADR 0024 "Still open"; Harry, 15 Dec 2026, decide later). Until then every call goes to `src/mock.ts`, an in-memory stand-in that keeps sample's rules. Real calls also need redirect URIs and web origins on the Keycloak client `setpiece-edge` and CORS in Kong.

It has its own `pnpm-workspace.yaml` and lockfile, with the root's intake rules, so it installs without the chassis packages from GitHub Packages.

```sh
cd platform/test-client
pnpm install
pnpm dev      # http://localhost:5173
pnpm test     # the API client against the mock
pnpm build
```

In the page, "Fail the next call with" injects one failure (401, 409, 429, 500, 503, 504 or an unknown tenant), and "Have someone else change this example" moves its version on so the next change gets 412.
