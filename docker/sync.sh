#!/usr/bin/env bash
# Sends finished blocks to the computer that runs scripts/run-finland.sh, as they are completed, and imports them there.
# Run in another terminal beside docker/start.sh.
#
#   REMOTE=pi@192.168.1.10 REMOTE_DIR=/home/pi/tiilipullautus docker/sync.sh
#
# REMOTE_WORK (default work/finland) is the work directory in REMOTE_DIR. Only blocks the other computer does not have
# and is not making are sent. Retries after a lost connection. Ends when the container has stopped and everything has
# been sent. The password is asked at most once (shared SSH connection); ssh-copy-id avoids that too.
cd "$(dirname "$0")" || exit 1
: "${REMOTE:?user@host of the other computer}" "${REMOTE_DIR:?directory of the repository on the other computer}"
REMOTE_WORK=${REMOTE_WORK:-work/finland}; INTERVAL=${INTERVAL:-30}
SSH="ssh -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ControlMaster=auto -o ControlPath=$HOME/.ssh/pullautin-%C -o ControlPersist=30m"
command -v caffeinate > /dev/null && caffeinate -i -w $$ & # keep a Mac awake while this runs
say() { echo "$(date +%H:%M:%S) $*"; }

say "watching $PWD/finished -> $REMOTE"
while :; do
  # the state of the container before listing the files, so that the last block is not left behind
  [ -n "$(docker ps -q -f name='^pullautin$' 2> /dev/null)" ] && computing=1 || computing=0
  if ! theirs=$($SSH "$REMOTE" "cd '$REMOTE_DIR/$REMOTE_WORK' && mkdir -p import && ls blocks && echo LISTED" 2> /dev/null) || [[ $theirs != *LISTED ]]; then
    say "no answer from $REMOTE, trying again"; sleep "$INTERVAL"; continue
  fi
  new=()
  for f in finished/*.pmtiles; do
    [ -s "$f" ] || continue
    grep -qx "$(basename "$f" .pmtiles)" <<< "$theirs" || new+=("$f")
  done
  if ((${#new[@]})); then
    say "sending ${#new[@]}: $(basename -a "${new[@]}" | sed 's/\.pmtiles//' | tr '\n' ' ')"
    if rsync -t --timeout=60 -e "$SSH" "${new[@]}" "$REMOTE:$REMOTE_DIR/$REMOTE_WORK/import/"; then
      $SSH "$REMOTE" "cd '$REMOTE_DIR' && scripts/update-progress.sh '$REMOTE_WORK' 2> /dev/null" < /dev/null | grep ': imported\|incomplete'
    else
      say "the transfer was interrupted, trying again"
    fi
  elif ((!computing)); then
    say "the container is not running and everything has been sent"; break
  fi
  sleep "$INTERVAL"
done
