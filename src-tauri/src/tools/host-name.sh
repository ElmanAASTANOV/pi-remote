# Gives this device the name $2 in the place of $1. On trial: $3 is the number of it.
root
new=$2
old=$(cat /etc/hostname 2>/dev/null || hostname)
[ "$(echo "$old" | tr 'A-Z' 'a-z')" = "$1" ] || say "The device is called $old by now. Look again"
[ "$new" != "$old" ] || say "The device is called $old already"
# $1 becomes $2, in all places that hold the name.
change=$(cat <<'SH'
set_name() {
  from=$1 to=$2
  if [ -d /run/systemd/system ] && command -v hostnamectl >/dev/null; then hostnamectl set-hostname "$to"; else echo "$to" > /etc/hostname; hostname "$to"; fi || return 1
  # sudo waits for the network if the device does not know its own name.
  if [ -w /etc/hosts ]; then
    part=$(mktemp) && awk -v from="$from" -v to="$to" '
      /^[ \t]*127\.0\.1\.1[ \t]/ { for (i = 2; i <= NF && $i !~ /^#/; i++) { if ($i == from) { $i = to; done = 1 } else if (index($i, from ".") == 1) { $i = to substr($i, length(from) + 1); done = 1 } } }
      { print } END { if (!done) print "127.0.1.1 " to }' /etc/hosts > "$part" && cat "$part" > /etc/hosts
    rm -f "$part"
  fi
  # Newer images set the name again from here with each start.
  for f in /boot/firmware/user-data /boot/user-data; do
    [ -w $f ] && sed -i "s/^\(hostname:[[:space:]]*\)[\"']\{0,1\}$from[\"']\{0,1\}[[:space:]]*\$/\1$to/" $f
  done
  systemctl is-active -q avahi-daemon 2>/dev/null && systemctl restart avahi-daemon
  systemctl is-active -q smbd 2>/dev/null && systemctl try-restart smbd nmbd 2>/dev/null
  return 0
}
SH
)
arm "$3" "$change
set_name '$new' '$old'"
eval "$change"
set_name "$old" "$new" || { disarm "$3"; say 'The device could not change its name'; }
exit 0
