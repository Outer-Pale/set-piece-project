# The platform init image (plan 04-04; CONTEXT D-22): curl, jq, bash and the connector script. Built and signed by
# .github/workflows/init-image.yml; the host pulls it by digest (platform/images/init/pin.env).
# alpine 3.22, index digest resolved from Docker Hub on 2026-12-01.
FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

RUN apk add --no-cache bash curl jq

COPY --chmod=0555 connector-up.sh /usr/local/bin/connector-up.sh

USER 65532:65532
ENTRYPOINT ["/usr/local/bin/connector-up.sh"]
