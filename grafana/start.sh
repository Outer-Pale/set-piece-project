#!/usr/bin/env bash
# otel-lgtm's command: turns on Grafana's email when the operator has set it up (docs/coolify.md, "Alerts by email").
# Grafana refuses to start on a contact point with no address, or an empty sender, so until all are set email is off.
set -eu
missing=
for v in ALERT_EMAIL_TO SMTP_HOST SMTP_FROM; do
  [ -n "${!v:-}" ] || missing="$missing $v"
done
# Nor may a sender Grafana would refuse, such as "Name <a@example.com>", take all monitoring down with it.
[ -z "${SMTP_FROM:-}" ] || [[ $SMTP_FROM =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || missing="$missing SMTP_FROM (not a plain address)"
if [ -z "$missing" ]; then
  export GF_SMTP_ENABLED=true GF_SMTP_FROM_ADDRESS=$SMTP_FROM
  echo "setpiece: alerts go out by email"
else
  export GF_SMTP_ENABLED=false ALERT_EMAIL_TO=nobody@localhost
  echo "setpiece: alerts are not emailed; not set:$missing"
fi
exec /otel-lgtm/run-all.sh
