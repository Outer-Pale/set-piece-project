#!/usr/bin/env bash
# One-shot pg-init: applies pg/init.base.sql. The superuser password is read here, so it is in
# neither the container's environment nor its command (spec B-6).
set -Eeuo pipefail
PGPASSWORD=$(cat /run/secrets/postgres_password)
export PGPASSWORD
exec psql -v ON_ERROR_STOP=1 -h postgres -U postgres -d postgres -f /pg/init.base.sql
