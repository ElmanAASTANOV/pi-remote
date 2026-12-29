# src/probe/names.ts reads this: the names this device gives out at home by mDNS.
own=$(cat /etc/hostname 2>/dev/null || hostname)
echo "@own $own"
if ! has avahi-daemon; then echo '@avahi missing'
elif ! [ -d /run/avahi-daemon ] || ! [ -e /run/avahi-daemon/pid ]; then echo '@avahi off'
else
  echo '@avahi on'
  # With two devices of one name, Avahi gives this one a number: pi-2.local
  has busctl && echo "@called $(timeout 3 busctl --system call org.freedesktop.Avahi / org.freedesktop.Avahi.Server GetHostNameFqdn 2>/dev/null | sed -n 's/^s "\(.*\)"$/\1/p')"
fi
echo "@way $(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/^.* via \([^ ]*\) .*src \([^ ]*\).*$/\2 \1/p')"
# Whether anything answers a browser that goes to this device.
if has ss; then [ -n "$(ss -Hltn 'sport = :80 or sport = :443' 2>/dev/null)" ] && echo '@web yes' || echo '@web no'; fi
# Whether it has what it needs to give out more names than its own.
has avahi-publish && echo '@more yes' || echo '@more no'
t=/usr/local/lib/pi-remote/names
all=$({ [ ! -r $t ] || sh $t list; sed -n 's/#.*//; s/^[[:space:]]*//; /^[^[:space:]]\{1,\}[[:space:]]\{1,\}[^[:space:]]/p' /etc/avahi/hosts; } 2>/dev/null)
[ -n "$all" ] || exit 0
printf '%s\n' "$all" | sed 's/^/@name /'
# Whether these devices are there now. All are asked at the same time.
for ip in $(printf '%s\n' "$all" | sed -n 's/^\([0-9.]\{7,15\}\)[[:space:]].*/\1/p' | sort -u | head -n 24); do
  { if ping -n -q -c 1 -W 1 "$ip" >/dev/null 2>&1; then echo "@up $ip"; else echo "@down $ip"; fi; } &
done
wait
exit 0
