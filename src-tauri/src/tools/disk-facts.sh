has lsblk && has findmnt || say 'This device can’t tell about its disks'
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
echo '@tools'
for t in mkfs.ext4 mkfs.vfat mkfs.exfat sfdisk wipefs resize2fs udisksctl; do has $t && echo $t; done
exit 0
