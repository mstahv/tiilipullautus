#!/usr/bin/env bash
# Entry point of the container, see docker/start.sh.
#
#   run [--jobs N] [--downloads N] [--wgs84 W S E N | --tm35 W S E N | --blocks B... | --all]
#
# Without an area: the queued blocks in $PROGRESS_URL (blocks.geojson of scripts/progress.py), from north to south.
# Measurements: /data/run/blocks.tsv (columns in scripts/run-area.sh).
set -euo pipefail
cd "${PULLAUTIN_ROOT:-/pullautin}"
run=${RUN_DIR:-/data/run}; finished=${FINISHED_DIR:-/finished}
jobs=$(nproc); downloads=8; area=(); order=()
while (($#)); do
  case $1 in
    --jobs) jobs=$2; shift 2 ;;
    --downloads) downloads=$2; shift 2 ;;
    *) area+=("$1"); shift ;;
  esac
done
mkdir -p "$run" "$finished"
if ((${#area[@]} == 0)); then
  [ -n "${PROGRESS_URL:-}" ] || { echo "Give an area (--wgs84, --tm35, --blocks, --all) or PROGRESS_URL. See docker/start.sh." >&2; exit 2; }
  curl -sf --retry 5 "$PROGRESS_URL" -o "$run/blocks.geojson" || { echo "cannot read $PROGRESS_URL" >&2; exit 1; }
  mapfile -t blocks < <(python3 -I -c 'import json, sys
for f in json.load(open(sys.argv[1]))["features"]:
    if f["properties"]["state"] in ("queued", "failed"): print(f["properties"]["block"])' "$run/blocks.geojson")
  ((${#blocks[@]})) || { echo "no blocks left in the queue"; exit 0; }
  echo "${#blocks[@]} blocks in the queue"
  area=(--blocks "${blocks[@]}"); order=(--from-north)
fi
scripts/select-sheets.py "${area[@]}" > "$run/sheets.txt"
echo "$jobs threads, $downloads downloads, $(nproc) cores, $(free -g | awk 'NR == 2 {print $2}') GB of memory, RAM disk $(df -h /dev/shm | awk 'NR == 2 {print $2}')"
exec scripts/run-area.sh "$run/sheets.txt" "$run" --jobs "$jobs" --downloads "$downloads" --tiles-only --prefetch --copy-to "$finished" ${order[@]+"${order[@]}"}
