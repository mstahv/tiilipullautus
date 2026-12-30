#!/usr/bin/env bash
# Cuts water and rock areas of the Topographic Database out of the tiles of a block:
# <work directory>/blocks/<block>/map.pmtiles -> clipped.pmtiles (planetiler/PullautinTiles.java).
#
#   scripts/clip-block.sh <work directory> <block>             one block (run-area.sh calls this)
#   scripts/clip-block.sh <work directory> --imported [N]      all blocks imported from another computer
#                                                              (import-blocks.sh), N at a time (default 2)
#
# A lock on the block keeps two processes from clipping it at the same time. KEEP=1 keeps map.pmtiles.
set -euo pipefail
. "$(dirname "$0")/common.sh"
work=$(realpath "$1"); b=$2

if [ "$b" = --imported ]; then
  exec 8> "$work/.clip-queue"
  flock -n 8 || exit 0
  # imported blocks have no measurement of the batch (run-area.sh clips the blocks it made itself); from the south
  while :; do
    mapfile -t queue < <(cd "$work/blocks" && for d in *_*/; do d=${d%/}
      [ -f "$d/.tiles" ] && [ ! -f "$d/.done" ] && [ ! -f "$d/measure-batch" ] && [ ! -f "$d/.clip-failed" ] && echo "$d"; done | sort -t_ -k2,2n -k1,1n)
    ((${#queue[@]})) || break
    # a failure is marked so that the block does not go round forever; run-area.sh still tries it when its turn comes
    printf '%s\n' "${queue[@]}" | xargs -P "${3:-2}" -I{} bash -c '"$0" "$1" "$2" || touch "$1/blocks/$2/.clip-failed"' "$ROOT/scripts/clip-block.sh" "$work" {}
  done
  exit 0
fi

bd=$work/blocks/$b
exec 9> "$bd/.clip-lock"
flock 9
[ -f "$bd/.done" ] && exit 0
L=$((BLOCK_KM * 1000)); t0=$SECONDS
x0=$((${b%_*} * L - 1000)); y0=$((${b#*_} * L - 1000)); x1=$((x0 + L + 2000)); y1=$((y0 + L + 2000))
# <result.csv> <table>...: through the spatial index of the GeoPackage (-spat with the SQLite dialect would read the
# whole country for every block)
areas() {
  local out=$1 t sql=""; shift
  for t in "$@"; do
    sql+="${sql:+ UNION ALL }SELECT t.geom FROM rtree_${t}_geom r JOIN $t t ON t.fid = r.id
      WHERE r.minx <= $x1 AND r.maxx >= $x0 AND r.miny <= $y1 AND r.maxy >= $y0"
  done
  rm -f "$out"
  nice -n 10 ogr2ogr -f CSV -lco GEOMETRY=AS_WKT -s_srs EPSG:3067 -t_srs EPSG:4326 -clipsrc $x0 $y0 $x1 $y1 -sql "$sql" "$out" "$MTK_GPKG"
}
{ areas "$bd/water.csv" meri jarvi virtavesialue && areas "$bd/rock.csv" kallioalue kivikko \
  && python3 -I "$ROOT/scripts/measure.py" "$bd/measure-clip" nice -n 10 jbang "$ROOT/planetiler/PullautinTiles.java" \
    --output="$bd/clipped.pmtiles" --water="$bd/water.csv" --rock="$bd/rock.csv" "$bd/map.pmtiles"; } > "$bd/clip.log" 2>&1 \
  || { echo "BLOCK FAILED $b: clipping ($bd/clip.log)"; exit 1; }
printf '%s\t%s\t%s\t%s\n' "$b" "$((SECONDS - t0))" "$(cut -f2 "$bd/measure-clip")" "$(stat -c %s "$bd/clipped.pmtiles")" >> "$work/clip.tsv"
rm -f "$bd"/{water,rock}.csv
((${KEEP:-0})) || rm -f "$bd/map.pmtiles"
touch "$bd/.done"
