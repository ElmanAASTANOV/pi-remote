#!/bin/sh
# The firewall that Pi Remote set up on this device. Change it in the app: Settings, Firewall.
#   load        puts the kept rules in place, as each start of the system does
#   off         takes the rules away until the next start. To turn it off for good: rm /etc/pi-remote/firewall/on
#   near        looks up the router and the home network again
#   groups      looks up the control groups of the apps again, since a service gets a new one at each start
#   try ID      puts the new rules in place, and takes them back after 30 seconds unless "keep ID" comes
#   keep ID, undo ID, stop
LC_ALL=C PATH=$PATH:/usr/sbin:/sbin
export LC_ALL PATH
K=/etc/pi-remote/firewall
R=/run/pi-remote-firewall
ME=/usr/local/lib/pi-remote/firewall
UNIT=pi-remote-firewall
UNITS=/etc/systemd/system
HOOK=/etc/NetworkManager/dispatcher.d/50-pi-remote-firewall
T='inet pi_remote'
[ "$(id -u)" = 0 ] || { printf '\016said.onlyRootMayChangeFirewall\017\n' >&2; exit 43; }
umask 022
mkdir -p "$R" || exit
exec 9>"$R/lock" && flock -w 20 9 || { printf '\016said.firewallBusy\017\n' >&2; exit 1; }

# Addresses of routers count as the internet, since some of them pass visitors on under their own name.
near() {
  echo "flush set $T routers"
  ip -4 route show default 2>/dev/null | sed -n 's/.* via \([0-9.]*\).*/\1/p' | sort -u | sed "s/.*/add element $T routers { & }/"
  echo "flush set $T near6"
  ip -6 route show 2>/dev/null | grep -v ' via ' | sed -n 's|^\([23][0-9a-f:]*/[0-9]*\) dev .*|\1|p' | sort -u | sed "s|.*|add element $T near6 { & }|"
}

# Only for groups that are there. nft wants their numbers now, not their names later.
groups() {
  echo "flush chain $T apps"
  while read -r level chain path; do
    # The copies of an app have groups of their own, with their port at the end.
    for g in "/sys/fs/cgroup/$path" "/sys/fs/cgroup/$path".[0-9]*; do
      [ -d "$g" ] && printf 'add rule %s apps socket cgroupv2 level %s "%s" goto %s\n' "$T" "$level" "${g#/sys/fs/cgroup/}" "$chain"
    done
  done < "$R/groups"
  true
}

is_live() { [ -e "$R/live" ] && nft list table $T >/dev/null 2>&1; }

# All or nothing: nft changes everything in one step, or leaves it as it was.
place() {
  away=$(nft list counter $T away 2>/dev/null | sed -n 's/.*packets \([0-9]*\) .*/\1/p')
  { printf 'table %s\ndelete table %s\n' "$T" "$T"; sed "s/@AWAY@/${away:-0}/" "$R/rules.nft"; near; groups; } > "$R/all.nft"
  nft -f "$R/all.nft" && touch "$R/live"
}

take_away() {
  rm -f "$R/live"
  nft delete table $T 2>/dev/null
  ! nft list table $T >/dev/null 2>&1
}

load() {
  cp "$K/rules.nft" "$K/groups" "$R/" && place
}

back() {
  rm -f "$R/trial"
  if [ -e "$K/on" ]; then load; else take_away; fi
}

# A service gets a new control group at each start, so systemd calls us right before it. Stoker does so by itself.
hooks() {
  changed=
  for f in "$UNITS"/*.service.d/50-pi-remote-firewall.conf; do
    [ -e "$f" ] || continue
    u=${f%/*}; u=${u##*/}
    if [ "$1" = none ] || ! grep -q " system.slice/${u%.d}\$" "$K/groups"; then rm -f "$f"; rmdir "${f%/*}" 2>/dev/null; changed=yes; fi
  done
  [ "$1" = none ] || while read -r _ _ path; do
    u=${path#system.slice/}
    f="$UNITS/$u.d/50-pi-remote-firewall.conf"
    case $u in */*) continue ;; esac
    [ -e "$f" ] && continue
    mkdir -p "${f%/*}" && printf '# So that the firewall of Pi Remote knows this service after a restart\n[Service]\nExecStartPre=-+%s groups\n' "$ME" > "$f"
    changed=yes
  done < "$K/groups"
  [ -z "$changed" ] || systemctl daemon-reload
}

settle() {
  cat > "$UNITS/$UNIT.service" <<U
[Unit]
Description=Firewall of Pi Remote
DefaultDependencies=no
After=local-fs.target nftables.service
Before=network-pre.target shutdown.target
Wants=network-pre.target
Conflicts=shutdown.target
ConditionPathExists=$K/on

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$ME load

[Install]
WantedBy=sysinit.target
U
  # The network may come later than the rules, or change.
  if [ -d "${HOOK%/*}" ]; then
    printf '#!/bin/sh\ncase $2 in up|down|dhcp4-change|dhcp6-change) [ ! -x %s ] || exec %s near ;; esac\n' "$ME" "$ME" > "$HOOK" && chmod 755 "$HOOK"
  else
    printf '[Unit]\nDescription=Looks up the home network for the firewall\n[Timer]\nOnBootSec=20\nOnUnitActiveSec=300\n[Install]\nWantedBy=timers.target\n' > "$UNITS/$UNIT-near.timer"
    printf '[Unit]\nDescription=Looks up the home network for the firewall\n[Service]\nType=oneshot\nExecStart=%s near\n' "$ME" > "$UNITS/$UNIT-near.service"
  fi
  systemctl daemon-reload && systemctl enable -q "$UNIT" || return
  [ ! -e "$UNITS/$UNIT-near.timer" ] || systemctl enable -q --now "$UNIT-near.timer"
}

case $1 in
  load) load ;;
  off) take_away ;;
  near) if is_live; then near | nft -f -; fi ;;
  groups) if is_live && [ -s "$R/groups" ]; then groups | nft -f -; fi ;;
  try)
    # First the way back, then the change.
    printf '%s\n' "$2" > "$R/trial"
    if ! systemd-run --quiet --collect --on-active=30 --timer-property=AccuracySec=500ms "$ME" undo "$2" 2>/dev/null 9>&-; then
      setsid sh -c 'sleep 30; exec "$0" undo "$1"' "$ME" "$2" </dev/null >/dev/null 2>&1 9>&- &
    fi
    cp "$R/new/rules.nft" "$R/new/groups" "$R/" && place && exit
    back
    exit 41 ;;
  keep)
    [ "$(cat "$R/trial" 2>/dev/null)" = "$2" ] || exit 44
    for f in rules.nft groups rules.json; do cp "$R/new/$f" "$K/$f.new" && mv -f "$K/$f.new" "$K/$f" || exit 41; done
    touch "$K/on" && rm -f "$R/trial" && settle && hooks && sync ;;
  undo)
    [ "$(cat "$R/trial" 2>/dev/null)" = "$2" ] || exit 44
    back ;;
  stop)
    rm -f "$R/trial" "$K/on"
    [ ! -e "$R/new/rules.json" ] || { cp "$R/new/rules.json" "$K/rules.json.new" && mv -f "$K/rules.json.new" "$K/rules.json"; }
    take_away || { printf '\016said.rulesAreStillThere\017\n' >&2; exit 41; }
    hooks none
    systemctl disable -q --now "$UNIT-near.timer" 2>/dev/null
    systemctl disable -q "$UNIT" 2>/dev/null
    rm -f "$UNITS/$UNIT.service" "$UNITS/$UNIT-near.timer" "$UNITS/$UNIT-near.service" "$HOOK"
    systemctl daemon-reload
    sync ;;
  *) sed -n '2,9s/^# \{0,1\}//p' "$0"; exit 2 ;;
esac
