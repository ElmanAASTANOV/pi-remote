sys=/sys/class/block
# The disk that a part is on. A whole disk is its own.
disk_of() { if [ -e "$sys/$1/partition" ]; then p=$(readlink -f "$sys/$1"); p=${p%/*}; echo "${p##*/}"; else echo "$1"; fi; }
# Tells one disk from another that got the same name later. A part also has its place in it.
id_of() {
  d=$(disk_of "$1")
  echo "$1 $(cat "$sys/$1/size") $(cat "$sys/$1/start" 2>/dev/null) $(cat "$sys/$d/size") $(cat "$sys/$d/diskseq" 2>/dev/null) $(cat "$sys/$d/device/cid" 2>/dev/null) $(lsblk -dno SERIAL,MODEL "/dev/$d" 2>/dev/null)" | cksum | cut -d' ' -f1
}
# A program that makes a kind of file system can be there on a system that can't open it.
opens() { grep -qw "$1" /proc/filesystems || ! has modprobe || modprobe -nq "$1" 2>/dev/null || has "mount.$1"; }
# All disks that carry something this system needs to run, also through LVM or encryption.
system_disks() {
  {
    findmnt -rno MAJ:MIN,TARGET 2>/dev/null | while read -r n t; do
      case $t in / | /boot | /boot/* | /usr | /usr/* | /var | /var/* | /home | /etc | /etc/* | /opt | /root | /tmp) echo "$n" ;; esac
    done
    sed 1d /proc/swaps | while read -r f _; do
      case $f in /dev/zram*) ;; /dev/*) lsblk -dno MAJ:MIN "$f" ;; *) findmnt -no MAJ:MIN -T "$f" ;; esac
    done 2>/dev/null
  } | tr -d ' ' | sort -u | while read -r n; do
    # findmnt counts parts of btrfs and overlays as 0:…, which have no device.
    f=$(readlink -f "/sys/dev/block/$n") && [ -d "$f" ] && lsblk -nrso NAME,TYPE "/dev/${f##*/}" 2>/dev/null
  done | while read -r n t; do [ "$t" != disk ] || echo "$n"; done | sort -u
}
