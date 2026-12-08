# shellcheck shell=bash
# Group stats: memory per container (A-6). No threshold: Harry judges it at G1 (Q2).

st_a6() {
  local rows n
  # shellcheck disable=SC2046 # one argument per container id
  rows=$(docker stats --no-stream --format '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}' \
    $(docker ps --filter label=com.docker.compose.project=setpiece -q))
  printf 'NAME\tCPU\tMEM USAGE / LIMIT\tMEM %%\n%s\n' "$rows"
  printf '%s\n' "$rows" | awk -F'\t' '{ split($3, a, " / "); v = a[1]; u = v; gsub(/[0-9.]/, "", u); gsub(/[^0-9.]/, "", v)
    m = (u == "GiB") ? v * 1024 : (u == "KiB") ? v / 1024 : v; t += m } END { printf "project total: %.0f MiB\n", t }'
  echo "free -m after:"; free -m
  echo "other containers on this host: $(docker ps -q | wc -l) running in all, $(docker ps --filter label=com.docker.compose.project=setpiece -q | wc -l) of them this project's"
  for c in kafka connect keycloak kong; do
    echo "setpiece-$c-1: $(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "setpiece-$c-1" | grep -E '^(KAFKA_HEAP_OPTS|JAVA_OPTS_KC_HEAP|KONG_NGINX_WORKER_PROCESSES)=' | tr '\n' ' ')"
  done
  n=$(printf '%s\n' "$rows" | grep -c .)
  [ "$n" -eq "$(docker ps --filter label=com.docker.compose.project=setpiece -q | wc -l)" ]
}
check A-6 "docker stats has a row for every running project container" st_a6
