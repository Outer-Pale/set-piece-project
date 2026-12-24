# Deploy the platform and the alpha on Coolify

The whole Setpiece platform and the alpha front end run as one Coolify resource, from `compose.coolify.yaml`
(OP-465). `pnpm platform:generate` generates that file from `compose.base.yaml` and `compose.services.yaml`.
The `coolify` workflow runs it as Coolify does on every change: `scripts/coolify-up`, then `scripts/coolify-check`.

## Before the first deploy

- **Two domains** pointing at the server: one for sign-in through Kong (`auth.example.com` below) and one for the
  alpha (`alpha.example.com`).
- **Images Coolify can pull.** The service images and the alpha's image are public on GHCR. The signed init image
  `ghcr.io/outer-pale/setpiece-init` is private. Either make it public (Outer-Pale's packages, `setpiece-init`, Package
  settings, Change visibility), or log the server in to `ghcr.io` with a token that can read packages.
- **Memory:** the stack uses about 4 GiB.

## Create the resource

1. In Coolify, go to **New resource**, choose **Docker Compose**, and pick the repository `Outer-Pale/set-piece-project`
   on branch `main`. Set **Docker Compose Location** to `/compose.coolify.yaml`.
2. In the resource's **General** settings, turn on **Preserve Repository During Deployment**. The stack mounts config
   files from the checkout, and `scripts/coolify-up` runs from it.
3. Set **Custom Start Command** to `bash scripts/coolify-up`. Compose reads secret files and the OpenFGA ids when it
   creates the containers, so the stack starts in three steps. First the secrets are written, then the OpenFGA store,
   then everything else. A plain `docker compose up` can't do that.
4. Set the domains:
   - **kong:** `https://auth.example.com:8000`. Coolify's proxy ends HTTPS and forwards to Kong's plain listener.
   - **session:** `https://alpha.example.com:8080`.
5. Set the environment variables:

   | Variable | Value |
   | --- | --- |
   | `PUBLIC_URL` | `https://auth.example.com`: where browsers reach Keycloak, and every token's issuer |
   | `ALPHA_WEB_ORIGIN` | `https://alpha.example.com`: the alpha's origin and its sign-in redirect |
   | `IMAGE_EDGE_AUTH`, `IMAGE_PERMISSIONS`, `IMAGE_SAMPLE`, `IMAGE_SAMPLE_SINK` | optional: the images to run. They default to `deploy/coolify-images.env`. To deploy a signed release, set them from its `release.json` |
   | `ALPHA_IMAGE_TAG` | optional: `main` by default, or `sha-<commit>` |

6. Deploy. The first deploy takes about five minutes.

## People

A deployed realm has no people. The alpha's README, "Deploy on Coolify", step 2, shows how to add one with
`kcadm.sh`. Here the admin password is in `secrets/keycloak_admin_password` in the resource's directory
(`/data/coolify/applications/<uuid>/`), and the Keycloak container is `keycloak-<uuid>` (or `<uuid>-keycloak-1`).

## What to know

- **Secrets:** they are written once into `secrets/` in the resource's directory and kept across redeploys. Back that
  folder up, because the databases' passwords are in it.
- **What this deploy leaves out:** it doesn't run `scripts/deploy`'s cosign checks of a signed release. Images are
  pinned by digest, but Coolify doesn't verify signatures.
- **Rate limits:** Kong rate-limits by the address in `X-Forwarded-For`, which Coolify's proxy sets. Every alpha
  user's `/api` calls come from the helper's one address, so they share one limit.
- **Status:** Coolify may show the resource as degraded, because the one-shot containers (migrations, realm import,
  connectors) exit once they finish.
