# How fast the app behind the public name $1 answers on the device, how far away Cloudflare is, and what the programs at its port use.
# src/probe/speed.ts reads this. What can't be measured stays out.
R=
[ "$(id -u)" = 0 ] || ! sudo -n true 2>/dev/null || R='sudo -n'
name=$1
set -- $(awk -v n="$name" '$1 == n { print $2, $3 }' $dir/addresses 2>/dev/null)
[ -n "$2" ] || exit 0

# The programs at the port, and what they started. First, so that the questions below don't count as work.
at=$($R ss -Hltnp "sport = :$2" 2>/dev/null)
case $at in
  # Docker and Podman only pass it on to a container.
  *'"docker-proxy"'*) pids=$($R docker inspect -f '{{.State.Pid}}' $($R docker ps -q --filter "publish=$2" 2>/dev/null) 2>/dev/null) ;;
  # These hold the ports of others, and everything on the device comes from them.
  *'"systemd"'* | *'"stoker"'* | *'"conmon"'* | *'"rootlessport"'*) pids= ;;
  *) pids=$(printf %s "$at" | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -un) ;;
esac
if [ -n "$pids" ]; then
  pids=$(ps -eo pid=,ppid= | awk -v first="$(echo $pids)" '{ up[$1] = $2 } END { n = split(first, f, " "); for (i = 1; i <= n; i++) if (f[i] > 1) in_[f[i]] = 1
    do { more = 0; for (p in up) if (!(p in in_) && up[p] in in_) { in_[p] = 1; more = 1 } } while (more); for (p in in_) print p }')
  # Behind the name in brackets, which may hold blanks, come 11 fields and then the time it worked.
  ticks() { for p in $pids; do sed 's/.*) //' "/proc/$p/stat" 2>/dev/null; done | awk -v per="$(getconf CLK_TCK)" -v now="$(cut -d' ' -f1 /proc/uptime)" '{ t += $12 + $13 } END { print now, t / per }'; }
  was=$(ticks); sleep 1
  echo "$was $(ticks)" | awk '$3 > $1 { c = ($4 - $2) / ($3 - $1) * 100; printf "cpu %.1f\n", (c > 0 ? c : 0) }'
  # What programs share counts once. Older systems can't tell, and then it counts for each.
  for p in $pids; do $R cat "/proc/$p/smaps_rollup" 2>/dev/null | grep '^Pss:' || grep '^VmRSS:' "/proc/$p/status" 2>/dev/null; done |
    awk '{ m += $2 } END { if (m) printf "memory %.0f\n", m * 1024 }'
  awk '/^MemTotal:/ { printf "total %.0f\n", $2 * 1024 }' /proc/meminfo
fi

# Five questions as the tunnel would ask them, but fewer if the app is slow.
n=0 start=$(date +%s)
while [ $n -lt 5 ] && [ $(($(date +%s) - start)) -lt 8 ]; do
  took=$(curl -s -k -m 10 -H "Host: $name" -o /dev/null -w '%{http_code} %{time_starttransfer}' "$1://localhost:$2/" 2>/dev/null)
  case $took in 000* | '') echo 'answer -'; break ;; *) echo "answer ${took#* }" ;; esac
  n=$((n + 1))
done

# cloudflared measures the way itself, for each of its lines. Requests and errors are those of all addresses since it started.
[ "$(lines)" -gt 0 ] 2>/dev/null || exit 0
curl -s -m 3 "http://127.0.0.1:$(about metrics)/metrics" 2>/dev/null | awk '
  /^quic_client_smoothed_rtt[{ ]/ && $NF > 0 { way += $NF; n++ }
  /^cloudflared_tunnel_total_requests[{ ]/ { all = $NF; known = 1 }
  /^cloudflared_tunnel_request_errors[{ ]/ { bad = $NF }
  END { if (n) printf "way %.1f\n", way / n; if (known) printf "errors %.0f %.0f\n", bad, all }'
exit 0
