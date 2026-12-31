# What a disk says about its own health, by SMART. src/probe/health.ts reads it. Changes nothing on the disk.
#   install, or ask DISK…
root
if [ "$1" = install ]; then
  has smartctl && exit 0
  has apt-get || say said.deviceNeedsProgramSmart
  get() { DEBIAN_FRONTEND=noninteractive timeout 600 apt-get -o DPkg::Lock::Timeout=60 install -y -q --no-install-recommends smartmontools 2>&1 < /dev/null; }
  says=$(get) || { timeout 600 apt-get -o DPkg::Lock::Timeout=60 update -q > /dev/null 2>&1 < /dev/null; says=$(get); }
  has smartctl || say said.deviceCouldNotInstallIt says "$(printf '%s\n' "$says" | grep '^E:' | head -n 1)"
  exit 0
fi
has smartctl || say said.deviceNeedsProgramSmart
for f in $sys/*; do
  n=${f##*/}
  case $n in loop* | ram* | zram* | dm-* | sr* | mmcblk* | md* | nbd*) continue ;; esac
  [ ! -e "$f/partition" ] || continue
  # -n standby lets a disk sleep that sleeps. Many USB cases need to be told how to pass the question on.
  all=$(timeout 20 smartctl -n standby -j -i -H -A "/dev/$n" 2>/dev/null)
  case $all in *'"smart_status"'* | *STANDBY*) ;; *) more=$(timeout 20 smartctl -n standby -j -i -H -A -d sat "/dev/$n" 2>/dev/null); case $more in *'"smart_status"'*) all=$more ;; esac ;; esac
  echo "@disk $n $(id_of "$n")"
  printf '%s\n' "$all"
done
exit 0
