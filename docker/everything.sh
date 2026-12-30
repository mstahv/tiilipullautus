#!/usr/bin/env bash
# Entry point of the all-in-one container, see docker/all-in-one.sh.
set -euo pipefail
cd /pullautin
memory=$(free -m | awk 'NR == 2 {print $2}')
jobs=$(((memory - 1500) / 1800)); ((jobs >= 1)) || jobs=1; ((jobs <= $(nproc))) || jobs=$(nproc)
downloads=8; overlap=$((memory >= 15000 ? 2 : 0)); clip=""; serve=0; area=()
while (($#)); do
  case $1 in
    --jobs) jobs=$2; shift 2 ;;
    --downloads) downloads=$2; shift 2 ;;
    --overlap) overlap=$2; shift 2 ;;
    --clip) clip=1; shift ;;
    --no-clip) clip=0; shift ;;
    --serve) serve=1; shift ;;
    *) area+=("$1"); shift ;;
  esac
done
say() { echo "$(date +%H:%M) $*"; }

mkdir -p /data/out
ln -sfn /data/out out
center=""
if ((!serve)); then
  scripts/select-sheets.py ${area[@]+"${area[@]}"} > /data/sheets.new
  [ -s /data/sheets.new ] || { echo "there is no laser scanning in the area" >&2; exit 1; }
  # a work directory for each area, so that the same command continues the same run
  if [ "${area[0]}" = --all ]; then work=/data/finland; clip=${clip:-1}
  else work=/data/area-$(cksum < /data/sheets.new | cut -d' ' -f1)
    center=$(awk '{e += $5 + 1500; n += $6 + 1500} END {print e / NR, n / NR}' /data/sheets.new \
      | gdaltransform -s_srs EPSG:3067 -t_srs EPSG:4326 -output_xy | awk '{printf "%.4f, %.4f", $1, $2}')
  fi
  mkdir -p "$work"; mv /data/sheets.new "$work/sheets.txt"
fi

# the map; its settings stay in the volume, so that --serve works without the key
if [ -n "${MML_API_KEY:-}${MML_PROXY_URL:-}${center}" ] || [ ! -f /data/config.local.js ]; then
  [ -n "${MML_API_KEY:-}${MML_PROXY_URL:-}" ] || [ ! -f /data/map.env ] || . /data/map.env
  printf 'MML_API_KEY=%q\nMML_PROXY_URL=%q\n' "${MML_API_KEY:-}" "${MML_PROXY_URL:-}" > /data/map.env
  python3 -I -c 'import json, sys
key, proxy, center = sys.argv[1:]
print("export default " + json.dumps({"mmlApiKey": key, "mmlProxy": proxy, "progressLink": True,
                                      **({"center": json.loads(f"[{center}]")} if center else {})}) + ";")' \
    "${MML_API_KEY:-}" "${MML_PROXY_URL:-}" "$center" > /data/config.local.js
  grep -q 'mmlApiKey": "",.*mmlProxy": ""' /data/config.local.js && say "NOTE: MML_API_KEY is not set: the map does not open without it" || true
fi
ln -sf /data/config.local.js viewer/config.local.js
caddy run > /data/caddy.log 2>&1 & web=$!
say "map: http://localhost:${PORT:-8090}/   progress: http://localhost:${PORT:-8090}/progress.html"
if ((serve)); then wait "$web"; exit; fi

clip=${clip:-0}
say "$(wc -l < "$work/sheets.txt") sheets, $jobs threads, $downloads downloads, $overlap blocks in the background, clipping $( ((clip)) && echo on || echo off), $((memory / 1000)) GB of memory, $(df -h /data | awk 'NR == 2 {print $4}') of free disk"
database=""
if ((clip)) && [ ! -f "$MTK_GPKG" ]; then
  say "downloading the Topographic Database in the background (23 GB)"
  scripts/download-topographic-db.sh > /data/database.log 2>&1 & database=$!
fi
for layer in roads buildings areas; do
  [ -f "out/osm-$layer.pmtiles" ] && continue
  say "OpenStreetMap: $layer"
  scripts/build-osm.sh "$layer" > "/data/osm-$layer.log" 2>&1 || { tail -5 "/data/osm-$layer.log"; exit 1; }
done
if [ -n "$database" ]; then
  say "waiting for the Topographic Database"
  wait "$database" || { tail -c 500 /data/database.log; exit 1; }
fi

say "Karttapullautin"
touch "$work/run.log"
tail -n 0 -F "$work/run.log" 2> /dev/null &
logging=$!
(while sleep 120; do scripts/update-progress.sh "$work" > /dev/null 2>&1 || true; done) &
updating=$!
RUN_OPTIONS="--jobs $jobs --downloads $downloads --prefetch --overlap $overlap --merge-every 4"
((clip)) || RUN_OPTIONS+=" --no-clip"
export RUN_OPTIONS
scripts/run-finland.sh "$work"
sleep 1; kill "$logging" "$updating" 2> /dev/null || true
sed -n 's/^Failed/FAILED/p' out/progress/progress.txt

mkdir -p /finished/map
for f in pullautin osm-roads osm-buildings osm-areas; do
  cp -L "out/$f.pmtiles" "/finished/map/.$f.part" && mv "/finished/map/.$f.part" "/finished/map/$f.pmtiles"
done
chown -R --reference=/finished /finished/map
say "ready: docker/finished/map/, and the map is open at http://localhost:${PORT:-8090}/ until Ctrl-C"
wait "$web"
