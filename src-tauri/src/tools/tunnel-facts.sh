# src/probe/tunnel.ts reads this. No key is in it. Without root, the sign-in and the names of programs stay out.
R=
if [ "$(id -u)" != 0 ]; then if sudo -n true 2>/dev/null; then R='sudo -n'; else echo '@hidden'; fi; fi
case $(uname -m) in aarch64 | arm64 | armv* | x86_64 | amd64 | i?86) ;; *) echo '@board no' ;; esac
[ -d /run/systemd/system ] || { echo '@board no'; exit 0; }
[ ! -x $prog ] || echo "@program $(cat $prog.version 2>/dev/null)"
if [ -s $dir/about ]; then
  echo "@domain $(about domain)"
  echo "@state $(systemctl show -p ActiveState --value $u 2>/dev/null) $(systemctl is-enabled $u 2>/dev/null)"
  n=$(lines)
  echo "@lines $n"
  # Somebody deleted it on the page of Cloudflare. Then it knocks there forever.
  [ "${n:-0}" != 0 ] || ! systemctl is-enabled -q $u 2>/dev/null || ! $R journalctl -q -u $u -n 8 -o cat --no-pager 2>/dev/null | grep -qE 'Failed to get tunnel|Invalid tunnel secret|Unauthorized' || echo '@gone'
  echo '@addresses'; cat $dir/addresses 2>/dev/null
  echo '@left'; cat $dir/left 2>/dev/null
fi
if $R test -s $cert; then
  # Which domain somebody chose there. Cloudflare may not tell, and then the app asks.
  $R test -e $login/domain || { zone=$($R cat $cert | grep -v '^---' | tr -d '\n' | base64 -d 2>/dev/null)
    t=$(printf %s "$zone" | sed -n 's/.*"apiToken": *"\([^"]*\)".*/\1/p') z=$(printf %s "$zone" | sed -n 's/.*"zoneID": *"\([^"]*\)".*/\1/p')
    printf 'header = "Authorization: Bearer %s"\n' "$t" | curl -s -m 8 -K - "https://api.cloudflare.com/client/v4/zones/$z" 2>/dev/null | tr -d ' \n' | grep -oE '"name":"[a-z0-9.-]+\.[a-z0-9-]+"' | head -n 1 | cut -d'"' -f4 | $R sh -c "umask 077; cat > $login/domain"; }
  echo "@signed $($R cat $login/domain 2>/dev/null)"
elif [ -n "$R" ] || [ "$(id -u)" = 0 ]; then
  ! systemctl is-active -q $signer || echo '@signing'
fi
# What others set up with cloudflared, only to see.
mine=$(systemctl show -p MainPID --value $u 2>/dev/null)
seen=" ${mine:-0} "
for s in $(systemctl list-unit-files --no-legend 'cloudflared*.service' 2>/dev/null | sed 's/ .*//' | grep -vE '@\.service$|update'); do
  seen="$seen$(systemctl show -p MainPID --value "$s") "
  echo "@other $s $(systemctl show -p ActiveState --value "$s")"
  $R cat /etc/cloudflared/config.yml 2>/dev/null | sed -n 's/^[ -]*hostname: *"\{0,1\}\([^" ]*\)"\{0,1\} *$/\1/p'
done
for p in $(pgrep -x cloudflared 2>/dev/null); do case $seen in *" $p "*) ;; *) $R grep -q "$signer" "/proc/$p/cgroup" 2>/dev/null || { echo '@other - active'; break; } ;; esac; done
echo '@ports'
# What answers on the device itself, where the tunnel comes from.
$R ss -Hltnp 2>/dev/null | awk '{ a = $4; p = a; sub(/.*:/, "", p); sub(/:[0-9]*$/, "", a); if (a !~ /^(0\.0\.0\.0|\*|\[::\]|127\.0\.0\.1|\[::1\])$/) next; n = ""; if (match($0, /\(\("[^"]*"/)) n = substr($0, RSTART + 3, RLENGTH - 4); if (!(p in got)) { got[p] = 1; print p " " n } }'
exit 0
