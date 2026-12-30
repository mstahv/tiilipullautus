#!/usr/bin/env bash
# Everything on one computer with nothing but Docker: laser scanning -> tiles -> a map at http://localhost:8090/
#
#   export MML_API_KEY=...                                       # for the base map, see README.md
#   docker/all-in-one.sh --wgs84 22.68 60.38 22.76 60.44         an area (or --tm35, --blocks: scripts/select-sheets.py)
#   docker/all-in-one.sh --all                                   all of Finland
#   docker/all-in-one.sh --serve                                 only the map of the earlier runs
#
# Options:
#   --clip, --no-clip   cut contours away from lakes with the Topographic Database: a download of 23 GB, 76 GB of disk.
#                       By default only with --all
#   --jobs N            pullauta threads (default by the cores and the memory)
#   --downloads N       parallel downloads (default 8)
#   --overlap N         blocks finished in the background while the next one runs (default 2 with 16 GB of memory, else 0)
#
# The map can be opened at once, and new areas appear on it every 4 hours; progress: http://localhost:8090/progress.html
# Ctrl-C is safe: the same command continues where it was. When everything is ready, the tiles are copied to
# docker/finished/map/, and the map stays open until Ctrl-C.
#
# The container sees nothing of this computer except docker/finished/, and the map is only open to this computer
# (LISTEN=0.0.0.0 opens it to the network, and with it your API key). Working files are in the Docker volume
# pullautin-all; `docker volume rm pullautin-all` deletes them. PORT and SHM_SIZE (RAM disk, default 9g) can be set.
set -euo pipefail
cd "$(dirname "$0")"
case "${1:---help}" in -h | --help) awk 'NR > 1 { if (!/^#/) exit; sub(/^# ?/, ""); print }' "$(basename "$0")"; exit ;; esac
mkdir -p finished
echo "building the image (some minutes the first time)"
docker build -q --target all -t pullautin-all -f Dockerfile .. > /dev/null
tty=(); [ -t 0 ] && tty=(-it)
awake=(); command -v caffeinate > /dev/null && awake=(caffeinate -i) # keep a Mac awake
exec ${awake[@]+"${awake[@]}"} docker run --rm ${tty[@]+"${tty[@]}"} --init --name pullautin-all --shm-size="${SHM_SIZE:-9g}" \
  -e TZ="${TZ:-$(readlink /etc/localtime | sed 's#.*zoneinfo/##')}" -e MML_API_KEY -e MML_PROXY_URL -e PORT="${PORT:-8090}" -p "${LISTEN:-127.0.0.1}:${PORT:-8090}:8090" \
  -v pullautin-all:/data -v "$PWD/finished":/finished pullautin-all "$@"
