who=$1 file=$2
OLD=$3 NEW=$4; export OLD NEW
[ -z "$file$who" ] || root
[ "$file" ] || has crontab || say 'This device has no cron'
if [ "$file" ]; then now=$(cat "$file") || exit; else now=$(crontab ${who:+-u "$who"} -l 2>/dev/null); fi
next=$(printf '%s\n' "$now" | awk 'BEGIN { old = ENVIRON["OLD"]; new = ENVIRON["NEW"]; done = (old == "") }
  { l = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", l) }
  !done && l == old { done = 1; if (new != "") print new; next }
  { print }
  END { if (old == "" && new != "") print new; exit !done }') || say 'Somebody changed this line on the device in the meantime. Look at it again first'
if [ "$file" ]; then printf '%s\n' "$next" > "$file"; else says=$(printf '%s\n' "$next" | crontab ${who:+-u "$who"} - 2>&1) || say "cron did not take it: $says"; fi
