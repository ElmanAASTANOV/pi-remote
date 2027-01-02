# What went through the tunnel: "h" and the hour for the last two days, "d" and the day for the last month. $1 is how many minutes the clock of
# the user is ahead of UTC, plus 1440. src/probe/traffic.ts reads this. It prints "off" if nothing counts, and "hidden" if
# only root may see it.
[ -e $counter ] || { echo off; exit 0; }
R=
if [ "$(id -u)" != 0 ]; then if sudo -n true 2>/dev/null; then R='sudo -n'; else echo hidden; exit 0; fi; fi
echo "now $(date +%s)"
{ $R cat $traffic 2>/dev/null; $R sh $counter now; } | awk -v now="$(date +%s)" -v ahead="$1" '
  NF == 5 {
    if ($1 > now - 50 * 3600) add("h " $1 / 3600 " " $2)
    add("d " int(($1 + (ahead - 1440) * 60) / 86400) " " $2)
  }
  function add(k) { if (!(k in i)) { i[k] = 0; if ($3 == "-") a[k] = "-" } if ($3 != "-") a[k] += $3; i[k] += $4; o[k] += $5 }
  END { for (k in i) printf "%s %s %.0f %.0f\n", k, a[k], i[k], o[k] }' | sort
exit 0
