# The Cloudflare Tunnel of this app. One that somebody set up by hand is never touched. In $dir:
#   about        "id", "domain" and "metrics", one line each
#   addresses    name, http or https, port, on or off
#   left         names whose DNS entry is still at Cloudflare
#   tunnel.json  the key that runs this one tunnel, and can do nothing else
# $login holds the sign-in, which may change all tunnels and the DNS of the domain. It is in memory only, and gone after an hour.
dir=/etc/pi-remote/tunnel prog=/usr/local/lib/pi-remote/cloudflared u=pi-remote-tunnel login=/run/pi-remote-tunnel
getter=/usr/local/lib/pi-remote/tunnel-update unit=/etc/systemd/system/pi-remote-tunnel.service
signer=pi-remote-tunnel-sign-in cert=$login/.cloudflared/cert.pem
counter=/usr/local/lib/pi-remote/tunnel-count traffic=/var/lib/pi-remote/tunnel-traffic
about() { sed -n "s/^$1 //p" $dir/about 2>/dev/null | head -n 1; }
signed() { [ -s $cert ]; }
# One value of the sign-in file, which is JSON between two lines of a PEM file.
from_cert() { grep -v '^---' $cert | tr -d '\n' | base64 -d 2>/dev/null | sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p"; }
# Asks Cloudflare. The key goes in as input, so that it never shows up in the list of processes.
api() { printf 'header = "Authorization: Bearer %s"\n' "$(from_cert apiToken)" | curl -s -m 20 -K - -X "$1" "https://api.cloudflare.com/client/v4/zones/$(from_cert zoneID)$2" 2>/dev/null | tr -d ' \n'; }
cf() { HOME=$login TUNNEL_ORIGIN_CERT=$cert NO_AUTOUPDATE=true timeout 60 $prog "$@" 2>&1 < /dev/null; }
last() { printf '%s\n' "$1" | grep -v '^[[:space:]]*$' | tail -n 1 | sed 's/^[0-9TZ:-]* [A-Z]* //' | cut -c1-300; }
alone() { exec 9> /run/pi-remote-tunnel.lock; flock -n 9 || say said.anotherChangeTunnelStill; }
# How many lines to Cloudflare are open. systemd only knows that there was one at the start.
lines() { curl -s -m 3 "http://127.0.0.1:$(about metrics)/ready" 2>/dev/null | sed -n 's/.*"readyConnections":\([0-9]*\).*/\1/p'; }
# Whoever speaks first and says "SSH-" is SSH, no matter on which port.
is_ssh() { [ "$(curl -s -m 3 --http0.9 "http://127.0.0.1:$1/" 2>/dev/null | head -c 4 | tr -d '\0')" = SSH- ]; }

# Writes the settings of cloudflared from the list, and starts it anew. Without an address there is nothing to run.
apply() {
  {
    echo "tunnel: $(about id)"
    echo "credentials-file: $dir/tunnel.json"
    echo "metrics: 127.0.0.1:$(about metrics)"
    echo 'ingress:'
    while read -r host with at now; do
      echo "  - hostname: \"$host\""
      if [ "$now" = on ]; then echo "    service: $with://localhost:$at"; else echo '    service: http_status:503'; fi
      # It has a certificate of its own making, and never leaves the device.
      [ "$with" != https ] || printf '    originRequest:\n      noTLSVerify: true\n'
    done < $dir/addresses
    echo '  - service: http_status:404'
  } > $dir/config.new && chmod 644 $dir/config.new && mv $dir/config.new $dir/config.yml || say said.diskDeviceFullOr
  if [ -s $dir/addresses ]; then
    systemctl enable -q $u 2>/dev/null
    systemctl restart --no-block $u || say said.tunnelDoesNotStart
  else systemctl disable -q --now $u 2>/dev/null; fi
}
# Waits until the tunnel is there. A new one takes a few seconds, on a Zero more.
settled() {
  n=0
  while [ $n -lt "${1:-40}" ]; do
    [ "$(lines)" -gt 0 ] 2>/dev/null && return 0
    sleep 1; n=$((n + 1))
  done
  return 1
}
# Deletes the DNS entry of a name, but only one that leads to this tunnel. True if there is none any more.
drop_dns() {
  signed || return 1
  found=$(api GET "/dns_records?type=CNAME&name=$1&content=$(about id).cfargotunnel.com")
  case $found in *'"success":true'*) ;; *) return 1 ;; esac
  record=$(printf %s "$found" | grep -oE '"id":"[0-9a-f]{32}"' | head -n 1 | cut -d'"' -f4)
  [ -n "$record" ] || return 0
  case $(api DELETE "/dns_records/$record") in *'"success":true'*) return 0 ;; *) return 1 ;; esac
}
without() { [ ! -e "$2" ] || { awk -v n="$1" '$1 != n' "$2" > "$2.new" && mv "$2.new" "$2"; }; }
# Counts what goes through the tunnel, from now on. Nothing of it looks at what people do: the kernel adds up bytes, and how many packets begin as a request does.
count_on() {
  has nft && mkdir -p "${counter%/*}" "${traffic%/*}" $unit.d || return 1
  cat > $counter.new <<'SH' && mv $counter.new $counter || return 1
#!/bin/sh
# From Pi Remote: counts requests and data of the Cloudflare Tunnel for each port, with nftables.
#   load   counts from now on, for the addresses that are there
#   keep   writes down what came since the last time. Once an hour, and when the tunnel stops, so the card gets little to write.
#   now    prints the same without writing it down
LC_ALL=C PATH=$PATH:/usr/sbin:/sbin; export LC_ALL PATH
T='inet pi_remote_tunnel' u=pi-remote-tunnel to=/var/lib/pi-remote/tunnel-traffic map=/run/pi-remote-tunnel-ports
exec 8> /run/pi-remote-tunnel-count.lock && flock -w 20 8 || exit 1
# One line for each address: the hour, its name, how many requests ("-" if nobody knows), bytes from the visitors, bytes to them.
read_it() {
  nft $1 counters table $T 2>/dev/null | awk -v at="$(($(date +%s) - ${2:-0}))" -v map=$map '
    BEGIN { at -= at % 3600; while ((getline l < map) > 0) { split(l, f, " "); name[f[1]] = f[2] } }
    $1 == "counter" { split($2, c, "_") }
    $1 == "packets" { p = c[2]; seen[p] = 1; if (c[1] == "asks") { asks[p] = $2; known[p] = 1 } else n[c[1], p] = $4 }
    END { for (p in seen) if (p in name && n["in", p] + n["out", p] > 0) print at, name[p], (p in known ? asks[p] : "-"), n["in", p] + 0, n["out", p] + 0 }'
}
keep() {
  # The timer comes right after the hour that it is about.
  umask 077; mkdir -p "${to%/*}"; read_it reset "${1:-0}" >> $to
  old=$(($(date +%s) - 86400 * 33))
  [ "$(head -n 1 $to | cut -d' ' -f1)" -ge $((old - 86400)) ] 2>/dev/null || { awk -v old=$old '$1 >= old' $to > $to.new && mv $to.new $to; }
}
rules() {
  me=$(id -u $u) || return 1
  printf 'table %s\ndelete table %s\ntable %s {\n' "$T" "$T" "$T"
  # The ports that the tunnel speaks from, so that the answers to others in the house stay out.
  echo 'set mine { type inet_service; flags dynamic,timeout; timeout 1h; size 4096; }'
  while read -r port scheme; do
    echo "counter in_$port { }"; echo "counter out_$port { }"; [ "$1$scheme" != yeshttp ] || echo "counter asks_$port { }"
  done < $map.all
  echo 'chain out { type filter hook output priority 10; policy accept; oif != "lo" accept'
  while read -r port scheme; do
    echo "meta skuid $me tcp dport $port update @mine { tcp sport }"
    echo "meta skuid $me tcp dport $port counter name in_$port"
    # GET, POST, HEAD, PUT, DELETE, PATCH and OPTIONS. Inside https nobody can tell.
    [ "$1$scheme" != yeshttp ] || echo "meta skuid $me tcp dport $port @ih,0,32 { 0x47455420, 0x504f5354, 0x48454144, 0x50555420, 0x44454c45, 0x50415443, 0x4f505449 } counter name asks_$port"
    echo "tcp sport $port tcp dport @mine counter name out_$port"
  done < $map.all
  printf '}\n}\n'
}
load() {
  keep
  # Two addresses of one port share their numbers. They count for the first one.
  awk '$4 == "on" && !seen[$3]++ { print $3, $1 }' /etc/pi-remote/tunnel/addresses > $map 2>/dev/null
  awk '$4 == "on" && !seen[$3]++ { print $3, $2 }' /etc/pi-remote/tunnel/addresses > $map.all 2>/dev/null
  # Before Linux 5.16 or nftables 1.0.1 the start of a request can't be seen, only the bytes.
  rules yes | nft -f - 2>/dev/null || rules no | nft -f -
}
case $1 in
  load) load ;;
  # Somebody may have emptied nftables, such as a new start of its own service.
  keep) keep "$2"; nft list table $T > /dev/null 2>&1 || ! systemctl is-active -q $u || load ;;
  now) read_it list ;;
  stop) nft delete table $T 2>/dev/null; rm -f $to $map $map.all ;;
esac
SH
  chmod 755 $counter
  printf '# From Pi Remote: counts requests and data\n[Service]\nExecStartPre=-+/bin/sh %s load\nExecStopPost=-+/bin/sh %s keep\n' $counter $counter > $unit.d/count.conf
  printf '[Unit]\nDescription=Writes down the traffic of the Cloudflare Tunnel, set up with Pi Remote\n\n[Service]\nType=oneshot\nExecStart=/bin/sh %s keep 60\n' $counter > /etc/systemd/system/$u-count.service
  printf '[Unit]\nDescription=Writes down the traffic of the Cloudflare Tunnel, set up with Pi Remote\n\n[Timer]\nOnCalendar=hourly\nAccuracySec=1s\n\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/$u-count.timer
  systemctl daemon-reload && systemctl enable -q --now $u-count.timer
}
