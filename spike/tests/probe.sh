# shellcheck shell=bash
# Group probe: prints facts about the Docker host. Never fails.

echo "DOCKER_VERSION: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo "COMPOSE_VERSION: $(docker compose version --short 2>&1)"
echo "KERNEL: $(uname -r)"
echo "CPUS: $(nproc)"
free -m
echo "RUNNING_CONTAINERS: $(docker ps -q | wc -l)"
echo "NETWORKS: $(docker network ls -q | wc -l)"
echo "DAEMON_JSON: $(cat /etc/docker/daemon.json 2>/dev/null || echo absent)"
echo "SHELLCHECK: $(command -v shellcheck || echo absent)"
echo "HOST_IPV4: $(hostname -I 2>/dev/null || echo unknown)"
_pk=${KONG_PUBLISH_PORT:-443}; _pf=${FLUENT_PORT:-24224}; _pg=${GRAFANA_PORT:-3000}
if [ -f .env ]; then
  _pk=$(awk -F= '$1=="KONG_PUBLISH_PORT"{print $2}' .env | tail -n1); _pk=${_pk:-443}
  _pf=$(awk -F= '$1=="FLUENT_PORT"{print $2}' .env | tail -n1); _pf=${_pf:-24224}
  _pg=$(awk -F= '$1=="GRAFANA_PORT"{print $2}' .env | tail -n1); _pg=${_pg:-3000}
fi
for _p in "$_pk" "$_pf" "$_pg"; do
  if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$_p\$"; then echo "PORT $_p taken"; else echo "PORT $_p free"; fi
done
echo "PORTS: kong=$_pk fluent=$_pf grafana=$_pg"
unset _pk _pf _pg _p
