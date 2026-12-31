systemd
systemctl cat --no-pager -- "$1" 2>/dev/null || say said.deviceHasNoFile
