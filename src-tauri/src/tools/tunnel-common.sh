# The Cloudflare Tunnel of this app. One that somebody set up by hand is never touched. In $dir:
#   about        "id", "domain" and "metrics", one line each
#   addresses    name, http or https, port, on or off
#   left         names whose DNS entry is still at Cloudflare
#   tunnel.json  the key that runs this one tunnel, and can do nothing else
# $login holds the sign-in, which may change all tunnels and the DNS of the domain. It is in memory only, and gone after an hour.
dir=/etc/pi-remote/tunnel prog=/usr/local/lib/pi-remote/cloudflared u=pi-remote-tunnel login=/run/pi-remote-tunnel
getter=/usr/local/lib/pi-remote/tunnel-update unit=/etc/systemd/system/pi-remote-tunnel.service
signer=pi-remote-tunnel-sign-in cert=$login/.cloudflared/cert.pem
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
