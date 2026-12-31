has lsblk && has findmnt || say said.deviceCantTellAbout
echo '@disks'
lsblk -J -b -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,LABEL,UUID,PTTYPE,RO,RM,TRAN,ROTA,MODEL,VENDOR 2>/dev/null
echo '@places'
for f in $sys/*; do
  n=${f##*/}
  case $n in loop* | ram* | zram* | dm-* | sr*) continue ;; esac
  echo "$n $(cat "$f/start" 2>/dev/null || echo 0) $(cat "$f/size") $(cat "$f/partition" 2>/dev/null || echo 0) $(id_of "$n")"
done
echo '@system'
system_disks
echo '@always'
grep -v '^[[:space:]]*#' /etc/fstab 2>/dev/null
echo '@df'
df -PB1 2>/dev/null | grep '^/dev/'
# What anybody may read. The rest takes the administrator, see disk-health.sh.
echo '@heat'
for d in $sys/*; do
  n=${d##*/}
  for f in "$d"/device/hwmon*/temp1_input "$d"/device/hwmon/hwmon*/temp1_input; do [ ! -r "$f" ] || { echo "$n $(cat "$f" 2>/dev/null)"; break; }; done
done
# Cards and chips of this kind say how much of their life is over, in steps of 10 percent.
echo '@worn'
for d in $sys/mmcblk*; do [ ! -r "$d/device/life_time" ] || echo "${d##*/} $(cat "$d/device/life_time" "$d/device/pre_eol_info" 2>/dev/null | tr '\n' ' ')"; done
echo '@tools'
for t in smartctl apt-get sfdisk wipefs resize2fs udisksctl; do has $t && echo $t; done
for t in ext4 vfat exfat; do has mkfs.$t && opens $t && echo mkfs.$t; done
exit 0
