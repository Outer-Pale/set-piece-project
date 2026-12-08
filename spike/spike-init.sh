#!/usr/bin/env bash
# One-shot spike-init (test overlay only): the K-3 outbox fixture database.
set -Eeuo pipefail
PGPASSWORD=$(cat /run/secrets/postgres_password)
export PGPASSWORD
exec psql -v ON_ERROR_STOP=1 -h postgres -U postgres -d postgres -f /spike/spike-init.sql
