#!/usr/bin/env bash
# Lays out the generator's fixtures as a repository tree for fga-init (plan 05-23; RESEARCH A3, OQ-5):
#   <dir>/fga/{base.fga,fga.mod,model.json}
#   <dir>/services/<svc>/src/authz/model.fga
# fga.mod lists ../services/<svc>/src/authz/model.fga, so the real fga CLI is shown the same relative paths the real
# repository has. 05-28 re-runs the job on the real service modules.
set -euo pipefail
if [ "$#" -ne 1 ]; then
  echo "usage: fga-tree.sh <dir>" >&2
  exit 2
fi
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
dir=$1
g="$root/platform/generate/test"
rm -rf "$dir"
mkdir -p "$dir/fga"
cp "$root/fga/base.fga" "$dir/fga/base.fga"
cp "$g/golden/fga.mod" "$dir/fga/fga.mod"
cp "$g/golden/model.json" "$dir/fga/model.json"
for svc in sample sample-sink; do
  mkdir -p "$dir/services/$svc/src/authz"
  cp "$g/fixtures/fga/$svc.fga" "$dir/services/$svc/src/authz/model.fga"
done
chmod -R a+rX "$dir"
echo "fga tree written to $dir"
