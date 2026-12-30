#!/usr/bin/env bash
# OpenStreetMap roads, buildings and yards of Finland -> out/osm-{roads,buildings,areas}.pmtiles
#
#   scripts/build-osm.sh [--update] [roads] [buildings] [areas]
#
# --update downloads the OpenStreetMap extract again. Without names all three are built, one after another.
#
# The extract (about 0.8 GB) comes from Geofabrik. Temporary files (a few GB) go to PULLAUTIN_TMP (config.env).
set -euo pipefail
. "$(dirname "$0")/common.sh"
update=0; layers=()
for a in "$@"; do
  case $a in
    --update) update=1 ;;
    roads | buildings | areas) layers+=("$a") ;;
    *) usage >&2; exit 2 ;;
  esac
done
((${#layers[@]})) || layers=(roads buildings areas)
pbf=$ROOT/data/osm/finland-latest.osm.pbf
mkdir -p "$ROOT/data/osm" "$ROOT/out"
if [ ! -f "$pbf" ] || ((update)); then
  curl -fL --retry 3 -o "$pbf.part" https://download.geofabrik.de/europe/finland-latest.osm.pbf
  mv "$pbf.part" "$pbf"
fi
tmp=$(mktemp -d "${PULLAUTIN_TMP:-$HOME}/osm-tmp.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
for layer in "${layers[@]}"; do
  output=$ROOT/out/osm-$layer.pmtiles
  # over the finished file only at the end: a map may be reading it
  jbang "$ROOT/planetiler/Osm${layer^}.java" --osm="$pbf" --output="$tmp/new.pmtiles" --tmpdir="$tmp/work"
  mv "$tmp/new.pmtiles" "$output"
  ls -lh "$output"
done
