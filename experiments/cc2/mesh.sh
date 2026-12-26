#!/usr/bin/env bash
set -euo pipefail
out=${1:?output directory outside the checkout}
dir=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
for pose in A B; do
  edge=false
  if [[ "$pose" == B ]]; then edge=true; fi
  for part in 0 1; do
    openscad --hardwarnings --export-format binstl -D "part=$part" -D "edge=$edge" \
      -o "$out/$pose-$part.stl" "$dir/badge.scad"
  done
done
(cd "$out" && sha256sum A-?.stl B-?.stl)
