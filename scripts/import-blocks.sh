#!/usr/bin/env bash
# Takes blocks made on another computer (docker/) into a run: <work directory>/import/<block>.pmtiles ->
# blocks/<block>/map.pmtiles, after which run-area.sh skips pullauta for them and only clips the water and rock areas.
# Incomplete transfers and blocks this computer has made or is making are left where they are.
# scripts/update-progress.sh runs this.
#
#   scripts/import-blocks.sh <work directory>
set -euo pipefail
work=$1
shopt -s nullglob
for f in "$work"/import/*.pmtiles; do
  b=$(basename "$f" .pmtiles)
  grep -q "^$b " "$work/block-sheets.txt" || { echo "$b: not a block of this run"; continue; }
  [ -e "$work/blocks/$b" ] && { echo "$b: already made here, skipped"; continue; }
  # PMTiles v3: the header gives the offsets and lengths of the sections, so the file size reveals an incomplete copy
  python3 -I -c 'import os, struct, sys
b = open(sys.argv[1], "rb").read(127)
sys.exit(not (len(b) == 127 and b[:8] == b"PMTiles\x03" and max(sum(struct.unpack_from("<QQ", b, i)) for i in (8, 24, 40, 56)) == os.path.getsize(sys.argv[1])))' "$f" \
    || { echo "$b: incomplete file"; continue; }
  new=$work/blocks/.import_$b
  rm -rf "$new"; mkdir "$new"
  cp -p "$f" "$new/map.pmtiles"
  touch -r "$f" "$new/.tiles"
  if mv -nT "$new" "$work/blocks/$b" && [ ! -e "$new" ]; then rm "$f"; echo "$b: imported"; else rm -rf "$new"; fi
done
