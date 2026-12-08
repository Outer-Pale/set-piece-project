# ADR 0019 · Supply chain, packaging and release

> **Superseded by** master ADRs 0003 and 0027, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** Helm and the `augur-service` library chart, Flux, Kyverno, and enforcing signatures when a container starts.
> - **Replaced by:** master ADR 0003 and master ADR 0027. Ruling R-11: Compose files, a signed `release.json`, and `scripts/deploy`.
> - **Still stands:** GitHub Packages under the Outer-Pale org, the reusable CI workflow, the base image, the pnpm and Renovate presets, and signed images.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2, 1.3 (R-11) and 4.10. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. Harry chose GitHub Packages (19.1). On 18 Nov he set the owner to the **Outer-Pale** GitHub org.
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. It relies on Helm, Flux and Kyverno. Compose files and a release script replace them; signing can stay, enforcing it at start cannot. Not yet reworked: the text below still describes Kubernetes.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: The reusable workflow path names its owner; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 4 (operations and assurance)
- **Chassis artefacts:** the reusable CI workflow, the base image, the `augur-service` Helm library chart, and the pnpm and Renovate presets
- **Reversal cost:**
  - Medium for the registry and package scope, because every `package.json` names them.
  - Low to medium for the rest.

## Context

The chassis and contract packages are consumed by Setpiece and by app repos. Services ship as images and charts, which operators install. How apps are installed at run time is deferred, along with the app manifest (ADR 0017 was removed on 17 Nov 2026).

The reference code did most of this well:

- keyless cosign signing, BuildKit SBOM and SLSA attestations, verified by consumers
- SHA-pinned actions
- OSV checks that fail only on new vulnerabilities
- Renovate with a release-age delay
- changesets
- the kit pinned by hash

It also had faults:

- GitHub Packages scope renaming (`@augur/x` published as `@owner/augur-x`)
- a 726-line `ci.yml`
- about 40 bespoke scripts

The research brief's minimum is **SLSA Build L2**, keyless cosign signing of the image digest, and an SBOM attestation.

### Decision drivers

1. Every artefact (package, image, chart, app release) is signed and carries provenance, and consumers verify it
2. One reusable CI workflow, owned by the chassis, so every repo's pipeline upgrades by version
3. No scope renaming. The name in `package.json` is the published name
4. Dependency intake is slowed and checked (release age, trust, build scripts)
5. Operators install with standard tools

## Decision

### 19.1 Package registry and scope

**Decision (Harry): GitHub Packages.**

GitHub's npm registry requires the scope to be the owning account. "Package names and scopes must only use lowercase letters" ([GitHub Packages](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry)). So the scope is fixed by where the packages live:

| Owner | Scope | Benefits | Drawbacks |
|---|---|---|---|
| **A. `harry-burton-dev` (where every repo already is)** | `@harry-burton-dev/chassis-core`, `@harry-burton-dev/chassis-http`, … | No new org. Actions in the same account read packages with `GITHUB_TOKEN`, once each package grants the repo access | A long scope. It names a person, not the product |
| B. A new GitHub org whose login is the scope (for example `augur-chassis`) | `@augur-chassis/core`, … | Product-named, short scope | A new org. The chassis repo moves into it. Repos in other accounts need a token to read |
| C. Publish as `@augur/*` and rename to the owner's scope at publish time | `@augur/…` in source | Short names | **Rejected.** This is the reference code's renaming problem |

**Decided (18 Nov 2026): B, with the `Outer-Pale` org.** The chassis repo lives in it, and the scope is the org login in lower case: **`@outer-pale`** (for example `@outer-pale/chassis-core`). The name in `package.json` is the published name, with no renaming. Actions in Outer-Pale repos read packages with `GITHUB_TOKEN`, once each package grants them access. Repos still under `harry-burton-dev` need a `read:packages` token until they move.

#### Consequences of GitHub Packages for the rest of this ADR

- **Publishing:** CI publishes with `GITHUB_TOKEN` (`packages: write`). npm's trusted publishing and provenance exist only on npmjs.org. Instead:
  - Each package tarball is attested with `actions/attest-build-provenance`.
  - Consumers check it with `gh attestation verify` in the reusable workflow.
- **Reading:** every consumer's `.npmrc` maps `@outer-pale:registry=https://npm.pkg.github.com`. Actions in Outer-Pale repos authenticate with `GITHUB_TOKEN`. Hosted Renovate needs a host rule with a token that has `read:packages`; confirm the token type in the skeleton.
- **pnpm trust checks:** `trustPolicy: no-downgrade` keys on npm trust evidence. AUGUR's own packages have none on GitHub Packages, so the scope goes in `trustPolicyExclude`. The setting still applies to every npmjs.org dependency.

### 19.2 CI: one reusable workflow

- `Outer-Pale/augur-chassis/.github/workflows/service.yml` is a **reusable workflow**. Each service repo calls it at a pinned version. Setpiece calls it once per affected service, using Turbo's affected detection (ADR 2).
- It runs:
  - install (frozen lockfile)
  - `pnpm check` (ADR 18's static gates)
  - tests and the conformance suite
  - image build, SBOM, provenance, sign and push
  - chart package, sign and push
- Every action is SHA-pinned. Every job declares `permissions:`. Untrusted `${{ }}` never reaches `run:`. These were kept from augur and are now checked by the workflow itself.
- **SLSA:** GitHub artifact attestations give "SLSA v1.0 Build Level 2" by default, and **Build Level 3** when the build runs in a shared reusable workflow that isolates it ([GitHub](https://docs.github.com/en/actions/concepts/security/artifact-attestations); [SLSA 1.2](https://slsa.dev/spec/v1.2/build-requirements)). L2 is required, and L3 is the target, reached through the reusable workflow.
- OpenSSF Scorecard (`ossf/scorecard-action` 2.5) runs weekly on every repo.

### 19.3 Images

| Stage | Image | Why |
|---|---|---|
| Build | `node:26-slim` (Debian 13 "trixie") | Official, glibc, matches the runtime's libc |
| Runtime | **`gcr.io/distroless/nodejs26-debian13:nonroot`** | No shell or package manager. Non-root by default. Tag verified to exist |
| Rejected | Chainguard `cgr.dev/chainguard/node` | The free tier is "limited to the latest build", and pinned tags are paid |
| Rejected | Alpine | musl, and the reference code's version drift |

- Builds use BuildKit with `--sbom=true --provenance=mode=max` (kept from augur).
- The image digest is signed keyless with **cosign 3** (Fulcio and Rekor, [cosign](https://docs.sigstore.dev/cosign/signing/overview/)).
- `actions/attest-build-provenance` attests it.
- Images are pushed to GHCR by digest.
- Debugging uses `kubectl debug` ephemeral containers, because there is no shell in the image.
- The base image is updated by Renovate, which is the single Node version source (ADR 2, 2.7).

### 19.4 Admission: verify before running

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Kyverno** | CNCF **Graduated** (24 Mar 2026, [CNCF](https://www.cncf.io/announcements/2026/03/24/cloud-native-computing-foundation-announces-kyvernos-graduation/)). `ImageValidatingPolicy` verifies cosign keyless signatures and attestations. It also enforces pod security, such as non-root, a read-only root filesystem and no privilege escalation, which is ADR 1's runtime contract | One more controller in the cluster |
| B. Sigstore policy-controller | Narrow and focused | Signatures only. Released less often (v0.15, Mar 2026) |

**Decided: A.** The `platform` and `apps` namespaces admit only images signed by AUGUR's release workflow identity. Third-party app identities are added when app installation is designed. Pod-security rules are enforced from the same policies.

### 19.5 Charts and platform delivery

- **Helm 4** OCI charts (Helm 4.0, Nov 2025: server-side apply by default, OCI digests; [Helm 4](https://helm.sh/blog/helm-4-released)).
- The chassis publishes a **library chart, `augur-service`**. Each service's chart is a few lines of values, and the library renders:
  - Deployment, probes and `preStop` (ADR 16)
  - security context (ADR 1)
  - secret volumes (ADR 14)
  - default-deny NetworkPolicy
  - migration Job hook (ADR 10)
  - CloudNativePG `Database` and `DatabaseRole` objects
  - NATS user Secret
  - ServiceMonitor
- **Setpiece's platform release** is one umbrella OCI chart at one platform version, signed with cosign.
- **Operators install the platform with Flux** (v2.10, with Helm 4 support): one `OCIRepository` plus a `HelmRelease`, and Flux keeps it reconciled. Flux can later run app installs too, once that is designed. Plain `helm install` stays possible for operators who don't want GitOps. Flux's CNCF status is to be confirmed.

### 19.6 Versioning and release

| Artefact | Mechanism |
|---|---|
| Chassis packages | changesets 3 with a `fixed` group, so there is one chassis version (ADR 4). Published to GitHub Packages from CI, with a build-provenance attestation per tarball |
| Contract packages | changesets, versioned by each owning service |
| Platform release | One version for Setpiece, with a release manifest listing each service's version and image digest, signed. One major per contract generation |
| App releases | Deferred with the app manifest |
| Template | Git tags matching the chassis major (ADR 4, Copier) |

### 19.7 Dependency intake

| Setting | Value | Source |
|---|---|---|
| pnpm | **pnpm 12** (current; pnpm 11 replaced `onlyBuiltDependencies` with `allowBuilds`) | [pnpm build settings](https://pnpm.io/settings/build) |
| `minimumReleaseAge` | 4320 minutes (3 days), with `@outer-pale/*` in `minimumReleaseAgeExclude` so a chassis release reaches services the same day (Harry, 7 Dec 2026) | Matches the reference code's Renovate delay |
| `trustPolicy` | `no-downgrade`: install fails if a package's trust level drops | [pnpm 10.21](https://pnpm.io/blog/releases/10.21) |
| Build scripts | `strictDepBuilds` on, with an explicit `allowBuilds` list | Blocks install scripts by default |
| Renovate | The hosted app. Weekly. Chassis packages grouped, minor and patch automerge on green including conformance. Majors on approval (ADR 4, V-4). 3-day release age | Kept from augur |
| Vulnerabilities | OSV-Scanner 2.7 fails PRs on *new* vulnerabilities, with a full scan nightly. Trivy 0.76 on images. Exceptions expire | Kept from augur |
| Licences | Allowlist checked in CI from `pnpm licenses list`, with notices generated (kept from augur, moved into the chassis) | |

## Consequences

- **Positive:**
  - Every artefact is signed, attested and verified at admission.
  - One CI workflow to upgrade.
  - No scope renaming.
  - Install-script and new-release risk is reduced.
  - Operators get a standard Helm-plus-Flux install.
- **Negative:**
  - GitHub Packages has no npm provenance, so attestations stand in for it. Every consumer needs a registry mapping and a token.
  - Distroless makes debugging rely on ephemeral containers.
  - Kyverno and Flux join the platform.
  - The library chart is chassis code to maintain.
- **Corrections to ADR 2:** pnpm 12 (not 10), ESLint 10 (ESLint 9 has been end of life since Aug 2026), and TypeScript pinned to `<6.1` until typescript-eslint supports TypeScript 7.

### Confirm in the walking skeleton

- An unsigned image is refused by admission.
- A signed image from another workflow identity is refused.
- `gh attestation verify` passes for a chassis package tarball, and fails for a tampered one.
- `copier update` and Renovate bring a service to a new chassis version and its CI stays green.
- Flux installs the platform chart from OCI on a clean k3s.

### Revisit when

- npm or GitHub change how provenance or trusted publishing work.
- An operator needs air-gapped installs. Add image and chart mirroring (augur's `cosign copy` flow).
