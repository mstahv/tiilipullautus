#!/usr/bin/env bash
# Laser scanning sheets -> Karttapullautin -> one PMTiles archive of vector tiles.
#
#   scripts/run-area.sh <sheets.txt> <work directory> [options]
#
# sheets.txt comes from scripts/select-sheets.py. The result is <work directory>/pullautin.pmtiles. An interrupted run
# continues when started again: finished blocks are kept, the unfinished one is started over.
#
# Options:
#   --jobs N          pullauta threads (default JOBS in config.env, 3)
#   --downloads N     parallel downloads (default: as --jobs)
#   --no-clip         do not cut away contours on water and open land on bare rock (the Topographic Database is not needed)
#   --tiles-only      only the tiles of each block, <work directory>/blocks/<block>/map.pmtiles: no clipping, no merging
#   --copy-to DIR     with --tiles-only: also DIR/<block>.pmtiles
#   --prefetch        download in the background as one queue across blocks (up to 12 blocks ahead, 30 GB of disk is
#                     left free), so that one slow file does not stop the others and pullauta does not wait for downloads
#   --overlap N       vectorise and clip up to N blocks in the background while the next one runs (default 0: only the
#                     clipping of one block). Vectorising uses one core and 3 GB of memory and takes half of the time of a
#                     block on a machine with 10 cores or more
#   --from-north      blocks from north to south (a second computer working towards the first)
#   --merge-every H   merge the finished blocks every H hours (between blocks) and then run $AFTER_MERGE, e.g. publishing
#   --keep-laz        keep the downloaded LAZ files
#   --keep-runs       keep the per-sheet results of pullauta
#
# One block (24 x 24 km = 8 x 8 sheets, BLOCK_KM, in a grid shared by the whole country) at a time:
#   1. Download the sheets of the block and the ring of sheets around it (always the newest scan).
#   2. pullauta in batch mode: every sheet gets the points of its neighbours from a 127 m margin, so there are no edge
#      errors at the seams. The sheets of the ring are only there for the margin (an existing out/<sheet>.png makes the
#      batch skip them).
#   3. scripts/crop-vegetation.py: a run directory per sheet, vegetation cropped to the sheet.
#   4. pullauta vectortiles -> blocks/<block>/map.pmtiles. The vegetation mosaic is held in memory as 1 m pixels, which
#      is why a large area has to be done in blocks.
#   5. In the background while the next block runs: scripts/clip-block.sh -> blocks/<block>/clipped.pmtiles.
#      With --overlap also steps 3 and 4.
# LAZ files are deleted when no unfinished block needs them. Blocks go row by row from south to north, so the LAZ files
# of the ring do not stay on the disk for long. A block waits while there is less than 15 GB of free disk.
#
# Measurements: blocks.tsv (block, own sheets, ring sheets, download s, bytes, batch s, batch memory kB, vectortiles s,
# vectortiles memory kB, tile bytes) and clip.tsv (block, s, memory kB, tile bytes).
set -euo pipefail
. "$(dirname "$0")/common.sh"
PULLAUTA=$ROOT/bin/pullauta
KAPSI=https://kartat.kapsi.fi/files/laser/automaattinen

jobs=$JOBS; downloads=""; clip=1; tiles_only=0; copy_to=""; prefetch=0; row_order=n; merge_every=0; overlap=0; keep_laz=0; keep_runs=0; pos=()
while (($#)); do
  case $1 in
    --jobs) jobs=$2; shift 2 ;;
    --downloads) downloads=$2; shift 2 ;;
    --no-clip) clip=0; shift ;;
    --tiles-only) tiles_only=1; shift ;;
    --copy-to) copy_to=$(realpath "$2"); shift 2 ;;
    --prefetch) prefetch=1; shift ;;
    --overlap) overlap=$2; shift 2 ;;
    --from-north) row_order=nr; shift ;;
    --merge-every) merge_every=$2; shift 2 ;;
    --keep-laz) keep_laz=1; shift ;;
    --keep-runs) keep_runs=1; shift ;;
    -h | --help) usage; exit ;;
    -*) echo "unknown option $1" >&2; usage >&2; exit 2 ;;
    *) pos+=("$1"); shift ;;
  esac
done
((${#pos[@]} == 2)) || { usage >&2; exit 2; }
sheets=$(realpath "${pos[0]}"); work=$(mkdir -p "${pos[1]}" && realpath "${pos[1]}")
[ -s "$sheets" ] || { echo "no sheets in $sheets" >&2; exit 1; }
[ -x "$PULLAUTA" ] || { echo "bin/pullauta is missing: run scripts/setup.sh" >&2; exit 1; }
if ((clip && !tiles_only)) && [ ! -f "$MTK_GPKG" ]; then
  echo "The Topographic Database is missing: $MTK_GPKG" >&2
  echo "Download it with scripts/download-topographic-db.sh, or leave the clipping out with --no-clip." >&2
  exit 1
fi
downloads=${downloads:-$jobs}

# Working directory of the batch, on a fast disk. The temp1.. directories of the threads (about 350 MB each, rewritten
# for every sheet) are on the RAM disk. The whole run does not fit there: the batch unpacks every LAZ at once for all
# the sheets that need it, so its temp_staging can grow to gigabytes.
TMPBASE=${PULLAUTIN_TMP:-$HOME}/pullautin-run
RAMBASE=${PULLAUTIN_RAM:-/dev/shm}/pullautin-run
mkdir -p "$(dirname "$TMPBASE")"
exec 7> "$TMPBASE.lock"
flock -n 7 || { echo "another run is using $TMPBASE" >&2; exit 1; }

mkdir -p "$work"/{laz,blocks}
sed -E 's/^vector_output[[:space:]]*=.*/vector_output = 1/; s/^output_dxf[[:space:]]*=.*/output_dxf = 0/' \
  "$ROOT/bin/pullauta.ini" > "$work/pullauta.ini"

now() { date '+%d %b %H:%M'; }
free_kb() { df -Pk "$1" | awk 'NR == 2 {print $4}'; }
measure() { python3 -I "$ROOT/scripts/measure.py" "$@"; }

download() { # <sheet> <folder>
  local laz=$work/laz/$1.laz
  [ -f "$laz" ] && return
  # a temporary file of its own: the prefetch queue and a retry of the block may fetch the same sheet
  rm -f "$laz.failed"
  # a stalled connection (under 10 kB/s for 30 s) is cut and retried
  curl -sf --connect-timeout 20 --speed-limit 10000 --speed-time 30 --retry 5 --retry-delay 10 --retry-all-errors \
    -o "$laz.part.$$" "$KAPSI/$2$1.laz" || { rm -f "$laz.part.$$"; touch "$laz.failed"; return 1; }
  mv "$laz.part.$$" "$laz"
}

# The batch copies the temp directory of every sheet (100-300 MB). This background loop saves the few files that are
# needed from a finished sheet and deletes the rest. A sheet is finished (its copy too) when the same thread has started
# the next one: log line "[.. ThreadId(n) ..] ./in/<sheet>.laz -> ./out/<sheet>.png"
tidy_batch() { # <batch directory> <directory for saved files> <batch log>
  local bt=$1 saved=$2 log=$3 d s f last=0 finished
  while :; do
    [ -f "$bt/.finished" ] && last=1 # pullauta has exited: last round, every directory is complete
    finished=" $(awk 'match($0, /ThreadId\([0-9]+\)/) && / -> \.\/out\// {
        t = substr($0, RSTART, RLENGTH); n = $0; sub(/\.laz -> .*/, "", n); sub(/.*\/in\//, "", n)
        if (t in v) print v[t]; v[t] = n}' "$log" 2> /dev/null | tr '\n' ' ')"
    for d in "$bt"/temp_*_dir; do
      [ -d "$d" ] || continue
      s=${d##*/temp_}; s=${s%_dir}
      ((last)) || [[ $finished == *" $s "* ]] || continue
      mkdir -p "$saved/$s"
      for f in vegetation.png vegetation.pgw water.txt; do [ -f "$d/$f" ] && cp "$d/$f" "$saved/$s/"; done
      for f in contours formlines c2g c3g dotknolls; do
        [ -f "$bt/out/${s}_$f.dxf.bin" ] && cp "$bt/out/${s}_$f.dxf.bin" "$saved/$s/$f.dxf.bin"
      done
      rm -rf "$d" "$bt/out/${s}"_* || true
    done
    ((last)) && break
    sleep 2
  done
}

# requested sheets by block (the south-west corner decides): block sheet folder E N year
awk -v L=$((BLOCK_KM * 1000)) '{printf "%d_%d %s %s %d %d %s\n", int($5 / L), int($6 / L), $1, $3, $5, $6, $2}' "$sheets" \
  | sort > "$work/block-sheets.txt"
# sheets each block needs, its own and the ring from the whole index: block sheet folder E N year own|ring.
# Own sheets only where requested: a block at the edge of the area may be partial.
zcat "$ROOT/index/sheets.txt.gz" \
  | awk -v L=$((BLOCK_KM * 1000)) 'NR == FNR {b[$1] = 1; own[$2] = 1; next}
    {bi = int($5 / L); bj = int($6 / L)
     for (di = -1; di <= 1; di++) for (dj = -1; dj <= 1; dj++) {
       k = (bi + di) "_" (bj + dj); if (!(k in b)) continue
       x0 = (bi + di) * L; y0 = (bj + dj) * L
       if (di == 0 && dj == 0) r = ($1 in own) ? "own" : "ring"
       else if ($5 >= x0 - 3000 && $5 <= x0 + L && $6 >= y0 - 3000 && $6 <= y0 + L) r = "ring"
       else continue
       printf "%s %s %s %d %d %s %s\n", k, $1, $3, $5, $6, $2, r}}' "$work/block-sheets.txt" - \
  | awk -v L=$((BLOCK_KM * 1000)) '{split($1, q, "_")
       # the inside of a partial block: only the neighbours of the requested sheets
       l[NR] = $0; e[NR] = $4; n[NR] = $5; b[NR] = $1; r[NR] = $7; if ($7 == "own") o[$1 " " $4 " " $5] = 1}
     END {for (i = 1; i <= NR; i++) {ok = r[i] == "own"
       for (dx = -3000; !ok && dx <= 3000; dx += 3000) for (dy = -3000; dy <= 3000; dy += 3000) if ((b[i] " " (e[i] + dx) " " (n[i] + dy)) in o) ok = 1
       if (ok) print l[i]}}' \
  | sort > "$work/needed.txt"

start=$SECONDS

# LAZ files that no unfinished block needs any more
delete_laz() {
  ((keep_laz)) && return
  awk -v w="$work/blocks" '{if (!($1 in done)) done[$1] = system("test -f " w "/" $1 "/.tiles") == 0
      if (!done[$1]) wanted[$2] = 1; l[$2] = 1}
    END {for (s in l) if (!(s in wanted)) print s}' "$work/needed.txt" \
    | while read -r s; do rm -f "$work/laz/$s.laz"; done
}

# finished blocks -> pullautin.pmtiles
merge() {
  local b files=() t0=$SECONDS
  for b in $(cut -d' ' -f1 "$work/block-sheets.txt" | uniq); do
    [ -f "$work/blocks/$b/.done" ] && files+=("$work/blocks/$b/clipped.pmtiles")
  done
  ((${#files[@]})) || return 0
  jbang "$ROOT/planetiler/PullautinTiles.java" --output="$work/pullautin.new.pmtiles" "${files[@]}" > "$work/merge.log" 2>&1 \
    || { echo "MERGE FAILED ($work/merge.log)"; return 1; }
  mv "$work/pullautin.new.pmtiles" "$work/pullautin.pmtiles"
  echo "merged ${#files[@]} blocks: $((SECONDS - t0)) s, $(du -h "$work/pullautin.pmtiles" | cut -f1) ($(now))"
}

# at least 15 GB free in the work directory and the temporary directory
wait_for_disk() {
  local d full told=0
  while :; do
    full=""
    for d in "$work" "$(dirname "$TMPBASE")"; do (($(free_kb "$d") >= 15 * 1024 * 1024)) || full=$d; done
    [ -z "$full" ] && return
    ((told)) || echo "disk is nearly full ($full), waiting ($(now))"
    told=1
    sleep 600
  done
}

download_block() {
  awk -v b="$1" '$1 == b {print $2, $3}' "$work/needed.txt" | xargs -n 2 -P "$downloads" bash -c 'download "$0" "$1"' > /dev/null || true
}
missing_sheets() { # <block>: number of sheets not downloaded
  awk -v b="$1" '$1 == b {print $2}' "$work/needed.txt" | while read -r s; do [ -f "$work/laz/$s.laz" ] || echo; done | wc -l
}

# one prefetched sheet: <number of the block in the queue> <sheet> <folder>; $work/.current = number of the running block
prefetch_sheet() {
  local current
  while current=$(cat "$work/.current"); (($1 > current + 12)) || { (($1 > current + 1)) && (($(free_kb "$work") < 30 * 1024 * 1024)); }; do sleep 2; done
  download "$2" "$3"
}
# the sheets of the unfinished blocks in the order of the queue, each once
prefetch_all() {
  local i
  for i in "${!queue[@]}"; do [ -f "$work/blocks/${queue[i]}/.tiles" ] || echo "$i ${queue[i]}"; done \
    | awk 'NR == FNR {l[$1] = l[$1] $2 " " $3 "\n"; next}
        {n = split(l[$2], r, "\n"); for (i = 1; i < n; i++) if (!(r[i] in o)) {o[r[i]] = 1; print $1, r[i]}}' "$work/needed.txt" - \
    | xargs -n 3 -P "$downloads" bash -c 'prefetch_sheet "$0" "$1" "$2"' > /dev/null || true
}
# sheets of a block that the prefetch queue has neither fetched nor given up
awaited() {
  awk -v b="$1" '$1 == b {print $2}' "$work/needed.txt" \
    | while read -r s; do [ -f "$work/laz/$s.laz" ] || [ -f "$work/laz/$s.laz.failed" ] || echo; done | wc -l
}
export -f download prefetch_sheet free_kb
export work KAPSI

# after pullauta: vector tiles of a block from the saved files (blocks/<block>/saved)
vectorise_block() { # <block> <own sheets> <ring sheets> <download s> <bytes>
  local b=$1 bd=$work/blocks/$1
  # shellcheck disable=SC2046
  python3 -I "$ROOT/scripts/crop-vegetation.py" "$bd/saved" "$bd/runs" \
    $(awk -v b="$b" '$1 == b && $7 == "own" {print $2, $4, $5, $6}' "$work/needed.txt") \
    || { echo "BLOCK FAILED $b: cropping the vegetation"; return 1; }
  ((keep_runs)) || rm -rf "$bd/saved"
  # pullauta writes pullauta.ini and temp/ to the current directory even though vectortiles does not need them
  (cd "$bd" && measure "$bd/measure-vectortiles" "$PULLAUTA" vectortiles "$bd/runs" "$bd" --crs tm35fin --no-tile-files \
    > "$bd/vectortiles.log" 2>&1 && rm -rf pullauta.ini temp) \
    || { echo "BLOCK FAILED $b: vectortiles ($bd/vectortiles.log)"; return 1; }
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$b" "$2" "$3" "$4" "$5" "$(< "$bd/measure-batch")" \
    "$(< "$bd/measure-vectortiles")" "$(stat -c %s "$bd/map.pmtiles")" >> "$work/blocks.tsv"
  ((keep_runs)) || rm -rf "$bd/runs"
  touch "$bd/.tiles"
  if [ -n "$copy_to" ]; then cp "$bd/map.pmtiles" "$copy_to/.$b.part" && mv "$copy_to/.$b.part" "$copy_to/$b.pmtiles"; fi
  delete_laz
}
# the last step of a block that has its tiles
clip_block() { # <block>
  local bd=$work/blocks/$1
  if ((tiles_only)); then touch "$bd/.done"
  elif ((!clip)); then mv "$bd/map.pmtiles" "$bd/clipped.pmtiles" && touch "$bd/.done"
  else KEEP=$keep_runs "$ROOT/scripts/clip-block.sh" "$work" "$1"; fi
}
# background jobs that finish blocks, the oldest first
finishing=()
wait_for_finishing() { # <how many may stay running>
  while ((${#finishing[@]} > $1)); do wait "${finishing[0]}" || true; finishing=("${finishing[@]:1}"); done
}

prefetching=""; last_merge=$SECONDS
# row by row from the south (--from-north: from the north), west to east within a row
mapfile -t queue < <(cut -d' ' -f1 "$work/block-sheets.txt" | uniq | sort -t_ -k2,2$row_order -k1,1n)
rm -f "$work"/laz/*.part.* "$work"/laz/*.failed
if ((prefetch)); then
  echo 0 > "$work/.current"
  prefetch_all & prefetching=$!
  trap 'kill "$prefetching" 2> /dev/null || true' EXIT
fi
for number in "${!queue[@]}"; do
  b=${queue[number]}
  bd=$work/blocks/$b
  [ -f "$bd/.done" ] && continue
  if ((merge_every)) && ((SECONDS - last_merge >= merge_every * 3600)); then
    wait_for_finishing 0
    if merge && [ -n "${AFTER_MERGE:-}" ]; then bash -c "$AFTER_MERGE" || echo "the command after the merge failed"; fi
    last_merge=$SECONDS
  fi
  if [ ! -f "$bd/.tiles" ]; then
    wait_for_disk
    own=$(awk -v b="$b" '$1 == b && $7 == "own"' "$work/needed.txt" | wc -l)
    ring=$(awk -v b="$b" '$1 == b && $7 == "ring"' "$work/needed.txt" | wc -l)
    echo "== block $b: $own sheets + $ring around them ($(now))"
    bt=$TMPBASE/$b
    rm -rf "$bd" "$TMPBASE" "$RAMBASE"; mkdir -p "$bt/in" "$bt/out" "$bd/saved" "$bd/runs"
    t0=$SECONDS
    if ((prefetch)); then
      echo "$number" > "$work/.current.new"; mv "$work/.current.new" "$work/.current"
      while (($(awaited "$b"))) && kill -0 "$prefetching" 2> /dev/null; do sleep 1; done
    fi
    # Every LAZ is needed: a missing own sheet is a hole, a missing sheet of the ring a visible seam. When the network
    # or the server is down, retry every 10 minutes for an hour, then leave the block for the next run.
    for attempt in 1 2 3 4 5 6 7; do
      download_block "$b"
      missing=$(missing_sheets "$b")
      ((missing == 0)) && break
      ((attempt < 7)) && { echo "block $b: $missing downloads failed, trying again in 10 minutes ($(now))"; sleep 600; }
    done
    ((missing == 0)) || { echo "BLOCK FAILED $b: $missing LAZ files could not be downloaded"; rm -rf "$bd"; continue; }
    seconds=$((SECONDS - t0))
    bytes=0
    while read -r s kind; do
      ln -s "$work/laz/$s.laz" "$bt/in/$s.laz"
      bytes=$((bytes + $(stat -c %s "$work/laz/$s.laz")))
      [ "$kind" = ring ] && touch "$bt/out/$s.png"
    done < <(awk -v b="$b" '$1 == b {print $2, $7}' "$work/needed.txt")
    # The working directory of a thread is about 7 times the size of the LAZ: with heavy sheets (over 100 MB in Lapland)
    # fewer threads, so that they fit on the RAM disk.
    mkdir -p "$RAMBASE"
    largest=$(find -L "$bt/in" -name '*.laz' -printf '%s\n' | sort -n | tail -1)
    threads=$(($(df -Pk "$RAMBASE" | awk 'NR == 2 {print $2}') * 1024 / 10 * 9 / (8 * largest + 1)))
    ((threads >= 1)) || threads=1
    ((threads <= jobs)) || threads=$jobs
    ((threads == jobs)) || echo "block $b: the largest LAZ is $((largest / 1000000)) MB, $threads threads"
    for i in $(seq 1 "$threads"); do mkdir -p "$RAMBASE/temp$i"; ln -s "$RAMBASE/temp$i" "$bt/temp$i"; done
    sed -E "s/^batch=.*/batch=1/; s/^processes=.*/processes=$threads/; s#^batchoutfolder=.*#batchoutfolder=./out#;
      s#^lazfolder=.*#lazfolder=./in#; s/^savetempfiles=.*/savetempfiles=1/; s/^savetempfolders=.*/savetempfolders=1/" \
      "$work/pullauta.ini" > "$bt/pullauta.ini"
    : > "$bd/batch.log"
    tidy_batch "$bt" "$bd/saved" "$bd/batch.log" & tidying=$!
    ok=1
    (cd "$bt" && measure "$bd/measure-batch" "$PULLAUTA" > "$bd/batch.log" 2>&1) || ok=0
    touch "$bt/.finished"; wait "$tidying" || true
    rm -rf "$TMPBASE" "$RAMBASE"
    ((ok)) || { echo "BLOCK FAILED $b: pullauta ($bd/batch.log)"
      grep -iE "panicked|error|no space|memory" -A 1 "$bd/batch.log" | head -6 || true; continue; }
    if ((overlap)); then
      wait_for_finishing $((overlap - 1))
      { vectorise_block "$b" "$own" "$ring" "$seconds" "$bytes" && clip_block "$b"; } 7>&- & finishing+=($!)
      continue
    fi
    vectorise_block "$b" "$own" "$ring" "$seconds" "$bytes" || continue
  fi
  wait_for_finishing $((overlap > 0 ? overlap - 1 : 0))
  clip_block "$b" 7>&- & finishing+=($!)
done
wait_for_finishing 0

if ((tiles_only)); then echo "finished: $((SECONDS - start)) s, tiles of the blocks in $work/blocks/*/map.pmtiles"; exit 0; fi
merge || exit 1
unfinished=$(for b in "${queue[@]}"; do [ -f "$work/blocks/$b/.done" ] || echo "$b"; done | wc -l)
echo "finished: $((SECONDS - start)) s -> $work/pullautin.pmtiles"
((unfinished == 0)) || { echo "$unfinished blocks failed; run the same command again to retry them"; exit 1; }
