f=/etc/pi-remote/tasks/$1.sh
cat "$f" 2>/dev/null && exit 0
[ -e "$f" ] || [ "$(id -u)" != 0 ] || say said.noLongerOnDevice
exit 43
