#!/usr/bin/env bash
# All of Finland (or the sheets in <work directory>/sheets.txt), restarted safely after a power cut.
#
#   setsid nohup scripts/run-finland.sh > /dev/null 2>&1 &        log: work/finland/run.log
#   scripts/run-finland.sh work/myarea                            another work directory
#
# In crontab, so that the run continues after a restart and the progress page stays up to date:
#   @reboot sleep 60; <repository>/scripts/run-finland.sh
#   */30 * * * * <repository>/scripts/update-progress.sh work/finland
#
# RUN_OPTIONS: more options for scripts/run-area.sh, e.g. RUN_OPTIONS="--prefetch --overlap 2" on a fast machine.
#
# Only one run at a time. Failed blocks are tried again, at most 5 rounds. The finished blocks are merged and published
# once a day (scripts/update-progress.sh --tiles).
. "$(dirname "$0")/common.sh"
cd "$ROOT" || exit 1
work=${1:-work/finland}
mkdir -p "$work"
exec 9> "$work/.run-lock"
flock -n 9 || { echo "already running"; exit 0; }
[ -f "$work/sheets.txt" ] || scripts/select-sheets.py --all > "$work/sheets.txt" || exit 1
export AFTER_MERGE="scripts/update-progress.sh '$work' --tiles"
for round in 1 2 3 4 5; do
  echo "=== round $round ($(date '+%d %b %H:%M'))" >> "$work/run.log"
  # shellcheck disable=SC2086
  scripts/run-area.sh "$work/sheets.txt" "$work" --merge-every 24 ${RUN_OPTIONS:-} >> "$work/run.log" 2>&1 && break
done
echo "=== ended after round $round ($(date '+%d %b %H:%M'))" >> "$work/run.log"
scripts/update-progress.sh "$work" --tiles >> "$work/run.log" 2>&1
