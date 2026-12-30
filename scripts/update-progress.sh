#!/usr/bin/env bash
# Progress of a run -> out/progress/ (page: viewer/progress.html), and to the server if PUBLISH_TARGET is set.
# Also takes in the blocks made on another computer (import-blocks.sh) and starts clipping them in the background.
#
#   scripts/update-progress.sh <work directory> [--tiles]
#
# --tiles: also the merged pullautin.pmtiles of the work directory to out/ and to the server.
set -euo pipefail
. "$(dirname "$0")/common.sh"
[ -d "$1" ] || cd "$ROOT" # from cron: relative to the repository
work=$(realpath "$1")
cd "$ROOT"
[ -f "$work/block-sheets.txt" ] || { echo "no run in $work yet"; exit 0; }
# one at a time (cron, docker/sync.sh, the daily merge). Publishing tiles waits for its turn, plain progress gives up.
exec 8> "$work/.progress-lock"
if [[ "${2:-}" == --tiles ]]; then flock 8; else flock -w 120 8 || exit 0; fi
scripts/import-blocks.sh "$work" || true
setsid -f scripts/clip-block.sh "$work" --imported 2 >> "$work/clip.log" 2>&1 < /dev/null 8>&-

send() { [ -z "${PUBLISH_TARGET:-}" ] || "${RSYNC[@]}" "$@"; }
progress() {
  python3 -I scripts/progress.py "$work" out/progress
  cp "$work/run.log" out/progress/run.log 2> /dev/null || true
  send --mkpath out/progress/ "${PUBLISH_TARGET:-}/tiles/progress/"
}
progress
if [[ "${2:-}" == --tiles && -f "$work/pullautin.pmtiles" ]]; then
  ln -sfn "$work/pullautin.pmtiles" out/pullautin.pmtiles
  # .published has the time of the published file: blocks finished before it are on the map
  send -L --partial out/pullautin.pmtiles "${PUBLISH_TARGET:-}/tiles/" && touch -r "$work/pullautin.pmtiles" "$work/.published"
  progress
fi
