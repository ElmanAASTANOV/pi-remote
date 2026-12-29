# Takes the name $1 out of the list, and puts $2 for the address $3 in. Either may be empty.
root; systemd
old=$1 new=$2 ip=$3
list=/etc/pi-remote/names hosts=/etc/avahi/hosts run=/usr/local/lib/pi-remote/names u=pi-remote-names
unit=/etc/systemd/system/$u.service
if [ -n "$new" ]; then
  has avahi-daemon || say 'This device has no Avahi. Type "sudo apt install avahi-daemon" in the Terminal'
  [ "$new" != "$( (cat /etc/hostname 2>/dev/null || hostname) | tr 'A-Z' 'a-z').local" ] || say "$new is the name of this device itself"
  if [ "$new" != "$old" ] && { grep -q "^$new " $list || grep -qiE "^[^#]*[[:space:]]$(printf %s "$new" | sed 's/\./\\./g')([[:space:]]|\$)" $hosts; } 2>/dev/null; then say "$new is on the list already"; fi
  # Avahi's own list takes only one name for each device, and none for this one. The small program from avahi-utils has no such limit.
  if ! has avahi-publish; then
    has apt-get || say 'The device needs the program avahi-publish for this, and the app can only install it with apt'
    get() { DEBIAN_FRONTEND=noninteractive timeout 600 apt-get -o DPkg::Lock::Timeout=60 install -y -q --no-install-recommends avahi-utils 2>&1 < /dev/null; }
    says=$(get) || { timeout 600 apt-get -o DPkg::Lock::Timeout=60 update -q > /dev/null 2>&1 < /dev/null; says=$(get); }
    has avahi-publish || say "The device could not install avahi-utils, which it needs for this. $(printf '%s\n' "$says" | grep '^E:' | head -n 1)"
  fi
fi
mkdir -p "${list%/*}" "${run%/*}" && chmod 755 "${list%/*}" "${run%/*}" && t=$(mktemp -d) || say 'The disk of the device is full or can only be read'
trap 'rm -rf "$t"' EXIT
[ ! -e $list ] || cat $list > "$t/list"
[ ! -e $hosts ] || cat $hosts > "$t/hosts"
touch "$t/list" "$t/hosts"

# Puts the list $1 in place, and starts or stops what gives the names out.
use() {
  if [ ! -s "$1" ]; then
    systemctl disable -q --now $u 2>/dev/null
    rm -f $list $run $unit; systemctl daemon-reload
    return 0
  fi
  cat > "$t/run" <<'SH'
#!/bin/sh
# From Pi Remote: gives out the names in /etc/pi-remote/names at home. Each line has a name, its address, and a network
# card if the address is the one of this device. The router may change that one, and then the name goes along.
now() {
  while read -r name ip card; do
    if [ -n "$card" ]; then
      all=$(ip -4 -o addr show dev "$card" scope global 2>/dev/null | sed -n 's/.* inet \([0-9.]*\).*/\1/p')
      printf '%s\n' "$all" | grep -qxF "$ip" || { was=$ip ip=$(printf '%s\n' "$all" | head -n 1); [ -n "$ip" ] || [ "$1" != list ] || ip=$was; }
    fi
    [ -z "$ip" ] || echo "$ip $name"
  done < /etc/pi-remote/names
}
if [ "$1" = list ]; then now list; exit; fi
had=$(now)
while read -r ip name; do
  [ -z "$name" ] || avahi-publish -a -R "$name" "$ip" > /dev/null &
done <<E
$had
E
if grep -q ' .* ' /etc/pi-remote/names; then
  # This sleeps until the system says that an address changed. Then systemd starts it anew.
  { sleep 3; echo; exec ip -4 monitor address; } | while read -r _; do [ "$(now)" = "$had" ] || kill $$; done
fi
wait
sleep 60 # nobody took a name, so try again later
SH
  cat > "$t/unit" <<E
[Unit]
Description=Names at home, set up with Pi Remote
Wants=avahi-daemon.service
After=avahi-daemon.service network.target
StartLimitIntervalSec=0

[Service]
ExecStart=/bin/sh $run
Restart=always
RestartSec=1
User=avahi
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
E
  cat "$t/run" > $run && chmod 755 $run && cat "$1" > $list && chmod 644 $list || return 1
  if ! cmp -s "$t/unit" $unit; then cat "$t/unit" > $unit && chmod 644 $unit && systemctl daemon-reload || return 1; fi
  systemctl enable -q $u 2>/dev/null && systemctl restart $u
}
put_hosts() { cmp -s "$1" $hosts || [ ! -e $hosts ] || { cat "$1" > $hosts; systemctl reload avahi-daemon 2>/dev/null; }; return 0; }
back() { use "$t/list"; put_hosts "$t/hosts"; }

awk -v old="$old" '$1 != old' "$t/list" > "$t/list.new"
if [ -n "$new" ]; then
  card=$(ip -4 -o addr show scope global 2>/dev/null | awk -v ip="$ip" '{ split($4, a, "/"); if (a[1] == ip) { print $2; exit } }')
  echo "$new $ip${card:+ $card}" >> "$t/list.new"
fi
# Names that somebody put into Avahi's list by hand. A line may hold more than one, and all others stay as they are.
awk -v old="$old" '
  { line = $0; sub(/#.*/, "", line); n = split(line, w, /[ \t]+/); at = 0; for (i = 1; i <= n; i++) if (w[i] != "") { at++; v[at] = w[i] } }
  old == "" || at < 2 { print; next }
  { hit = 0; rest = v[1]; for (i = 2; i <= at; i++) if (tolower(v[i]) == old) hit = 1; else rest = rest " " v[i]; if (!hit) print; else if (rest != v[1]) print rest }
' "$t/hosts" > "$t/hosts.new"
put_hosts "$t/hosts.new"
use "$t/list.new" || { back; say 'The device did not take the name. Nothing has changed'; }
[ -n "$new" ] && [ -e /run/avahi-daemon/pid ] && has busctl || exit 0
# It first asks the network for about a second if somebody else has the name. So look whether it works.
i=0 got=
while [ $i -lt 8 ]; do
  i=$((i + 1))
  sleep 1
  got=$(timeout 3 busctl --system call org.freedesktop.Avahi / org.freedesktop.Avahi.Server ResolveHostName iisiu -- -1 0 "$new" 0 0 2>/dev/null | sed -n 's/^iisisu [^"]*"[^"]*" [0-9]* "\([^"]*\)".*/\1/p')
  [ "$got" != "$ip" ] || exit 0
  [ -z "$got" ] || [ $i -lt 3 ] || break
done
back
[ -z "$got" ] || say "$got at home answers to $new already, so nothing has changed"
say 'The device could not give out the name. Nothing has changed'
