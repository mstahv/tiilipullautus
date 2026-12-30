#!/usr/bin/env bash
# Checks the tools the pipeline needs and downloads the Karttapullautin binary to bin/.
#
#   scripts/setup.sh [--binary-only]
#
# KP_VERSION selects another Karttapullautin release (`pullauta vectortiles` is required; tested with v2.16.1).
set -euo pipefail
. "$(dirname "$0")/common.sh"
KP_VERSION=${KP_VERSION:-v2.16.1}

case "$(uname -s)-$(uname -m)" in
  Linux-aarch64 | Linux-arm64) platform=arm64-linux ;;
  Linux-x86_64) platform=x86_64-linux ;;
  *) echo "The scripts run on Linux (arm64 or x86_64). On a Mac use docker/start.sh." >&2; exit 1 ;;
esac

if [ "${1:-}" != --binary-only ]; then
  missing=0
  check() { # <command> <what for> <how to install>
    if command -v "$1" > /dev/null; then echo "ok       $1"; else echo "MISSING  $1: $2. $3"; missing=1; fi
  }
  check curl "downloads" "apt install curl"
  check python3 "helper scripts" "apt install python3"
  check gdal_translate "cropping the vegetation rasters" "apt install gdal-bin"
  check ogr2ogr "water and rock areas" "apt install gdal-bin"
  check rsync "publishing and moving blocks between machines" "apt install rsync"
  check flock "one run at a time" "apt install util-linux"
  check jbang "merging, clipping and OpenStreetMap tiles" "https://www.jbang.dev/download/ (downloads Java 25 if it is missing)"
  check caddy "viewing the map locally (any web server with Range requests will do)" "apt install caddy"
  python3 -I -c 'from osgeo import osr' 2> /dev/null && echo "ok       python3-gdal" \
    || { echo "MISSING  GDAL for Python: coordinates in progress.py and select-sheets.py. apt install python3-gdal"; missing=1; }
  ((missing)) && echo "Install what is missing before starting a run."
fi

mkdir -p "$ROOT/bin"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
echo "Karttapullautin $KP_VERSION ($platform)"
curl -fsSL -o "$tmp/kp.tgz" "https://github.com/karttapullautin/karttapullautin/releases/download/$KP_VERSION/karttapullautin-$platform.tar.gz"
tar xzf "$tmp/kp.tgz" -C "$tmp"
install -m 755 "$tmp/pullauta" "$ROOT/bin/pullauta"
cp "$tmp/LICENSE" "$ROOT/bin/LICENSE.karttapullautin"
# pullauta writes its default settings to pullauta.ini on the first run, whatever it is asked to do
mkdir "$tmp/ini"
(cd "$tmp/ini" && "$ROOT/bin/pullauta" none.laz > /dev/null 2>&1) || true
[ -s "$tmp/ini/pullauta.ini" ] || { echo "pullauta did not write its default settings" >&2; exit 1; }
if [ -f "$ROOT/bin/pullauta.ini" ]; then echo "bin/pullauta.ini kept as it is"; else cp "$tmp/ini/pullauta.ini" "$ROOT/bin/pullauta.ini"; fi
echo "ready: bin/pullauta, settings in bin/pullauta.ini"
