#!/bin/sh
# Run inside a stand-in as root: gives it the files that say how fast its made-up processor runs.
d=/sys/devices/system/cpu
[ -d $d/cpu0/cpufreq ] && exit 0
online=$(cat $d/online) possible=$(cat $d/possible) present=$(cat $d/present)
mount -t tmpfs none $d
echo "$online" > $d/online; echo "$possible" > $d/possible; echo "$present" > $d/present
for n in 0 1 2 3; do mkdir -p $d/cpu$n/cpufreq; echo 1000000 > $d/cpu$n/cpufreq/cpuinfo_max_freq; echo 600000 > $d/cpu$n/cpufreq/scaling_cur_freq; done
mkdir -p /boot/firmware
[ -f /boot/firmware/config.txt ] || printf '# For more options see http://rptl.io/configtxt\ndtparam=audio=on\n\n[cm4]\notg_mode=1\n\n[all]\nenable_uart=1' > /boot/firmware/config.txt
