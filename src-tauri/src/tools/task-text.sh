f=/etc/pi-remote/tasks/$1.sh
cat "$f" 2>/dev/null && exit 0
[ -e "$f" ] || [ "$(id -u)" != 0 ] || say 'It is no longer on the device'
exit 43
