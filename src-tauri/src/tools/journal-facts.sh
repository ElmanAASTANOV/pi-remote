has journalctl || say 'This device keeps no system journal'
echo @all; if [ "$(id -u)" = 0 ] || id -nG | grep -Eqw 'adm|systemd-journal|root'; then echo yes; fi
echo @boots; journalctl -q --list-boots --no-pager 2>/dev/null | tail -n 30
echo @usage; journalctl --disk-usage 2>/dev/null
echo @kept; journalctl -q --header 2>/dev/null | grep -q '^File path: /var/log/journal' && echo yes
echo @units; journalctl -q -F _SYSTEMD_UNIT 2>/dev/null | head -n 400 | sort
exit 0
