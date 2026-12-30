# Sent to the device over SSH on connect. It only reads. It writes no files.
# Each part starts with a line "<marker> <name>", which src/probe/sections.ts splits on.
# The braces make sh read the whole script before it runs, so no command can swallow the rest of it.
{
M='@@MARKER@@'
LC_ALL=C; export LC_ALL
PATH="$PATH:/usr/sbin:/sbin"; export PATH
s() { printf '\n%s %s\n' "$M" "$1"; }
has() { command -v "$1" >/dev/null 2>&1; }

s start
s commands
for c in ip nmcli lsblk df crontab systemctl sudo vcgencmd raspi-config docker; do has "$c" && echo "$c"; done

s clock
date '+%s %z %Y-%m-%dT%H:%M:%S'
s timezone
z=$(readlink /etc/localtime)
case $z in */zoneinfo/*) echo "$z" ;; *) cat /etc/timezone 2>/dev/null ;; esac

s os
cat /etc/os-release
s model
f=/sys/firmware/devicetree/base/model # /proc/device-tree points here
[ -r $f ] && tr -d '\000' < $f
s hostname
cat /proc/sys/kernel/hostname
s uname
uname -srm
s uptime
cat /proc/uptime
s loadavg
cat /proc/loadavg
s meminfo
grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo
s cpu
grep -c '^processor' /proc/cpuinfo
s temperature
if [ -r /sys/class/thermal/thermal_zone0/temp ]; then cat /sys/class/thermal/thermal_zone0/temp
elif has vcgencmd; then vcgencmd measure_temp; fi
s user
id -un
s home
printf '%s\n' "$HOME"

s addr
has ip && ip -j addr 2>/dev/null
s route
has ip && ip -j route 2>/dev/null
s dns
grep '^nameserver' /etc/resolv.conf 2>/dev/null
s wifi
has nmcli && LC_ALL=C.UTF-8 nmcli -t -f ACTIVE,SIGNAL,SSID dev wifi list --rescan no 2>/dev/null | grep '^yes:'

s df
df -PkT 2>/dev/null
s lsblk
has lsblk && { lsblk -J -b -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,MODEL,RO,VENDOR,TRAN,ROTA,RM,LABEL 2>/dev/null ||
  lsblk -J -b -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,MODEL,RO 2>/dev/null; }
s cards
for f in /sys/block/mmcblk*/device; do
  [ -r "$f/cid" ] || continue
  d=${f%/device}; echo "${d##*/} $(cat "$f/type") $(cat "$f/date") $(cat "$f/manfid") $(cat "$f/name")"
done

s cron-user
has crontab && crontab -l 2>/dev/null
s cron-system
[ -r /etc/crontab ] && cat /etc/crontab
for f in /etc/cron.d/*; do
  case "$f" in */.*|*.dpkg-*|*~) continue ;; esac
  [ -f "$f" ] && [ -r "$f" ] && { s "cron-file $f"; cat "$f"; }
done
s cron-scripts
for p in hourly daily weekly monthly; do
  for f in /etc/cron.$p/*; do [ -f "$f" ] && [ -x "$f" ] && echo "$p $f"; done
done
s cron-others
if [ "$(id -u)" = 0 ]; then S=''; else S='sudo -n'; fi
if $S true 2>/dev/null; then
  echo allowed
  me=$(id -un)
  for u in $($S ls /var/spool/cron/crontabs 2>/dev/null); do
    [ "$u" = "$me" ] && continue
    s "cron-of $u"
    $S cat "/var/spool/cron/crontabs/$u" 2>/dev/null
  done
else
  echo denied
fi
s timers
has systemctl && systemctl list-timers --all --no-pager --output=json 2>/dev/null
s apps
# The same lines as THERE in store.rs, so that knowing the apps takes no request of its own.
echo "@machine $(uname -m)"
for f in /usr/local/lib/pi-remote/apps/*/app.json; do [ -f "$f" ] && head -c 60000 -- "$f" && echo; done
p=/usr/local/bin/stoker; [ -x $p ] && echo "@stoker $($p version 2>/dev/null)"
p=/var/lib/stoker/apps/flue/flue; [ -x $p ] && echo "@flue $($p version 2>/dev/null)"
s end
} </dev/null 2>/dev/null
