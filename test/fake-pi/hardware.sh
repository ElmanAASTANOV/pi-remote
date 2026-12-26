#!/bin/sh
# Makes `fake-pi` look like a Zero 2 W, run inside it as root: 4 cores, 416 MB, and a temperature that follows the load.
# CPU time and memory are what this container really uses, so they move and fit the list of processes.
mkdir -p /opt/fake && cd /opt/fake
cat > /usr/local/bin/vcgencmd <<'P'
#!/bin/sh
case "$1 $2" in
  measure_temp*) echo "temp=$(cat /opt/fake/temp)'C" ;;
  get_throttled*) echo throttled=0x50000 ;;
  'measure_clock core') echo 'frequency(1)=400000000' ;;
  'measure_clock v3d') echo 'frequency(46)=300000000' ;;
  'measure_clock h264') echo 'frequency(28)=250000000' ;;
  'measure_clock isp') echo 'frequency(45)=0' ;;
  'measure_volts core') echo 'volt=1.2688V' ;;
  'measure_volts sdram_c') echo 'volt=1.2000V' ;;
  'get_config sdram_freq') echo 'sdram_freq=450' ;;
  'get_mem gpu') echo 'gpu=64M' ;;
  'codec_enabled MPG2'|'codec_enabled WVC1') echo "$2=disabled" ;;
  codec_enabled*) echo "$2=enabled" ;;
  version*) printf 'Nov 18 2025 16:12:21 \nCopyright (c) 2012 Broadcom\nversion 0123abc (clean) (release) (start)\n' ;;
esac
exit 0
P
cat > /usr/local/bin/fake-hardware <<'P'
#!/usr/bin/perl
use strict;
sub uptime { open my $f, '<', '/proc/uptime' or die; (split ' ', <$f>)[0] }
sub numbers { open my $f, '<', $_[0] or return {}; my %n = map { split } <$f>; \%n }
# Keeps the same file, because it is mounted over the one in /proc.
sub put { my ($file, $text) = @_; my $f; open($f, '+<', $file) or open($f, '>', $file) or die; syswrite $f, $text; truncate $f, length $text }
my @core = map { [0, 0, 0] } 1 .. 4; my ($at, $heat, $was) = (uptime(), 44, numbers('/sys/fs/cgroup/cpu.stat'));
while (1) {
  my ($now, $t) = (numbers('/sys/fs/cgroup/cpu.stat'), uptime());
  my ($user, $system) = map { ($now->{$_} - $was->{$_}) / 10_000 } 'user_usec', 'system_usec';
  my @share = map { 1.2 + sin($t / 7 + $_ * 1.7) } 0 .. 3; my $sum = 0; $sum += $_ for @share;
  for (0 .. 3) {
    my ($u, $s) = ($user * $share[$_] / $sum, $system * $share[$_] / $sum); my $idle = ($t - $at) * 100 - $u - $s;
    $core[$_][0] += $u; $core[$_][1] += $s; $core[$_][2] += $idle > 0 ? $idle : 0;
  }
  my $line = sub { my ($name, @c) = @_; sprintf "%s %d 0 %d %d 0 0 0 0 0 0\n", $name, @c };
  my @all = map { my $k = $_; my $n = 0; $n += int $_->[$k] for @core; $n } 0 .. 2;
  put('stat', join '', $line->('cpu ', @all), map { $line->("cpu$_", @{$core[$_]}) } 0 .. 3);
  my $load = $t > $at ? ($user + $system) / ($t - $at) / 400 : 0;
  $heat += (44 + 60 * $load + 1.5 * sin($t / 40) - $heat) * .15; put('temp', sprintf "%.1f\n", $heat);
  my $m = numbers('/sys/fs/cgroup/memory.stat'); my ($total, $file) = (425812, int($m->{file} / 1024)); $file = 180000 if $file > 180000;
  my $used = 96000 + int(($m->{anon} + $m->{kernel}) / 1024); $used = 400000 if $used > 400000;
  my $free = $total - $used - $file; $free = 6000 if $free < 6000;
  put('meminfo', sprintf "MemTotal: %d kB\nMemFree: %d kB\nMemAvailable: %d kB\nBuffers: 0 kB\nCached: %d kB\nSReclaimable: 0 kB\nShmem: 0 kB\nSwapTotal: 437244 kB\nSwapFree: 431000 kB\n", $total, $free, $total - $used, $total - $used - $free);
  ($was, $at) = ($now, $t); sleep 1;
}
P
chmod 755 /usr/local/bin/vcgencmd /usr/local/bin/fake-hardware
for n in 0 1 2 3; do printf 'processor\t: %s\nCPU part\t: 0xd03\n\n' $n; done > cpuinfo
printf '[Service]\nWorkingDirectory=/opt/fake\nExecStart=/usr/local/bin/fake-hardware\n' > /etc/systemd/system/fake-hardware.service
systemctl daemon-reload && systemctl restart fake-hardware
n=0; until [ -s stat ] && [ -s temp ] && [ -s meminfo ] || [ $n = 50 ]; do sleep .1; n=$((n + 1)); done
for f in stat meminfo cpuinfo; do mountpoint -q "/proc/$f" || mount --bind "$f" "/proc/$f"; done

# Its disks: an 8 GB memory card that holds what this container really holds, and a made-up USB drive.
cat > /usr/local/bin/lsblk <<'P'
#!/bin/sh
cat <<'J'
{"blockdevices": [
 {"name":"mmcblk0","size":7948206080,"type":"disk","fstype":null,"mountpoint":null,"model":null,"ro":false,"vendor":null,"tran":null,"rota":false,"rm":false,"label":null,"children":[
  {"name":"mmcblk0p1","size":536870912,"type":"part","fstype":"vfat","mountpoint":"/boot/firmware","label":"bootfs"},
  {"name":"mmcblk0p2","size":7407140864,"type":"part","fstype":"ext4","mountpoint":"/","label":"rootfs"}]},
 {"name":"sda","size":256060514304,"type":"disk","fstype":null,"mountpoint":null,"model":"Portable SSD T7","ro":false,"vendor":"Samsung ","tran":"usb","rota":false,"rm":false,"label":null,"children":[
  {"name":"sda1","size":200000000000,"type":"part","fstype":"ext4","mountpoint":"/mnt/photos","label":"photos"},
  {"name":"sda2","size":8589934592,"type":"part","fstype":"swap","mountpoint":"[SWAP]","label":null},
  {"name":"sda3","size":40000000000,"type":"part","fstype":"exfat","mountpoint":null,"label":"BACKUP"}]}]}
J
P
cat > /usr/local/bin/df <<'P'
#!/bin/sh
[ "$*" = -PkT ] || exec /usr/bin/df "$@"
used=$(cat /opt/fake/used 2>/dev/null || echo 700000)
echo 'Filesystem Type 1024-blocks Used Available Capacity Mounted on'
echo "/dev/mmcblk0p2 ext4 7089736 $used $((7089736 - used - 360000)) 10% /"
echo '/dev/mmcblk0p1 vfat 522232 78124 444108 15% /boot/firmware'
echo '/dev/sda1 ext4 191259332 141008000 40462388 78% /mnt/photos'
P
chmod 755 /usr/local/bin/lsblk /usr/local/bin/df
du -xsk / 2>/dev/null | cut -f1 > used
mkdir -p /mnt/photos /boot/firmware
if ! [ -d /sys/block/mmcblk0 ]; then
  mount -t tmpfs none /sys/block
  mkdir -p /sys/block/mmcblk0/device && cd /sys/block/mmcblk0/device
  echo 035344 > cid; echo SD > type; echo 03/2023 > date; echo 0x000003 > manfid; echo SC08G > name
fi
