#!/usr/bin/env bash
# Lays out the generator's fixtures as the fga/ directory fga-init reads (plan 05-23; RESEARCH A3, OQ-5):
#   <dir>/fga/{base.fga,fga.mod,model.json}
#   <dir>/fga/modules/<svc>.fga
# The real fga CLI refuses `../` in fga.mod contents, so the generator copies each service module under fga/modules/
# (deviation recorded in 05-23-SUMMARY). 05-28 re-runs the job on the real service modules.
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
mkdir -p "$dir/fga/modules"
for svc in sample sample-sink; do
  cp "$g/fixtures/fga/$svc.fga" "$dir/fga/modules/$svc.fga"
done
chmod -R a+rX "$dir"
echo "fga tree written to $dir"
