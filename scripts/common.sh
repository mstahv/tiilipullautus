# shellcheck shell=bash
# Sourced by the other scripts: ROOT, config.env, PATH and shared defaults.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
if [ -f "$ROOT/config.env" ]; then set -a; . "$ROOT/config.env"; set +a; fi
# cron does not have the SDKMAN and JBang directories in PATH
export PATH=$PATH:$HOME/.sdkman/candidates/jbang/current/bin:$HOME/.sdkman/candidates/java/current/bin:$HOME/.jbang/bin:/usr/local/bin
JOBS=${JOBS:-3}
MTK_GPKG=${MTK_GPKG:-$ROOT/data/mtkmaasto.gpkg}
BLOCK_KM=${BLOCK_KM:-24}
RSYNC=(rsync -rt --delay-updates --no-perms --chmod=D755,F644 --timeout=600)
# prints the comment block at the top of the calling script
usage() { awk 'NR > 1 { if (!/^#/) exit; sub(/^# ?/, ""); print }' "$0"; }
