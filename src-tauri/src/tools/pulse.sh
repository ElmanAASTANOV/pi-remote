# What the living wallpapers show, every $1 seconds, in the words of monitor.rs. This runs as long as the desktop is in
# sight, so the shell reads all of it by itself: the only thing that starts in each round is the wait.
# A Pi 4 or 5 counts the work of its GPU here. Others don't.
for g in /sys/bus/platform/drivers/v3d/*/gpu_stats; do [ -r "$g" ] || g=; done
n=0
while :; do
  echo @time; read -r l < /proc/uptime; echo "$l"
  echo @temp; for f in /sys/class/thermal/thermal_zone*; do
    [ -r "$f/temp" ] && read -r l < "$f/temp" 2>/dev/null && read -r t < "$f/type" && echo "$l $t"; done
  [ "$g" ] && echo @gpustats && while read -r l; do echo "$l"; done < "$g"
  echo @cpu; read -r l < /proc/stat; echo "$l"
  echo @mem; while read -r l; do echo "$l"; case $l in SwapFree:*) break ;; esac; done < /proc/meminfo
  echo @net; while read -r l; do echo "$l"; done < /proc/net/dev
  # The same columns as in /proc/diskstats, without the many loop and ram disks
  echo @disk; for d in /sys/block/*; do
    case $d in */loop* | */ram* | */zram*) continue ;; esac
    [ -r "$d/stat" ] && read -r l < "$d/stat" && echo "0 0 ${d##*/} $l"; done
  echo @end || exit
  n=$((n + 1))
  # Rates need two readings, so the second one comes soon.
  # Waits for the end of the input meanwhile. Then nobody reads any more, and the session is free for others at once.
  if [ $n = 1 ]; then t=1; else t=$1; fi; timeout --foreground "$t" cat > /dev/null && exit
done
