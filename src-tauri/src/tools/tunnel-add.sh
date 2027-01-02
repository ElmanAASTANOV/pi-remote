# Makes the port $2 public under the name $1. $3 is http or https. $4 says if an entry that the domain already has may go.
# Prints "taken" if there is one and it may not, and "waits" if the tunnel has no line to Cloudflare yet.
root; systemd; alone
name=$1 port=$2 scheme=$3 over=$4
[ -x $prog ] || say said.tunnelNoProgram
signed || say said.tunnelSignInFirst
! is_ssh "$port" && ! ss -Hltnp "sport = :$port" 2>/dev/null | grep -qE '"(sshd|dropbear)' || say said.tunnelNeverSsh
! grep -q "^$name " $dir/addresses 2>/dev/null || say said.tunnelHasName name "$name"
id $u > /dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin $u || say said.diskDeviceFullOr
mkdir -p $dir && chmod 755 "${dir%/*}" $dir && touch $dir/addresses $dir/left && chmod 644 $dir/addresses $dir/left || say said.diskDeviceFullOr

# The tunnel belongs to one account. Somebody who signed in to another one needs to know that.
account=$(from_cert accountID)
if [ -s $dir/about ] && [ "$(sed -n 's/.*"AccountTag": *"\([^"]*\)".*/\1/p' $dir/tunnel.json 2>/dev/null)" != "$account" ]; then say said.tunnelOtherAccount; fi
if [ ! -s $dir/about ]; then
  label=pi-remote-$( (cat /etc/hostname 2>/dev/null || hostname) | tr -cd 'A-Za-z0-9-' | cut -c1-40)
  rm -f $dir/tunnel.json
  says=$(cf tunnel create --credentials-file $dir/tunnel.json "$label")
  case $says in *'already exists'*) rm -f $dir/tunnel.json; says=$(cf tunnel create --credentials-file $dir/tunnel.json "$label-$(date +%s)") ;; esac
  new=$(sed -n 's/.*"TunnelID": *"\([^"]*\)".*/\1/p' $dir/tunnel.json 2>/dev/null)
  [ -n "$new" ] || { rm -f $dir/tunnel.json; say said.tunnelNotMade says "$(last "$says")"; }
  chown root:$u $dir/tunnel.json && chmod 640 $dir/tunnel.json || say said.diskDeviceFullOr
  p=20241; while [ -n "$(ss -Hltn "sport = :$p" 2>/dev/null)" ]; do p=$((p + 1)); done
  printf 'id %s\nmetrics %s\n' "$new" $p > $dir/about && chmod 644 $dir/about || say said.diskDeviceFullOr
fi
if [ ! -e $unit ]; then
  cat > $unit <<E2 || say said.diskDeviceFullOr
[Unit]
Description=Cloudflare Tunnel, set up with Pi Remote
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
# It says that it is there once the first line to Cloudflare stands. Without internet that may take as long as it wants.
Type=notify
TimeoutStartSec=infinity
ExecStart=$prog tunnel --no-autoupdate --config $dir/config.yml run
Restart=always
RestartSec=5
User=$u
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
E2
  systemctl daemon-reload
fi

id=$(about id)
if [ "$over" = yes ]; then says=$(cf tunnel route dns --overwrite-dns "$id" "$name"); else says=$(cf tunnel route dns "$id" "$name"); fi
got=$(printf '%s\n' "$says" | sed -nE 's/.*Added CNAME ([^ ]+) which.*/\1/p; s/.*INF ([^ ]+) (is already configured|updated) to route.*/\1/p' | head -n 1)
case $says in *'code: 1003'* | *'record with that host already exists'*) echo taken; exit 0 ;; esac
[ -n "$got" ] || say said.tunnelNotMade says "$(last "$says")"
if [ "$got" != "$name" ]; then
  # Cloudflare puts its own domain behind a name that belongs to another one.
  drop_dns "$got" || echo "$got" >> $dir/left
  say said.tunnelOtherDomain domain "${got#"$name".}"
fi
without "$name" $dir/left
# The name without its first part is the domain, unless Cloudflare said so itself.
domain=$(cat $login/domain 2>/dev/null); [ -n "$domain" ] || domain=${name#*.}
grep -q '^domain ' $dir/about || echo "domain $domain" >> $dir/about
echo "$name $scheme $port on" >> $dir/addresses || say said.diskDeviceFullOr
# Without nftables nothing counts, and the app offers to get it.
count_on
apply
settled 45 || echo waits
exit 0
