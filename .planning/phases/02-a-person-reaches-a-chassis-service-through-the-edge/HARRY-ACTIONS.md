# Phase 2: actions only Harry can take

Written during the unattended run of 1 to 2 Dec 2026. The run carries on around these items; each one names what it unblocks.

## 1. Push chassis tags (blocks 02-03's remaining steps, then 02-14, 02-16, 02-15 and 02-20)

The cloud session cannot create git tags. Its proxy refuses tag pushes and tag-ref writes, and the permission classifier refused creating a release through the API. Run these from a machine with push rights to `Outer-Pale/chassis`:

```bash
git fetch origin && git tag v0.1.0 5b2659d3a71212c73ddd747fd2d83cfb8523d79d && git push origin v0.1.0
```

That starts `base-image.yml`, which builds, signs and attests the chassis base image. Then:

```bash
git tag v0.1.2 486c36ae93a1978fcc6a4a198db818d625923b3d && git push origin v0.1.2
```

(chassis 0.1.2, plan 02-14; callers pin `release.yml@v0.1.2`). `v0.1.3` (plan 02-16) will be added here with its commit.

Alternatively, allow tag pushes for Claude sessions in the environment's GitHub settings. Afterwards, resume plan 02-03 from its "Awaiting" list in the run log: base-image digest, cosign and imagetools checks, then Task 2 (fixture release, lint-workflows).

## 2. D-13: grant each chassis package Actions read access (plan 02-20)

For each of the eight `@outer-pale/chassis-*` packages, open Package settings, then Manage Actions access, and add `Outer-Pale/set-piece-project` with read. There is no API for this.

## 3. Host runs (plans 02-24, 02-25)

`harry-msi-server` with Phase 1's base stack merged and running, then gate G2.

## For review (not blocking)

- Delete the scratch branches `fixture-lock-bootstrap` and `fixture-lock-bootstrap-out` in `Outer-Pale/chassis` (plan 02-03). The session was refused branch deletion.

- `protobufjs` was added to chassis `allowBuilds` (plan 02-06). Its postinstall only prints a version warning, and the script was read before it was allowed.
- `.work/claude-md-proposal.md` (plan 02-31) holds a proposed project CLAUDE.md change.
