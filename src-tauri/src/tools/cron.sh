who=$1 file=$2
OLD=$3 NEW=$4 OLDNAME=$5 NEWNAME=$6; export OLD NEW OLDNAME NEWNAME
[ -z "$file$who" ] || root
[ "$file" ] || has crontab || say 'This device has no cron'
if [ "$file" ]; then now=$(cat "$file") || exit; else now=$(crontab ${who:+-u "$who"} -l 2>/dev/null); fi
# The name of a job is a comment right above its line, and goes where the line goes. Of two equal lines it tells which.
next=$(printf '%s\n' "$now" | awk 'BEGIN { old = ENVIRON["OLD"]; new = ENVIRON["NEW"]; mark = "#pi-remote-name# "; done = (old == "") }
  function trim(t) { gsub(/^[ \t]+|[ \t\r]+$/, "", t); return t }
  function let_go() { if (held) print above; held = 0 }
  function put() { if (new == "") return; if (ENVIRON["NEWNAME"] != "") print mark ENVIRON["NEWNAME"]; print new }
  { l = trim($0) }
  index(l, mark) == 1 { let_go(); held = 1; above = $0; next }
  !done && l == old && (held ? trim(substr(trim(above), length(mark) + 1)) : "") == ENVIRON["OLDNAME"] { done = 1; held = 0; put(); next }
  { let_go(); print }
  END { let_go(); if (old == "") put(); exit !done }') || say 'Somebody changed this line on the device in the meantime. Look at it again first'
if [ "$file" ]; then printf '%s\n' "$next" > "$file"; else says=$(printf '%s\n' "$next" | crontab ${who:+-u "$who"} - 2>&1) || say "cron did not take it: $says"; fi
