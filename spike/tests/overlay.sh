# shellcheck shell=bash
# Group overlay: starts the base and the test-only overlay's long-running services.

ov_up() {
  local svcs
  scripts/secrets-init || return 1
  # shellcheck disable=SC2207
  svcs=($(cat platform/services.txt) $(docker compose -f spike/compose.spike.yaml --project-directory . config --format json 2>/dev/null \
    | jq -r '.services | to_entries[] | select((.value.restart // "no") != "no") | .key'))
  echo "waiting on: ${svcs[*]}"
  dco up -d --wait "${svcs[@]}"
}
check overlay-up "base and overlay long-running services healthy" ov_up
