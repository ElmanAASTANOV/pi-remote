# src/probe/shares.ts reads this: what this device shares at home with Samba.
conf=/etc/samba/smb.conf ours=/etc/samba/pi-remote.conf
echo "@own $(cat /etc/hostname 2>/dev/null || hostname)"
echo "@way $(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/^.*src \([^ ]*\).*$/\1/p')"
if [ -d /run/avahi-daemon ] && [ -e /run/avahi-daemon/pid ]; then echo '@local yes'; else echo '@local no'; fi
if ! has smbd || ! has testparm; then has apt-get && echo '@samba missing' || echo '@samba none'; exit 0; fi
if [ "$(systemctl is-active smbd 2>/dev/null)" = active ] || pgrep -x smbd > /dev/null 2>&1; then echo '@samba on'; else echo '@samba off'; fi
echo '@ours'
if [ -r $ours ]; then
  cat $ours
  echo '@away'
  # Disks that are not there right now, so their folders stay closed.
  sed -n 's/^root preexec = .*mountpoint -q //p' $ours | sort -u | while read -r m; do mountpoint -q "$m" 2>/dev/null || echo "$m"; done
fi
# With everything it includes, so ours are in here too. The names tell them apart.
echo '@all'
testparm -s $conf 2>/dev/null
echo '@end'
exit 0
