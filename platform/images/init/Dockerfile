# The platform init image (plan 04-04; CONTEXT D-22; plan 05-18, D-29): curl, jq, bash, the connector script, the fga CLI,
# the fga-init script and the backup script. Built and signed by
# .github/workflows/init-image.yml; the host pulls it by digest (platform/images/init/pin.env).
# alpine 3.22, index digest resolved from Docker Hub on 2026-12-01.
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

# age, rclone, the Postgres 18 client, GNU tar, flock and coreutils are for backup.sh: its `timeout` has to stop the whole
# attempt, and BusyBox's stops only the first process.
RUN apk add --no-cache bash curl jq age rclone postgresql18-client tar flock coreutils

# The OpenFGA CLI v0.9.0 (sha256 from the release's checksums.txt, 05-RESEARCH): checked by the build, only `fga` kept.
ADD --checksum=sha256:c09b7e843d7015200b91d6a072c2667d04baa8b1792720700ab7c3f99e23a1e9 \
    https://github.com/openfga/cli/releases/download/v0.9.0/fga_0.9.0_linux_amd64.tar.gz /tmp/fga.tgz
RUN tar -xzf /tmp/fga.tgz -C /usr/local/bin fga && chmod 0555 /usr/local/bin/fga && rm /tmp/fga.tgz

COPY --chmod=0555 connector-up.sh /usr/local/bin/connector-up.sh
# The `fga-init` service sets entrypoint: ["/usr/local/bin/fga-init.sh"]; the default stays the connector script.
COPY --chmod=0555 fga-init.sh /usr/local/bin/fga-init.sh
# The nightly backup and its restore; the `backup` service of compose.coolify.yaml sets it as entrypoint.
COPY --chmod=0555 backup.sh /usr/local/bin/backup.sh

USER 65532:65532
ENTRYPOINT ["/usr/local/bin/connector-up.sh"]
