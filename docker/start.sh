#!/usr/bin/env bash
# Karttapullautin in Docker: builds the image and runs it. Finished blocks: docker/finished/<block>.pmtiles
#
#   docker/start.sh --wgs84 22.2 60.2 22.4 60.3         an area (or --tm35, --blocks, --all: scripts/select-sheets.py)
#   docker/start.sh --blocks 22_278 --jobs 10           whole blocks, 10 threads
#   PROGRESS_URL=https://example.org/map/tiles/progress/blocks.geojson docker/start.sh
#                                                       the blocks still queued on another computer, from the north
#
# Ctrl-C is safe: finished blocks are kept and the next start continues. Give Docker Desktop enough memory:
# about 2 GB per thread and SHM_SIZE (default 9g) for the RAM disk.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p finished
docker build -q --target tiles -t pullautin -f Dockerfile .. > /dev/null
tty=(); [ -t 0 ] && tty=(-it)
awake=(); command -v caffeinate > /dev/null && awake=(caffeinate -i) # keep a Mac awake
exec ${awake[@]+"${awake[@]}"} docker run --rm ${tty[@]+"${tty[@]}"} --init --name pullautin --shm-size="${SHM_SIZE:-9g}" -e PROGRESS_URL \
  -v pullautin-data:/data -v "$PWD/finished":/finished pullautin "$@"
