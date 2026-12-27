systemd
systemctl cat --no-pager -- "$1" 2>/dev/null || say 'The device has no file for it'
