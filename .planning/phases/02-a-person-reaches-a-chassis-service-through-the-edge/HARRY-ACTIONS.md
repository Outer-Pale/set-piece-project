# Phase 2: actions only Harry can take

Written during the unattended run of 1 to 2 Dec 2026. The run carries on around these items; each one names what it unblocks.

## 1. Push chassis tags (done by 7 Dec 2026; blocked 02-03's remaining steps, then 02-14, 02-16, 02-15 and 02-20)

The cloud session cannot create git tags. Its proxy refuses tag pushes and tag-ref writes, and the permission classifier refused creating a release through the API. Run these from a machine with push rights to `Outer-Pale/chassis`:

```bash
git fetch origin && git tag v0.1.0 5b2659d3a71212c73ddd747fd2d83cfb8523d79d && git push origin v0.1.0
```

That starts `base-image.yml`, which builds, signs and attests the chassis base image. Then:

```bash
git tag v0.1.2 486c36ae93a1978fcc6a4a198db818d625923b3d && git push origin v0.1.2
```

(chassis 0.1.2, plan 02-14; callers pin `release.yml@v0.1.2`). Template tags (plan 02-15):

```bash
git tag template-v1 2fdc8264b66fb55eff58e01cc6e39a52a56cb160 && git tag template-v2 11544be2eab2290bfb5572cf4df098ce2702a406 && git push origin template-v1 template-v2
```

Once `v0.1.0` has built the chassis-base image, replace the `TODO(02-15)` upstream digest in `template/` and the `TODO` in `fixtures/svc/Dockerfile` with `ghcr.io/outer-pale/chassis-base@<digest>`. A small chassis PR, which Claude can do once the digest exists.

Chassis 0.1.3 (plan 02-16). Tag at this exact commit, not current main:

```bash
git tag v0.1.3 30c33b2fcb8942edfbaf572375c11126568ea73d && git push origin v0.1.3
```

Alternatively, allow tag pushes for Claude sessions in the environment's GitHub settings. Afterwards, resume plan 02-03 from its "Awaiting" list in the run log: base-image digest, cosign and imagetools checks, then Task 2 (fixture release, lint-workflows).

## 2. D-13: grant each chassis package Actions read access (plan 02-20; done, 02-20 complete 7 Dec 2026)

For each of `@outer-pale/chassis-tsconfig`, `-eslint-config`, `-core`, `-http`, `-db`, `-events`, `-authz` and `-testing`:
1. Open it from https://github.com/orgs/Outer-Pale/packages.
2. Go to Package settings, then Manage Actions access, then Add repository.
3. Pick `Outer-Pale/set-piece-project` with role Read.

Leave the package visibility unchanged. There is no API for this.

Then tell Claude "granted" to resume plan 02-20 at Task 3. Task 3 needs tag `v0.1.3` too (section 1). Its steps:
- trigger `lockfile.yml` so it commits `pnpm-lock.yaml`;
- confirm `services` is green;
- run the three red proofs.

Expect the first real `services` run to trip over the root `package.json` having no `check` script. That is a small fix in the same resume.

## 3. Host runs (plans 02-24, 02-25)

`harry-msi-server` with Phase 1's base stack merged and running, then gate G2.

As of 7 Dec 2026, Phase 1 (PR #27) holds only its re-plan: `compose.base.yaml`, `scripts/up`, `scripts/secrets-init` and `platform/secrets.base.yaml` are not on any branch yet. Plan 02-21 edits those files and 02-22, 02-24 and 02-25 follow it, so all four wait on Phase 1's build. Add `cosign verify` of the chassis-base digest to the 02-24 host run to close 02-03's one deviation.

## For review (not blocking)

- Delete the scratch branches `fixture-lock-bootstrap` and `fixture-lock-bootstrap-out` in `Outer-Pale/chassis` (plan 02-03). The session was refused branch deletion.

- `protobufjs` was added to chassis `allowBuilds` (plan 02-06). Its postinstall only prints a version warning, and the script was read before it was allowed.
- `.work/claude-md-proposal.md` (plan 02-31) holds a proposed project CLAUDE.md change.

- **Chassis 0.1.11 (Harry, 7 Dec 2026):** moved from 0.1.3 to 0.1.11 so the contract gate accepts `/.well-known/jwks.json` (fixed in chassis 0.1.9). This phase now carries the later phases' chassis releases too, and `@outer-pale/*` is in `minimumReleaseAgeExclude`, so a chassis release has no 3-day buffer and is trusted on its own CI.
