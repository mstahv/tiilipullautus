#!/usr/bin/env bash
# Publishes the map to a web server with rsync:
#
#   viewer/          -> $PUBLISH_TARGET/
#   out/*.pmtiles    -> $PUBLISH_TARGET/tiles/      (pullautin, osm-roads, osm-buildings, osm-areas)
#
#   scripts/publish.sh [--viewer-only]
#
# config.env: PUBLISH_TARGET (rsync destination), PUBLISH_URL (public address, for the check at the end) and
# MML_PROXY_URL (your own mml-proxy, so that the API key of the base map does not end up on the page).
# The web server has to support Range requests. Nothing is deleted from the server.
set -euo pipefail
. "$(dirname "$0")/common.sh"
cd "$ROOT"
: "${PUBLISH_TARGET:?set PUBLISH_TARGET in config.env}" "${MML_PROXY_URL:?set MML_PROXY_URL in config.env (see mml-proxy/README.md)}"

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp viewer/*.html viewer/*.js "$tmp/"
# the published page gets settings of its own: config.local.js may have the API key
printf 'export default { mmlProxy: "%s", progressLink: %s };\n' "${MML_PROXY_URL%/}" "${PROGRESS_LINK:-false}" > "$tmp/config.local.js"
# modules get a version (?v=), or browsers could combine old cached files with new ones
version=$(git rev-parse --short HEAD 2> /dev/null || true)-$(cat "$tmp"/*.js | cksum | cut -d' ' -f1)
sed -i -E "s#((from |import\()\"\./[A-Za-z0-9_.-]+\.js)\"#\1?v=$version\"#g" "$tmp"/*.html "$tmp"/*.js
grep -q "style.js?v=$version" "$tmp/index.html" || { echo "versioning the modules failed" >&2; exit 1; }

# --delay-updates: files change only at the end of the transfer, so open maps never see half a file
if [ "${1:-}" != --viewer-only ]; then
  for f in pullautin osm-roads osm-buildings osm-areas; do
    [ -e "out/$f.pmtiles" ] || { echo "out/$f.pmtiles is missing, skipped"; continue; }
    echo "== $f.pmtiles"
    "${RSYNC[@]}" -L --partial --mkpath --info=progress2 "out/$f.pmtiles" "$PUBLISH_TARGET/tiles/"
  done
fi
echo "== viewer"
"${RSYNC[@]}" --mkpath "$tmp/" "$PUBLISH_TARGET/"

[ -n "${PUBLISH_URL:-}" ] || exit 0
echo "== check (206 expected for tiles)"
for p in index.html style.js tiles/pullautin.pmtiles tiles/osm-roads.pmtiles tiles/osm-buildings.pmtiles tiles/osm-areas.pmtiles; do
  echo "$(curl -s -o /dev/null -w '%{http_code}' -r 0-99 "${PUBLISH_URL%/}/$p")  ${PUBLISH_URL%/}/$p"
done
