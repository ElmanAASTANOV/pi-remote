root
what=$1 n=$2 id=$3 kind=$4 label=$5 user=$6 from=$7 size=$8
has lsblk && has findmnt && has sfdisk && has wipefs || say said.deviceLacksToolsFor
# Only one change at a time, also from another Mac.
exec 9> /run/pi-remote-disk.lock; flock -n 9 || say said.anotherChangeDiskStill
[ -b "/dev/$n" ] && [ -d "$sys/$n" ] || say said.diskNoLongerThere
[ "$(id_of "$n")" = "$id" ] || say said.disksChangedInMeantime
d=$(disk_of "$n") part=
whole=$(id_of "$d")
[ "$d" = "$n" ] || part=$(cat "$sys/$n/partition")
all=$(system_disks)
[ "$all" ] || say said.deviceCantTellWhich
ours=; ! printf '%s\n' "$all" | grep -qxF "$d" || ours=1
case $what in
  grow | auto | manual) ;;
  *) [ -z "$ours" ] || say said.systemRunsFromDisk ;;
esac
case $what in erase | setup | eject | add) [ -z "$part" ] || exit 2 ;; *) [ "$part" ] || [ "$what" = mount ] || [ "$what" = unmount ] || [ "$what" = auto ] || [ "$what" = manual ] || exit 2 ;; esac
[ "$(cat "$sys/$d/ro")" = 0 ] || case $what in mount | unmount | eject) ;; *) say said.diskReadOnly ;; esac

info() { udevadm settle -t 5 2>/dev/null; lsblk -dno "$1" "/dev/${2:-$n}" 2>/dev/null | sed 's/ *$//'; }
fresh() { blkid -p -s "$1" -o value "/dev/${2:-$n}" 2>/dev/null; }
# Somebody may have pulled the disk out by now, and another one may have its name. So this comes right before each change.
still() { [ -b "/dev/$d" ] || say said.diskNoLongerThere; [ "$(id_of "$n")" = "$id" ] && [ "$(id_of "$d")" = "$whole" ] || say said.disksChangedInMeantime; }
wrong_lines() { findmnt --verify --tab-file "$1" 2>&1 | grep -c '\[E\]'; }
# /etc/fstab.new takes the place of the old one, unless it has more mistakes in it. The one from before all changes stays as fstab.before.
kept=
use_new() {
  if cmp -s /etc/fstab /etc/fstab.new; then rm -f /etc/fstab.new; return; fi
  [ "$(wrong_lines /etc/fstab.new)" -le "$(wrong_lines /etc/fstab)" ] || { rm -f /etc/fstab.new; say said.newStartListWrong; }
  [ "$kept" ] || cp -p /etc/fstab /etc/fstab.before || say said.deviceCouldNotChange
  kept=1
  cat /etc/fstab.new > /etc/fstab && cmp -s /etc/fstab /etc/fstab.new || { cat /etc/fstab.before > /etc/fstab; rm -f /etc/fstab.new; say said.deviceCouldNotChange; }
  rm -f /etc/fstab.new
  systemctl daemon-reload 2>/dev/null
}
# A line of fstab that names this part goes, whoever wrote it.
without() {
  u=$(fresh UUID "$1"); q=$(info PARTUUID "$1")
  awk -v a="UUID=$u" -v b="PARTUUID=$q" -v c="/dev/$1" '!(($1 == a && a != "UUID=") || ($1 == b && b != "PARTUUID=") || $1 == c)' /etc/fstab > /etc/fstab.new || say said.deviceCouldNotChange
}
forget() { without "$1"; use_new; }
release() { # $1 is a part or a disk without parts
  ! grep -q "^/dev/$1 " /proc/swaps || say said.systemUsesAsExtra part "$1"
  sync
  while m=$(findmnt -rnfo TARGET -S "/dev/$1") && [ "$m" ]; do
    m=$(printf '%b' "$m")
    says=$(umount "$m" 2>&1) && continue
    who=$(for p in /proc/[0-9]*; do
      ls -l "$p/cwd" "$p/fd" 2>/dev/null | grep -qF -- "-> $m" && cat "$p/comm"
    done | sort -u | head -n 3 | tr '\n' ' ')
    [ -z "$who" ] || say said.inUseByClose folder "$m" who "$who"
  say said.inUseCloseWhat folder "$m"
  done
  [ -z "$(ls "$sys/$1/holders" 2>/dev/null)" ] || say said.belongsLargerVolumeWhich part "$1"
}
release_all() { for f in "$sys/$d/$d"*; do [ -e "$f/partition" ] && release "${f##*/}"; done; release "$d"; }
table() { sfdisk -q --no-reread --no-tell-kernel "$@" 2>&1; }
# Tells the kernel about the new parts and waits for their files.
look_again() { partx -u "/dev/$d" 2>/dev/null || blockdev --rereadpt "/dev/$d" 2>/dev/null; udevadm settle -t 10 2>/dev/null; }
# udev looks at a part right after each change. Until it is done, the kernel does not let go of it.
until_done() { for i in 1 2 3 4 5 6 7 8 9 10; do udevadm settle -t 5 2>/dev/null; "$@" && return; sleep .5; done; return 1; }
gone() { [ ! -e "$sys/$n" ] || { partx -d --nr "$part" "/dev/$d" 2>/dev/null; [ ! -e "$sys/$n" ]; }; }
grown() { partx -u --nr "$part" "/dev/$d" 2>/dev/null; [ "$(cat "$sys/$n/size")" -gt "$old" ]; }
name_of_part() { for f in "$sys/$d/$d"*; do [ "$(cat "$f/partition" 2>/dev/null)" != "$1" ] || echo "${f##*/}"; done; }
type_of() { # the sign for the kind in a table of this sort
  case $(fresh PTTYPE "$d"):$kind in gpt:ext4) echo 0FC63DAF-8483-4772-8E79-3D69D8477DE4 ;; gpt:*) echo EBD0A0A2-B9E5-4433-87C0-68B6B72699C7 ;; *:ext4) echo 83 ;; *:vfat) echo c ;; *) echo 7 ;; esac
}
make() { # a new file system on $1
  case $kind in
    ext4) says=$(mkfs.ext4 -q -F -m 1 -L "$label" "/dev/$1" 2>&1) ;;
    vfat) says=$(mkfs.vfat -F 32 -n "$(printf %s "$label" | tr a-z A-Z)" "/dev/$1" 2>&1) ;;
    exfat) says=$(mkfs.exfat -L "$label" "/dev/$1" 2>&1) || says=$(mkfs.exfat -n "$label" "/dev/$1" 2>&1) ;;
    *) exit 2 ;;
  esac || { still; say said.deviceCouldNotFormat says "$(printf %s "$says" | tail -n 1)"; }
  udevadm trigger --settle "/dev/$1" 2>/dev/null
}
can_make() {
  has "mkfs.$kind" || say said.deviceCantMakeKind kind "$kind"
  opens "$kind" || say said.deviceCantOpenKind kind "$kind"
}
clear_signs() { wipefs -qa "/dev/$1" > /dev/null; }
place() { # a folder in /mnt with the name of the part
  l=$(fresh LABEL "$1" | tr -c 'A-Za-z0-9._\n-' '-'); [ "$l" ] && [ "${l#.}" = "$l" ] || l=$1
  m=/mnt/$l i=2
  while mountpoint -q "$m" || grep -q "[[:space:]]$m[[:space:]]" /etc/fstab || { [ -e "$m" ] && [ "$(ls -A "$m" 2>/dev/null)" ]; }; do m=/mnt/$l-$i i=$((i + 1)); done
  echo "$m"
}
options() { case $1 in vfat | exfat | ntfs*) echo "nofail,uid=$(id -u "$user"),gid=$(id -g "$user"),umask=022" ;; *) echo nofail ;; esac; }
mount_it() { # $1 the part, $2 "new" if it was just made
  t=$(fresh TYPE "$1"); [ "$t" ] || say said.thereNoFileSystem
  if grep -q "^UUID=$(fresh UUID "$1")[[:space:]]" /etc/fstab; then says=$(mount "UUID=$(fresh UUID "$1")" 2>&1) || say said.deviceCouldNotOpen says "$says"; return; fi
  m=$(place "$1"); mkdir -p "$m" || say said.deviceCouldNotMake
  says=$(mount -o "$(options "$t")" "/dev/$1" "$m" 2>&1) || { rmdir "$m"; say said.deviceCouldNotOpen says "$says"; }
  # Otherwise only root could write to a new one.
  [ "$2" != new ] || [ "$t" != ext4 ] || chown "$user:" "$m"
}
always() { # opens the part $1 at each start
  u=$(fresh UUID "$1"); t=$(fresh TYPE "$1"); [ "$u" ] && [ "$t" ] || say said.thereNoFileSystem
  m=$(findmnt -rnfo TARGET -S "/dev/$1"); m=$(printf '%b' "$m"); [ "$m" ] || m=$(place "$1")
  case $m in *[[:space:]]*) say said.itsFolderHasSpace ;; esac
  without "$1"; mkdir -p "$m"
  printf 'UUID=%s %s %s %s,x-systemd.device-timeout=10s 0 2\n' "$u" "$m" "$t" "$(options "$t")" >> /etc/fstab.new || say said.deviceCouldNotChange
  use_new
}
erase() { # the whole disk becomes one new part, whose name is then in $new
  can_make; release_all; still
  for f in "$sys/$d/$d"*; do [ ! -e "$f/partition" ] || { forget "${f##*/}"; clear_signs "${f##*/}"; }; done
  forget "$d"; still; clear_signs "$d" || say said.deviceCouldNotClear
  l=gpt; [ "$(cat "$sys/$d/size")" -gt 4294967295 ] || [ "$kind" = ext4 ] || l=dos # cameras and other devices often only know the old one
  says=$(echo "label: $l" | table "/dev/$d") || say said.didNotWork2 says "$says"
  says=$(printf ',,%s\n' "$(type_of)" | table --append "/dev/$d") || say said.didNotWork2 says "$says"
  look_again; new=$(name_of_part 1)
  [ "$new" ] || say said.deviceMadePartBut
  still; make "$new"; mount_it "$new" new
}

case $what in
  mount) [ -z "$(findmnt -rnfo TARGET -S "/dev/$n")" ] || say said.openAlready; mount_it "$n" ;;
  unmount) release "$n" ;;
  auto) always "$n" ;;
  manual) [ -z "$ours" ] || say said.systemNeedsOneAt; forget "$n" ;;
  eject)
    release_all
    if has udisksctl && udisksctl power-off --no-user-interaction -b "/dev/$d" > /dev/null 2>&1; then :
    elif [ -w "$sys/$d/device/delete" ]; then echo 1 > "$sys/$d/device/delete"
    else say said.everythingOnClosedSo; fi ;;
  format)
    can_make; release "$n"; still; forget "$n"
    clear_signs "$n" || say said.deviceCouldNotClear
    make "$n"; table --part-type "/dev/$d" "$part" "$(type_of)" > /dev/null
    mount_it "$n" new ;;
  rename)
    t=$(fresh TYPE); has fatlabel || [ "$t" != vfat ] || say said.deviceLacksFatlabel
    case $t in
      ext[234]) says=$(e2label "/dev/$n" "$label" 2>&1) ;;
      vfat) release "$n"; says=$(fatlabel "/dev/$n" "$(printf %s "$label" | tr a-z A-Z)" 2>&1) ;;
      exfat) release "$n"; has exfatlabel || say said.deviceLacksExfatlabel; says=$(exfatlabel "/dev/$n" "$label" 2>&1) ;;
      *) say said.kindCantGetName ;;
    esac || say said.didNotWork2 says "$says"
    udevadm trigger --settle "/dev/$n" 2>/dev/null ;;
  delete)
    release "$n"; still; forget "$n"
    clear_signs "$n"
    says=$(table --delete "/dev/$d" "$part") || say said.didNotWork2 says "$says"
    until_done gone || say said.deletedButSystemStill
    look_again ;;
  add)
    can_make; [ "$(fresh PTTYPE "$d")" ] || say said.diskHasNoTable
    # Some USB adapters want the first part to begin later than usual.
    first=$(sfdisk -d "/dev/$d" 2>/dev/null | sed -n 's/^first-lba: *//p')
    [ "${first:-0}" -le "$from" ] || { size=$((size - first + from)); from=$first; }
    before=$(ls -d "$sys/$d/$d"* 2>/dev/null); still
    says=$(printf 'start=%s, size=%s, type=%s\n' "$from" "$size" "$(type_of)" | table --append "/dev/$d") || say said.didNotWork2 says "$says"
    look_again
    new=$(for f in "$sys/$d/$d"*; do printf '%s\n' "$before" | grep -qxF "$f" || echo "${f##*/}"; done | head -n 1)
    [ "$new" ] || say said.deviceMadePartBut
    clear_signs "$new"; make "$new"; mount_it "$new" new ;;
  erase) erase ;;
  # What a new disk needs, in one go.
  setup) erase; always "$new" ;;
  grow)
    case $(fresh TYPE) in ext[234]) ;; *) say said.onlyExt4CanGrow ;; esac
    has resize2fs || say said.deviceLacksResize2fs
    still
    old=$(cat "$sys/$n/size")
    # A table of the new sort keeps its copy at the end. On a card that got a larger copy it is still in the middle.
    ! sfdisk --verify "/dev/$d" 2>&1 | grep -q 'backup GPT' || sfdisk -q --relocate gpt-bak-std "/dev/$d" 2>/dev/null
    says=$(echo ', +' | table --force -N "$part" "/dev/$d") || say said.didNotWork2 says "$says"
    planned=$(sfdisk -d "/dev/$d" 2>/dev/null | sed -n "s#^/dev/$n :.*size= *\([0-9]*\).*#\1#p")
    [ "${planned:-0}" -gt "$old" ] || say said.thereNoFreeSpace
    until_done grown || say said.partLargerButSystem part "$n"
    m=$(findmnt -rnfo TARGET -S "/dev/$n")
    [ "$m" ] || e2fsck -fp "/dev/$n" > /dev/null 2>&1
    says=$(resize2fs "/dev/$n" 2>&1) || say said.partLargerButIts says "$(printf %s "$says" | tail -n 1)" ;;
  *) exit 2 ;;
esac
sync
exit 0
