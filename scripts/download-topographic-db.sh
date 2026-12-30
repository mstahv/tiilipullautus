#!/usr/bin/env bash
# The Topographic Database of Finland (Maastotietokanta, National Land Survey) as a GeoPackage -> data/mtkmaasto.gpkg.
# 23 GB to download, about 76 GB unpacked. Used only for cutting the water and rock areas out of the contours.
# The archive is unpacked while it downloads, so it takes no extra disk; an interrupted download has to start over.
set -euo pipefail
. "$(dirname "$0")/common.sh"
[ -f "$MTK_GPKG" ] && { echo "already there: $MTK_GPKG"; exit 0; }
command -v bsdtar > /dev/null || { echo "bsdtar is missing: apt install libarchive-tools" >&2; exit 1; }
mkdir -p "$(dirname "$MTK_GPKG")"
curl -f --retry 3 https://kartat.kapsi.fi/files/maastotietokanta/geopackage_maasto/mtkmaasto.zip \
  | bsdtar -xOf - '*.gpkg' > "$MTK_GPKG.part"
mv "$MTK_GPKG.part" "$MTK_GPKG"
echo "ready: $MTK_GPKG"
