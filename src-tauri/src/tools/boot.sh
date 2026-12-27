systemd
echo @time; systemd-analyze time --no-pager 2>/dev/null
echo @blame; systemd-analyze blame --no-pager 2>/dev/null | head -n 12
echo @rc; [ -f /etc/rc.local ] && [ -x /etc/rc.local ] && grep -Ev '^[[:space:]]*(#|$|exit 0)' /etc/rc.local
exit 0
