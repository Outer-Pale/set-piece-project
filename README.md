# set-piece-project

The Setpiece repository. It holds the platform's services and their contract packages, alongside the design and decision records (`docs/`), the epic folders (`epics/`), the process docs (`docs/process/`) and the scripts that check them.

## Where the code lives

As master ADR 0002 decides, the platform's services are built here, and the chassis and each application have repositories of their own under the `Outer-Pale` org. Harry chose the names on 25 Nov 2026, and on 30 Nov 2026 made this repository the platform repository:

| Repository | Holds | Status |
|---|---|---|
| `Outer-Pale/chassis` | the `@outer-pale/chassis-*` packages, the service template, the reusable workflows (design: `<chassis repo>`) | released as packages on GitHub Packages |
| `Outer-Pale/set-piece-project` (this repository) | the platform's services and their contract packages (design: `<platform repo>`, the "Setpiece repository") | services and platform built through Phase 6 |
| one per application | each product application | after the skeleton |

## Joining the stack from another Compose project

A client that lives in its own repository, such as the alpha front end's session helper, runs in its own Compose project and joins the stack's networks as external networks. It needs nothing in this repository's Compose files and no Kong route.

```yaml
services:
  helper:
    networks: [setpiece_edge]
    secrets: [kong_ca]
secrets:
  kong_ca:
    file: ${SETPIECE_DIR}/secrets/kong_tls.crt
networks:
  setpiece_edge:
    external: true
```

- Join `setpiece_edge` to reach Kong at `https://kong:8443`. Kong routes Keycloak's token, logout and JWKS paths, so a client that only talks to Keycloak through Kong needs no other network. Join `setpiece_idp` only if it must reach Keycloak directly.
- Trust `secrets/kong_tls.crt` as the CA. The certificate `scripts/secrets-init` writes names `localhost`, `kong` and `127.0.0.1`, so the name `kong` verifies. `scripts/secrets-init` never rewrites an existing certificate: in a checkout whose certificate predates `kong` (before 19 Dec 2026), run `scripts/down`, delete `secrets/kong_tls.crt` and `secrets/kong_tls.key`, and run `scripts/up`. Without `scripts/down`, a running Kong isn't recreated and keeps serving the old certificate.
- Stop the outside project first. `scripts/down` cannot remove a network while another project's container is still attached to it.
